// Normalise raw ESPN scoreboard payloads into plain Team / Match objects.
// Pure functions, no DOM — unit-tested in Node against `.fixtures/`.
//
// Facts verified against a real payload:
//  - competitor.score is a *string*; competitor.statistics is [{name, displayValue}]
//  - `details[]` holds goals + cards with {clock.displayValue:"45'+3'", team.id,
//    athletesInvolved[0], scoringPlay, ownGoal, penaltyKick, yellowCard, redCard}
//  - an own goal's `team.id` is the *beneficiary* (so scoringPlay by team == score)
//  - attendance 0 means "unknown", not an empty stadium

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** "45'+3'" → {base:45, added:3, key:45.03, label:"45+3'"}; "57'" → {base:57, added:0} */
export function parseClock(display) {
  const m = /^(\d+)'?(?:\s*\+\s*(\d+)'?)?/.exec(String(display ?? '').trim());
  if (!m) return { base: 0, added: 0, key: 0, label: '' };
  const base = Number(m[1]);
  const added = m[2] ? Number(m[2]) : 0;
  return { base, added, key: base + added / 100, label: added ? `${base}+${added}'` : `${base}'` };
}

export const half = (base) => (base <= 45 ? 1 : 2);

export const BUCKETS = ['1–15', '16–30', '31–45+', '46–60', '61–75', '76–90+'];
export function bucketOf(base) {
  if (base <= 15) return 0;
  if (base <= 30) return 1;
  if (base <= 45) return 2;
  if (base <= 60) return 3;
  if (base <= 75) return 4;
  return 5;
}

const STAT_ALIASES = {
  possessionPct: 'possession',
  totalShots: 'shots',
  shotsOnTarget: 'shotsOnTarget',
  wonCorners: 'corners',
  foulsCommitted: 'fouls',
  goalAssists: 'assists',
  shotAssists: 'shotAssists',
  totalGoals: 'goalsStat',
};

function normStats(list) {
  const out = {};
  for (const s of list ?? []) {
    const key = STAT_ALIASES[s.name];
    if (key) out[key] = num(s.displayValue);
  }
  return out;
}

export function normalizeTeam(t) {
  return {
    id: String(t.id),
    abbr: t.abbreviation ?? String(t.id),
    name: t.displayName ?? t.name,
    short: t.shortDisplayName ?? t.displayName ?? t.name,
    color: t.color ? `#${t.color}` : null,
    altColor: t.alternateColor ? `#${t.alternateColor}` : null,
    logo: t.logo ?? `https://a.espncdn.com/i/teamlogos/soccer/500/${t.id}.png`,
    link: t.links?.find((l) => l.rel?.includes('clubhouse'))?.href ?? null,
  };
}

function normalizeDetail(d, homeId) {
  const who = d.athletesInvolved?.[0];
  const clock = parseClock(d.clock?.displayValue);
  const teamId = d.team?.id != null ? String(d.team.id) : null;
  let kind = 'other';
  if (d.scoringPlay) kind = d.ownGoal ? 'ownGoal' : d.penaltyKick ? 'penGoal' : 'goal';
  else if (d.redCard) kind = 'red';
  else if (d.yellowCard) kind = 'yellow';
  const typeText = d.type?.text ?? '';
  return {
    kind,
    typeText,
    minute: clock.base,
    added: clock.added,
    key: clock.key,
    label: clock.label,
    half: half(clock.base),
    bucket: bucketOf(clock.base),
    teamId,
    side: teamId === homeId ? 'home' : 'away',
    player: who?.displayName ?? null,
    playerShort: who?.shortName ?? who?.displayName ?? null,
    playerId: who?.id != null ? String(who.id) : null,
    // an own goal is scored *by a player of the other team*
    playerTeamId: kind === 'ownGoal' ? null : teamId,
    header: /header/i.test(typeText),
    volley: /volley/i.test(typeText),
    freeKick: /free.?kick/i.test(typeText),
  };
}

export function normalizeEvent(ev) {
  const comp = ev.competitions?.[0];
  if (!comp) return null;
  const homeC = comp.competitors.find((c) => c.homeAway === 'home');
  const awayC = comp.competitors.find((c) => c.homeAway === 'away');
  if (!homeC || !awayC) return null;
  const homeId = String(homeC.team.id);
  const awayId = String(awayC.team.id);
  const st = ev.status?.type ?? comp.status?.type ?? {};
  const state = st.state ?? 'pre'; // pre | in | post
  const side = (c) => ({
    id: String(c.team.id),
    score: num(c.score),
    stats: normStats(c.statistics),
  });
  const home = side(homeC);
  const away = side(awayC);
  const events = (comp.details ?? [])
    .map((d) => normalizeDetail(d, homeId))
    .sort((a, b) => a.key - b.key);
  const att = num(comp.attendance);
  const venue = comp.venue ?? ev.venue ?? {};
  return {
    id: String(ev.id),
    ts: Date.parse(ev.date),
    date: ev.date,
    state,
    completed: Boolean(st.completed),
    live: state === 'in',
    statusDetail: st.shortDetail ?? st.detail ?? '',
    clock: ev.status?.displayClock ?? null,
    home,
    away,
    venue: venue.fullName ?? null,
    city: venue.address?.city ?? null,
    attendance: att && att > 0 ? att : null,
    events,
    goals: events.filter((e) => e.kind === 'goal' || e.kind === 'penGoal' || e.kind === 'ownGoal'),
    cards: events.filter((e) => e.kind === 'yellow' || e.kind === 'red'),
    headline: comp.headlines?.[0]?.shortLinkText ?? null,
    recap: comp.headlines?.[0]?.description ?? null,
    link: ev.links?.find((l) => l.rel?.includes('summary'))?.href ?? null,
    stageSlug: ev.season?.slug ?? null, // which stage of the season (e.g. "clausura---round-of-16"); used by leagues made of tournaments
    teamsRaw: [homeC.team, awayC.team],
  };
}

/**
 * Number matches by each club's n-th game *within a group* (e.g. a tournament), overwriting buildDataset's season-wide numbering.
 * Matches for which `counts(m)` is false (knockouts) get `matchweek = null` and don't advance anyone's count.
 * `matches` must already be in kick-off order.
 */
export function numberMatchweeks(matches, groupOf, counts = () => true) {
  const played = new Map();
  for (const m of matches) {
    if (!counts(m)) { m.matchweek = null; continue; }
    if (!m.completed) continue;
    const g = groupOf(m);
    const kh = `${g}|${m.home.id}`, ka = `${g}|${m.away.id}`;
    m.homeNo = (played.get(kh) ?? 0) + 1;
    m.awayNo = (played.get(ka) ?? 0) + 1;
    played.set(kh, m.homeNo); played.set(ka, m.awayNo);
    m.matchweek = Math.max(m.homeNo, m.awayNo);
  }
}

/**
 * Merge many scoreboard payloads into `{teams, matches}`.
 * Matches are de-duplicated by id, sorted by kickoff, and decorated with
 * `homeNo`/`awayNo` (each side's n-th game) and `matchweek` (= max of the two).
 */
export function buildDataset(payloads) {
  const teams = new Map();
  const byId = new Map();
  for (const p of payloads) {
    for (const ev of p?.events ?? []) {
      const m = normalizeEvent(ev);
      if (!m) continue;
      byId.set(m.id, m);
      for (const raw of m.teamsRaw) {
        const t = normalizeTeam(raw);
        teams.set(t.id, { ...(teams.get(t.id) ?? {}), ...t });
      }
    }
  }
  const matches = [...byId.values()].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
  const played = new Map(); // teamId → games played so far (completed only)
  for (const m of matches) {
    if (!m.completed) continue;
    m.homeNo = (played.get(m.home.id) ?? 0) + 1;
    m.awayNo = (played.get(m.away.id) ?? 0) + 1;
    played.set(m.home.id, m.homeNo);
    played.set(m.away.id, m.awayNo);
    m.matchweek = Math.max(m.homeNo, m.awayNo);
  }
  for (const m of matches) delete m.teamsRaw;
  return { teams, matches };
}
