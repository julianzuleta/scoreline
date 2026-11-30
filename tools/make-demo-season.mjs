// DEV TOOL — builds SYNTHETIC leagues and seasons for offline UI testing.
// It clones the structure of a real ESPN scoreboard payload and fills it with
// seeded-random results. Output goes to .fixtures/demo/ (git-ignored) and is only
// ever read when the app is opened with  ?fixtures=demo  — never in normal use.
//
//   node tools/make-demo-season.mjs .fixtures/scoreboard.json .fixtures/demo
//   node tools/make-demo-season.mjs <template.json> <outDir> [rounds]
//
// Layout:  <outDir>/<league>/seasons.json, <outDir>/<league>/<year>/index.json, …/scoreboard-YYYYMMDD.json
//
//   eng.1  the 14 real clubs from the template; 2026 (current, 13 rounds + 1 upcoming, full) · 2025 (complete, full)
//          · 2024 (stats but NO goal/card events → "partial") · 2023 (scores only)
//   esp.1  20 fictional clubs · 2026 full · 2025 full
//   ger.1  18 fictional clubs · 2026 full · 2025 partial       (18 clubs → relegation play-off band)
//   ita.1  20 fictional clubs · 2026 full · 2025 scores only
//   fra.1  18 fictional clubs · 2026 full · 2025 full
//   usa.1  30 fictional clubs in two conferences of 15 · calendar-year seasons: one regular season, then Wild Card → Round One → Conference Semifinals →
//          Conference Finals → MLS Cup. 2026 (playoffs in progress) · 2025 (complete).    (generic builder, see PLANS below)
//   mex.1  18 fictional clubs, ONE table · "2026-27"-style seasons of two tournaments, Apertura then Clausura, each followed by a Play-in and the liguilla.
//          2026-27 (Apertura liguilla in progress, Clausura not started) · 2025-26 (both complete)
//   col.1  20 fictional clubs, ONE table · calendar-year seasons of two tournaments, Apertura then Finalización, each followed by quarter-finals → final.
//          2026 (Finalización league phase in progress) · 2025 (complete)
//   arg.1  30 fictional clubs in two zones of 15 · calendar-year seasons made of tournaments:
//          2026 (Apertura complete; Clausura league phase + Round of 16 played, quarterfinals half played) · 2025 (both complete)
//          · 2024 (one tournament, no zones). Stage names/slugs mirror ESPN's real ones.
// Fictional clubs are obviously fake ("Demo …") and have no crest image (the app falls back to a badge).

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , templatePath, outDir, roundsArg] = process.argv;
if (!templatePath || !outDir) {
  console.error('usage: node tools/make-demo-season.mjs <real-scoreboard.json> <outDir> [rounds]');
  process.exit(1);
}
const tpl = JSON.parse(readFileSync(templatePath, 'utf8'));
mkdirSync(outDir, { recursive: true });

/* seeded RNG so the demo is reproducible */
let seed = 20261128;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const poisson = (l) => { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };

/* ── clubs ── */
const realTeams = new Map();
for (const ev of tpl.events) for (const c of ev.competitions[0].competitors) realTeams.set(String(c.team.id), c.team);
const realClubs = [...realTeams.values()].map((t) => ({ ...t, id: String(t.id) }));

const WORDS = ['Alba', 'Brava', 'Cruz', 'Dorada', 'Esmera', 'Fuerte', 'Gala', 'Haven', 'Isla', 'Jade', 'Kora', 'Luna', 'Monte', 'Norte', 'Oro', 'Prado', 'Quinta', 'Roca', 'Sol', 'Torre', 'Umbra', 'Vela', 'Wind', 'Xolo', 'Yara', 'Zeta', 'Aqua', 'Bruma', 'Cedro', 'Dune'];
const hex = (h, s, l) => { s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); };
function syntheticClubs(leagueIdx, count) {
  return Array.from({ length: count }, (_, i) => ({
    id: String(9000 + leagueIdx * 100 + i), uid: `s:600~t:${9000 + leagueIdx * 100 + i}`,
    abbreviation: WORDS[i].slice(0, 3).toUpperCase(), displayName: `Demo ${WORDS[i]}`, shortDisplayName: WORDS[i], name: WORDS[i], location: `Demo ${WORDS[i]}`,
    color: hex(i * 18, 60, 45), alternateColor: 'ffffff', isActive: true, links: [],
  }));
}

/* circle-method round robin */
function roundRobin(list) {
  const arr = list.slice();
  const rounds = [];
  for (let r = 0; r < arr.length - 1; r++) {
    const pairs = [];
    for (let i = 0; i < arr.length / 2; i++) {
      const a = arr[i], b = arr[arr.length - 1 - i];
      pairs.push(r % 2 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    arr.splice(1, 0, arr.pop());
  }
  return rounds;
}

let teams = [], schedule = [], squads = new Map();
function useClubs(list) {
  teams = list.map((t) => ({ ...t, att: 1, def: 1, fans: 40000 }));
  schedule = roundRobin(teams);
  squads = new Map(teams.map((t) => [t.id, Array.from({ length: 16 }, (_, i) => ({ n: i + 1, id: `${t.id}${String(i + 1).padStart(2, '0')}`, name: `${t.abbreviation} Player ${i + 1}`, short: `${t.abbreviation} P${i + 1}`, teamId: t.id, w: i < 4 ? 5 : i < 9 ? 2 : 1 }))]));
}

const tmplEvent = tpl.events[0];
const tmplDetail = tmplEvent.competitions[0].details.find((d) => d.scoringPlay) ?? tmplEvent.competitions[0].details[0];
const isoMin = (d) => d.toISOString().slice(0, 16) + 'Z';
const KICKOFFS = [[0, 12, 30], [0, 15, 0], [0, 15, 0], [0, 15, 0], [0, 17, 30], [1, 14, 0], [1, 16, 30]];
let ID_BASE = 401880000;

const detail = (team, player, kind, minute, added) => {
  const clock = { value: (minute + added / 10) * 60, displayValue: added ? `${minute}'+${added}'` : `${minute}'` };
  const base = JSON.parse(JSON.stringify(tmplDetail));
  const text = { goal: pick(['Goal', 'Goal', 'Goal', 'Goal - Header', 'Goal - Volley']), pen: 'Penalty - Scored', og: 'Own Goal', yellow: 'Yellow Card', red: 'Red Card' }[kind];
  return {
    ...base,
    type: { id: String(ri(60, 99)), text },
    clock,
    team: { id: team.id },
    scoreValue: ['goal', 'pen', 'og'].includes(kind) ? 1 : 0,
    scoringPlay: ['goal', 'pen', 'og'].includes(kind),
    redCard: kind === 'red', yellowCard: kind === 'yellow', penaltyKick: kind === 'pen', ownGoal: kind === 'og', shootout: false,
    athletesInvolved: [{ id: player.id, displayName: player.name, shortName: player.short, fullName: player.name, jersey: String(player.n), team: { id: player.teamId }, position: 'F' }],
  };
};
const scorer = (t) => { const s = squads.get(t.id); const tot = s.reduce((a, p) => a + p.w, 0); let x = rnd() * tot; for (const p of s) { if ((x -= p.w) <= 0) return p; } return s[0]; };

function makeMatch(idx, home, away, kickoff, completed) {
  const lh = 1.35 * home.att / away.def * 1.1, la = 1.35 * away.att / home.def * 0.92;
  const hs = completed ? Math.min(poisson(lh), 6) : 0, as = completed ? Math.min(poisson(la), 6) : 0;
  const details = [];
  if (completed) {
    const goalFor = (team, other, k) => {
      for (let i = 0; i < k; i++) {
        const minute = ri(1, 94);
        const [m, a] = minute > 90 ? [90, minute - 90] : minute === 45 ? [45, ri(0, 3)] : [minute, 0];
        const r = rnd();
        if (r < 0.05) details.push(detail(team, scorer(other), 'og', m, a));
        else if (r < 0.14) details.push(detail(team, scorer(team), 'pen', m, a));
        else details.push(detail(team, scorer(team), 'goal', m, a));
      }
    };
    goalFor(home, away, hs); goalFor(away, home, as);
    for (const t of [home, away]) for (let i = 0, k = poisson(1.6); i < k; i++) details.push(detail(t, scorer(t), 'yellow', ri(5, 92), 0));
    if (rnd() < 0.07) { const t = pick([home, away]); details.push(detail(t, scorer(t), 'red', ri(30, 90), 0)); }
    details.sort((x, y) => x.clock.value - y.clock.value);
  }
  const stats = (side, goals, oppGoals, poss) => {
    const shots = Math.max(goals + ri(2, 8), goals * 2 + ri(0, 5));
    const sot = Math.min(shots, goals + ri(1, 4));
    const mk = (name, abbr, v) => ({ name, abbreviation: abbr, displayValue: String(v) });
    return [mk('appearances', 'APP', 0), mk('foulsCommitted', 'FC', ri(7, 15)), mk('wonCorners', 'CW', ri(1, 9)), mk('goalAssists', 'A', Math.min(goals, ri(0, goals))),
      mk('possessionPct', 'PP', poss.toFixed(1)), mk('shotAssists', 'SHAST', ri(3, 14)), mk('shotsOnTarget', 'SOG', sot), mk('totalGoals', 'G', goals), mk('totalShots', 'SH', shots)];
  };
  const possH = 36 + rnd() * 28 + (home.att - away.att) * 6;
  const date = new Date(kickoff);
  const ev = JSON.parse(JSON.stringify(tmplEvent));
  const comp = ev.competitions[0];
  const id = String(ID_BASE + idx);
  const competitors = [[home, 'home', hs, possH], [away, 'away', as, 100 - possH]].map(([t, ha, sc, pp], i) => {
    const c = JSON.parse(JSON.stringify(comp.competitors[0]));
    c.id = t.id; c.uid = `s:600~t:${t.id}`; c.order = i; c.homeAway = ha; c.score = String(sc); c.winner = false;
    const { att, def, fans, ...clean } = t; // strip the generator's private fields
    c.team = { ...JSON.parse(JSON.stringify(clean)), id: t.id };
    c.statistics = stats(ha, sc, ha === 'home' ? as : hs, pp);
    c.form = 'WDLWL'; c.records = [{ name: 'All Splits', type: 'total', summary: '0-0-0', abbreviation: 'Total' }];
    return c;
  });
  Object.assign(ev, { id, uid: `s:600~l:700~e:${id}`, date: isoMin(date), name: `${away.displayName} at ${home.displayName}`, shortName: `${away.abbreviation} @ ${home.abbreviation}` });
  ev.status = { clock: completed ? 5400 : 0, displayClock: completed ? "90'+3'" : "0'", period: completed ? 2 : 0, type: { id: completed ? '28' : '1', name: completed ? 'STATUS_FULL_TIME' : 'STATUS_SCHEDULED', state: completed ? 'post' : 'pre', completed, description: completed ? 'Full Time' : 'Scheduled', detail: completed ? 'FT' : 'Scheduled', shortDetail: completed ? 'FT' : 'Scheduled' } };
  Object.assign(comp, { id, uid: `s:600~l:700~e:${id}`, date: isoMin(date), startDate: isoMin(date), attendance: completed ? (rnd() < 0.12 ? 0 : Math.round(home.fans * (0.9 + rnd() * 0.1))) : 0, competitors, details, headlines: [], odds: [null], venue: { id: `v${home.id}`, fullName: `${home.shortDisplayName} Park`, address: { city: home.location ?? 'City', country: 'England' } }, status: ev.status });
  ev.venue = comp.venue;
  ev.links = [{ rel: ['summary', 'desktop', 'event'], href: `https://www.espn.com/soccer/match/_/gameId/${id}`, text: 'Summary' }];
  return ev;
}

/* ── one season of one league → per-date payloads ── */
function buildSeason(leagueDir, leagueMeta, { year, rounds, upcoming = false, double = false, coverage }, idOffset) {
  for (const t of teams) { t.att = 0.7 + rnd() * 0.9; t.def = 0.7 + rnd() * 0.9; t.fans = ri(28000, 58000); }
  const sched = double ? [...schedule, ...schedule.map((r) => r.map(([a, b]) => [b, a]))] : schedule;
  const played = Math.min(rounds, sched.length);
  const start = Date.UTC(year, 7, 22, 15, 0); // 22 Aug of the season's start year
  ID_BASE = 401880000 + idOffset * 100000 + (year - 2023) * 10000;
  const byDate = new Map();
  let idx = 0;
  for (let r = 0; r < played + (upcoming ? 1 : 0); r++) {
    const completed = r < played;
    const pairs = r < sched.length ? sched[r] : sched[r % sched.length].map(([a, b]) => [b, a]);
    pairs.forEach(([home, away], i) => {
      const [dayOff, hh, mm] = KICKOFFS[i % KICKOFFS.length];
      const kickoff = start + (r * 7 + dayOff) * 864e5 + (hh - 15) * 36e5 + mm * 6e4;
      const ev = makeMatch(idx++, home, away, kickoff, completed);
      const comp = ev.competitions[0];
      if (completed && coverage !== 'full') comp.details = []; // no goal/card events
      if (completed && coverage === 'scores') for (const c of comp.competitors) c.statistics = []; // no team stats either
      const key = new Date(kickoff).toISOString().slice(0, 10);
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(ev);
    });
  }
  const label = `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
  const calendar = [...byDate.keys()].sort().map((k) => `${k}T07:00Z`);
  const season = { ...tpl.leagues[0].season, year, startDate: `${year}-06-01T04:00Z`, endDate: `${year + 1}-06-01T03:59Z`, displayName: `${label} ${leagueMeta.fullName}` };
  const dir = join(leagueDir, String(year));
  mkdirSync(dir, { recursive: true });
  const names = [];
  for (const [k, events] of [...byDate].sort()) {
    const name = `scoreboard-${k.replace(/-/g, '')}.json`;
    const lg = { ...tpl.leagues[0], name: leagueMeta.fullName, abbreviation: leagueMeta.name, slug: leagueMeta.slug, season, calendar };
    writeFileSync(join(dir, name), JSON.stringify({ leagues: [lg], events, provider: tpl.provider }));
    names.push(name);
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(names));
  console.log(`  ${leagueMeta.slug} ${label}: ${names.length} matchdays, ${idx} matches (${played} rounds played${upcoming ? ' + 1 upcoming' : ''}), ${teams.length} clubs, coverage: ${coverage}`);
}

/* ── a league made of tournaments (Argentina) ── */
const slugify = (name) => String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '-');
const NOW = Date.UTC(2026, 10, 28, 12); // the demo "today": 28 Nov 2026

/** Round robin for any number of clubs (an odd number gets a bye each round). */
function roundRobinAny(list) {
  const arr = list.length % 2 ? [...list, null] : list.slice();
  const rounds = [];
  for (let r = 0; r < arr.length - 1; r++) {
    const pairs = [];
    for (let i = 0; i < arr.length / 2; i++) {
      const a = arr[i], b = arr[arr.length - 1 - i];
      if (a && b) pairs.push(r % 2 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    arr.splice(1, 0, arr.pop());
  }
  return rounds;
}

const stageTypes = (year, two) => (two ? [
  { id: 1, name: 'Torneo Apertura', start: `${year}-01-01`, end: `${year}-05-07`, table: true },
  { id: 2, name: 'Apertura - Round of 16', start: `${year}-05-07`, end: `${year}-05-12` },
  { id: 3, name: 'Apertura - Quarterfinals', start: `${year}-05-12`, end: `${year}-05-25` },
  { id: 4, name: 'Apertura - Semifinals', start: `${year}-05-12`, end: `${year}-05-25` },
  { id: 5, name: 'Apertura - Final', start: `${year}-05-12`, end: `${year}-07-01` },
  { id: 6, name: 'Torneo Clausura', start: `${year}-07-01`, end: `${year}-11-09`, table: true },
  { id: 7, name: 'Clausura - Round of 16', start: `${year}-11-09`, end: `${year}-11-24` },
  { id: 8, name: 'Clausura - Quarterfinals', start: `${year}-11-24`, end: `${year}-12-02` },
  { id: 9, name: 'Clausura - Semifinals', start: `${year}-12-02`, end: `${year}-12-11` },
  { id: 10, name: 'Clausura - Final', start: `${year}-12-11`, end: `${year + 1}-01-01` },
] : [{ id: 1, name: `${year} Argentine Liga Profesional`, start: `${year}-05-01`, end: `${year}-12-28`, table: true }]);

const scoreOf = (ev) => ev.competitions[0].competitors.map((c) => Number(c.score));
function groupTable(events, clubs) {
  const t = new Map(clubs.map((c) => [c.id, { club: c, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }]));
  for (const ev of events) {
    const [home, away] = ev.competitions[0].competitors;
    const [hs, as] = scoreOf(ev);
    const H = t.get(home.team.id), A = t.get(away.team.id);
    if (!H || !A) continue;
    H.p++; A.p++; H.gf += hs; H.ga += as; A.gf += as; A.ga += hs;
    if (hs > as) { H.w++; A.l++; } else if (hs < as) { A.w++; H.l++; } else { H.d++; A.d++; }
  }
  return [...t.values()].map((r) => ({ ...r, pts: r.w * 3 + r.d, gd: r.gf - r.ga })).sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf);
}
const entryOf = (r, rank) => ({
  team: { id: r.club.id, uid: `s:600~t:${r.club.id}`, displayName: r.club.displayName, shortDisplayName: r.club.shortDisplayName, abbreviation: r.club.abbreviation, name: r.club.name, location: r.club.location, isActive: true, logos: [], links: [], isNational: false },
  stats: [['gamesPlayed', r.p], ['losses', r.l], ['pointDifferential', r.gd], ['points', r.pts], ['pointsAgainst', r.ga], ['pointsFor', r.gf], ['ties', r.d], ['wins', r.w], ['advanced', 0], ['deductions', ''], ['ppg', 0], ['rank', rank], ['rankChange', 0]]
    .map(([name, v]) => ({ name, displayValue: String(v), value: typeof v === 'number' ? v : 0 })),
});

function buildTournamentSeason(leagueDir, meta, year, spec, idOffset, shared) {
  const two = spec.tournaments === 2;
  const types = stageTypes(year, two);
  const clubs = teams.slice(0, spec.clubs ?? 30);
  const zoned = !!spec.zones;
  const zones = zoned ? [clubs.slice(0, clubs.length / 2), clubs.slice(clubs.length / 2)] : [clubs];
  for (const t of teams) { t.att = 0.7 + rnd() * 0.9; t.def = 0.7 + rnd() * 0.9; t.fans = ri(15000, 52000); }
  ID_BASE = 401880000 + idOffset * 100000 + (year - 2023) * 10000;
  let idx = 0;
  const events = [];
  const type = (id) => types.find((x) => x.id === id);
  const put = (home, away, ts, typeId, completed) => {
    const ev = makeMatch(idx++, home, away, ts, completed);
    const st = type(typeId);
    ev.season = { year, type: 13890 + typeId, slug: slugify(st.name) };
    events.push(ev);
    return ev;
  };
  const standingsFiles = [];
  const play = (tournamentIdx) => {
    const base = two ? [1, 6][tournamentIdx] : 1;
    const start = Date.UTC(year, two ? (tournamentIdx ? 6 : 0) : 4, two ? (tournamentIdx ? 18 : 10) : 4, 18);
    const groupEvents = [];
    // league phase: each zone plays itself once, then two interzonal rounds
    const perZone = zones.map((z) => roundRobinAny(z));
    const nRounds = Math.max(...perZone.map((r) => r.length));
    for (let r = 0; r < nRounds; r++) {
      perZone.forEach((rounds) => (rounds[r] ?? []).forEach(([home, away], i) => {
        const ts = start + (r * 7 + (i % 3)) * 864e5 + (i % 4) * 36e5;
        groupEvents.push(put(home, away, ts, base, ts < NOW));
      }));
    }
    if (zoned) for (let k = 0; k < 2; k++) {
      zones[0].forEach((a, i) => {
        const b = zones[1][(i + k) % zones[1].length];
        const ts = start + ((nRounds + k) * 7 + (i % 3)) * 864e5;
        groupEvents.push(put(k ? b : a, k ? a : b, ts, base, ts < NOW));
      });
    }
    // standings files (one per zone, as ESPN's `children`)
    const tables = zones.map((z) => groupTable(groupEvents.filter((e) => e.competitions[0].competitors.every((c) => z.some((x) => x.id === c.team.id))), z));
    const children = tables.map((rows, gi) => ({ uid: `s:600~g:${gi + 1}`, id: String(gi + 1), name: `Group ${'AB'[gi]}`, abbreviation: `Group ${'AB'[gi]}`, standings: { id: '0', name: 'overall', displayName: 'Standings', season: year, seasonType: base, seasonDisplayName: `${year} Argentine Liga Profesional de Fútbol`, entries: rows.map((r, i) => entryOf(r, i + 1)) } }));
    standingsFiles.push({ typeId: base, payload: { uid: 'arg-demo', id: '745', name: meta.fullName, abbreviation: meta.name, season: { year, displayName: `${year} ${meta.fullName}` }, children: zoned ? children : children.slice(0, 1) } });
    // knockouts for the table's top 8 per zone (a single table of 16 → top 8 …)
    if (!zoned || !two) return;
    const qualified = tables.map((t) => t.slice(0, 8).map((r) => r.club));
    let alive = [];
    for (let i = 0; i < 8; i++) { alive.push([qualified[0][i], qualified[1][7 - i]]); }
    const rounds = [[2, 7], [3, 8], [4, 9], [5, 10]].map((p) => p[tournamentIdx]);
    const koStart = [Date.UTC(year, 4, 8, 19), Date.UTC(year, 10, 20, 19)][tournamentIdx];
    let pairs = alive;
    rounds.forEach((typeId, round) => {
      const next = [];
      pairs.forEach(([home, away], i) => {
        const ts = koStart + (round * 7 + (i % 3)) * 864e5;
        if (ts > NOW + 3 * 864e5 && year === 2026) return; // not yet scheduled in the demo
        const done = ts < NOW;
        const ev = put(home, away, ts, typeId, done);
        let [hs, as] = scoreOf(ev);
        if (done && hs === as) { ev.competitions[0].competitors[0].score = String(hs + 1); hs++; } // no draws in a knockout (penalties, simply)
        next.push(done ? (hs > as ? home : away) : home);
      });
      pairs = [];
      for (let i = 0; i + 1 < next.length; i += 2) pairs.push([next[i], next[i + 1]]);
    });
  };
  for (let t = 0; t < spec.tournaments; t++) play(t);

  /* write: per-date scoreboards (+ calendar), per-tournament standings, and the season entry for the league's standings.json */
  const byDate = new Map();
  for (const ev of events) {
    const key = ev.date.slice(0, 10);
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(ev);
  }
  const calendar = [...byDate.keys()].sort().map((k) => `${k}T08:00Z`);
  const label = String(year);
  const season = { year, startDate: `${year}-01-01T05:00Z`, endDate: `${year}-12-31T05:00Z`, displayName: `${year} ${meta.fullName}` };
  const dir = join(leagueDir, String(year));
  mkdirSync(dir, { recursive: true });
  const names = [];
  for (const [k, evs] of [...byDate].sort()) {
    const name = `scoreboard-${k.replace(/-/g, '')}.json`;
    writeFileSync(join(dir, name), JSON.stringify({ leagues: [{ ...tpl.leagues[0], name: meta.fullName, abbreviation: meta.name, slug: meta.slug, season, calendar, calendarType: 'day' }], events: evs, provider: tpl.provider }));
    names.push(name);
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(names));
  for (const f of standingsFiles) writeFileSync(join(dir, `standings-${f.typeId}.json`), JSON.stringify(f.payload));
  shared.seasons.push({ year, displayName: season.displayName, startDate: season.startDate, endDate: season.endDate, types: types.map((t) => ({ id: String(t.id), name: t.name, abbreviation: t.name, startDate: `${t.start}T05:00Z`, endDate: `${t.end}T05:00Z`, hasStandings: !!t.table })) });
  shared.defaults[year] = standingsFiles.at(-1)?.payload;
  console.log(`  ${meta.slug} ${label}: ${names.length} matchdays, ${idx} matches (${spec.tournaments} tournament${spec.tournaments > 1 ? 's' : ''}${zoned ? ', 2 zones' : ''}), ${clubs.length} clubs`);
}

function buildTournamentLeague(leagueDir, meta, idOffset) {
  const shared = { seasons: [], defaults: {} };
  for (const spec of meta.seasons) buildTournamentSeason(leagueDir, meta, spec.year, spec, idOffset, shared);
  const years = meta.seasons.map((x) => x.year);
  const current = shared.defaults[years[0]];
  writeFileSync(join(leagueDir, 'standings.json'), JSON.stringify({ uid: 'arg-demo', id: '745', name: meta.fullName, abbreviation: meta.name, children: current?.children ?? [], season: current?.season, seasons: shared.seasons.sort((a, b) => b.year - a.year) }));
  writeFileSync(join(leagueDir, 'seasons.json'), JSON.stringify(years));
}


/* ── leagues described by a plan (MLS, Liga MX, Colombia): any number of tournaments, optional zones, a play-in and a knockout bracket ──
 * plan(year) → { season:{startDate,endDate,displayName}, tournaments:[{ id, name, start, end, startTs, zones?:[names], interzonal?, direct?, playin?:[[a,b]…], ko:[{id,name,start,end,startTs}] }] }
 * Dates are UTC; a stage is generated only if it starts before the demo "today" (plus a month for a league phase).
 */
function buildPlannedSeason(leagueDir, meta, year, idOffset, shared) {
  const plan = meta.plan(year);
  const clubs = teams.slice(0, meta.clubs);
  for (const t of teams) { t.att = 0.7 + rnd() * 0.9; t.def = 0.7 + rnd() * 0.9; t.fans = ri(15000, 52000); }
  ID_BASE = 401880000 + idOffset * 100000 + (year - 2023) * 10000;
  let idx = 0;
  const events = [], types = [], standingsFiles = [];
  const put = (home, away, ts, st, completed) => {
    const ev = makeMatch(idx++, home, away, ts, completed);
    ev.season = { year, type: 13890 + st.id, slug: slugify(st.name) };
    events.push(ev);
    return ev;
  };
  for (const tn of plan.tournaments) {
    types.push({ id: tn.id, name: tn.name, start: tn.start, end: tn.end, table: true }, ...tn.ko.map((k) => ({ ...k, table: false })));
    if (tn.startTs > NOW + 30 * 864e5) continue; // not started: the stages exist, but there are no matches yet
    const zoned = !!tn.zones;
    const zones = zoned ? [clubs.slice(0, clubs.length / 2), clubs.slice(clubs.length / 2)] : [clubs];
    const groupEvents = [];
    const perZone = zones.map((z) => roundRobinAny(z));
    const nRounds = Math.max(...perZone.map((r) => r.length));
    for (let r = 0; r < nRounds; r++) {
      perZone.forEach((rounds) => (rounds[r] ?? []).forEach(([home, away], i) => {
        const ts = tn.startTs + (r * 7 + (i % 3)) * 864e5 + (i % 4) * 36e5;
        groupEvents.push(put(home, away, ts, tn, ts < NOW));
      }));
    }
    for (let k = 0; zoned && k < (tn.interzonal ?? 0); k++) {
      zones[0].forEach((a, i) => {
        const b = zones[1][(i + k) % zones[1].length];
        const ts = tn.startTs + ((nRounds + k) * 7 + (i % 3)) * 864e5;
        groupEvents.push(put(k ? b : a, k ? a : b, ts, tn, ts < NOW));
      });
    }
    const inZone = (z) => groupEvents.filter((e) => e.competitions[0].competitors.every((c) => z.some((x) => x.id === c.team.id)));
    const tables = zones.map((z) => groupTable(inZone(z), z));
    const children = tables.map((rows, gi) => ({
      uid: `s:600~g:${gi + 1}`, id: String(gi + 1), name: tn.zones?.[gi] ?? tn.name, abbreviation: tn.zones?.[gi] ?? tn.name,
      standings: { id: '0', name: 'overall', displayName: 'Standings', season: year, seasonType: tn.id, seasonDisplayName: plan.season.displayName, entries: rows.map((r, i) => entryOf(r, i + 1)) },
    }));
    standingsFiles.push({ typeId: tn.id, payload: { uid: `${meta.slug}-demo`, id: meta.slug, name: meta.fullName, abbreviation: meta.name, season: { year, displayName: plan.season.displayName }, children } });

    /* knockouts: per zone (or the single table) the top 8 seeds, after a play-in for the seeds the direct places leave open */
    const ko = tn.ko.slice();
    if (!ko.length) continue;
    const winnerOf = (ev) => {
      const [h, a] = ev.competitions[0].competitors;
      let [hs, as] = scoreOf(ev);
      if (hs === as) { h.score = String(hs + 1); hs++; } // no draws in a knockout (penalties, simply)
      return hs > as ? h.team.id : a.team.id;
    };
    const club = (id) => clubs.find((c) => c.id === id);
    const seeds = tables.map((rows) => rows.map((r) => r.club));
    if (tn.playin) {
      const stage = ko.shift();
      seeds.forEach((list, zi) => {
        const direct = list.slice(0, tn.direct);
        const winners = tn.playin.map(([a, b], i) => {
          const home = list[a - 1], away = list[b - 1];
          const ts = stage.startTs + (zi * 2 + i) * 864e5;
          if (ts > NOW + 3 * 864e5 && year === 2026) return home;
          const done = ts < NOW;
          const ev = put(home, away, ts, stage, done);
          return done ? club(winnerOf(ev)) : home;
        });
        seeds[zi] = [...direct, ...winners];
      });
    }
    let pairs = seeds.flatMap((list) => [0, 1, 2, 3].map((i) => [list[i], list[7 - i]])).filter(([a, b]) => a && b);
    ko.forEach((stage) => {
      const next = [];
      pairs.forEach(([home, away], i) => {
        const ts = stage.startTs + (i % 4) * 864e5 + (i % 3) * 36e5;
        if (ts > NOW + 3 * 864e5 && year === 2026) return; // not yet scheduled in the demo
        const done = ts < NOW;
        const ev = put(home, away, ts, stage, done);
        next.push(done ? club(winnerOf(ev)) : home);
      });
      pairs = [];
      for (let i = 0; i + 1 < next.length; i += 2) pairs.push([next[i], next[i + 1]]);
    });
  }

  /* write: per-date scoreboards (+ calendar), per-tournament standings, and the season entry for the league's standings.json */
  const byDate = new Map();
  for (const ev of events) {
    const key = ev.date.slice(0, 10);
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(ev);
  }
  const calendar = [...byDate.keys()].sort().map((k) => `${k}T08:00Z`);
  const season = { year, ...plan.season };
  const dir = join(leagueDir, String(year));
  mkdirSync(dir, { recursive: true });
  const names = [];
  for (const [k, evs] of [...byDate].sort()) {
    const name = `scoreboard-${k.replace(/-/g, '')}.json`;
    writeFileSync(join(dir, name), JSON.stringify({ leagues: [{ ...tpl.leagues[0], name: meta.fullName, abbreviation: meta.name, slug: meta.slug, season, calendar, calendarType: 'day' }], events: evs, provider: tpl.provider }));
    names.push(name);
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(names));
  for (const f of standingsFiles) writeFileSync(join(dir, `standings-${f.typeId}.json`), JSON.stringify(f.payload));
  shared.seasons.push({ year, displayName: season.displayName, startDate: season.startDate, endDate: season.endDate, types: types.map((t) => ({ id: String(t.id), name: t.name, abbreviation: t.name, startDate: `${t.start}T05:00Z`, endDate: `${t.end}T05:00Z`, hasStandings: !!t.table })) });
  shared.defaults[year] = standingsFiles.at(-1)?.payload;
  console.log(`  ${meta.slug} ${season.displayName.split(' ')[0]}: ${names.length} matchdays, ${idx} matches (${plan.tournaments.length} tournament${plan.tournaments.length > 1 ? 's' : ''}${plan.tournaments[0].zones ? `, ${plan.tournaments[0].zones.length} zones` : ''}), ${clubs.length} clubs`);
}

function buildPlannedLeague(leagueDir, meta, idOffset) {
  const shared = { seasons: [], defaults: {} };
  const years = meta.years;
  for (const y of years) buildPlannedSeason(leagueDir, meta, y, idOffset, shared);
  const current = shared.defaults[years[0]];
  writeFileSync(join(leagueDir, 'standings.json'), JSON.stringify({ uid: `${meta.slug}-demo`, id: meta.slug, name: meta.fullName, abbreviation: meta.name, children: current?.children ?? [], season: current?.season, seasons: shared.seasons.sort((a, b) => b.year - a.year) }));
  writeFileSync(join(leagueDir, 'seasons.json'), JSON.stringify(years));
}

const D = (y, m, d, h = 19) => Date.UTC(y, m - 1, d, h); // m is 1-based here
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const koStage = (id, name, y, m, d, span = 10) => ({ id, name, start: iso(y, m, d), end: new Date(Date.UTC(y, m - 1, d + span)).toISOString().slice(0, 10), startTs: D(y, m, d, 23) });
const PLANS = {
  'usa.1': (year) => ({
    season: { startDate: `${year}-01-01T05:00Z`, endDate: `${year}-12-31T05:00Z`, displayName: `${year} Major League Soccer` },
    tournaments: [{
      id: 1, name: 'Regular Season', start: iso(year, 2, 15), end: iso(year, 10, 20), startTs: D(year, 2, 21),
      zones: ['Eastern Conference', 'Western Conference'], interzonal: 2, direct: 7, playin: [[8, 9]],
      ko: [koStage(2, 'Wild Card', year, 10, 21, 7), koStage(3, 'Round One', year, 10, 28, 14), koStage(4, 'Conference Semifinals', year, 11, 15, 10),
        koStage(5, 'Conference Finals', year, 11, 29, 8), koStage(6, 'MLS Cup', year, 12, 7, 5)],
    }],
  }),
  'mex.1': (year) => ({
    season: { startDate: `${year}-06-01T05:00Z`, endDate: `${year + 1}-06-01T05:00Z`, displayName: `${year}-${String((year + 1) % 100).padStart(2, '0')} Mexican Liga MX` },
    tournaments: [
      { id: 1, name: 'Apertura', start: iso(year, 7, 1), end: iso(year, 11, 14), startTs: D(year, 7, 18, 2), direct: 6, playin: [[7, 10], [8, 9]],
        ko: [koStage(2, 'Apertura - Play-in', year, 11, 14, 5), koStage(3, 'Apertura - Quarterfinals', year, 11, 19, 6), koStage(4, 'Apertura - Semifinals', year, 11, 29, 6), koStage(5, 'Apertura - Final', year, 12, 10, 10)] },
      { id: 6, name: 'Clausura', start: iso(year + 1, 1, 1), end: iso(year + 1, 4, 30), startTs: D(year + 1, 1, 10, 2), direct: 6, playin: [[7, 10], [8, 9]],
        ko: [koStage(7, 'Clausura - Play-in', year + 1, 4, 30, 5), koStage(8, 'Clausura - Quarterfinals', year + 1, 5, 5, 6), koStage(9, 'Clausura - Semifinals', year + 1, 5, 15, 6), koStage(10, 'Clausura - Final', year + 1, 5, 25, 7)] },
    ],
  }),
  'col.1': (year) => ({
    season: { startDate: `${year}-01-01T05:00Z`, endDate: `${year}-12-31T05:00Z`, displayName: `${year} Colombian Primera A` },
    tournaments: [
      { id: 1, name: 'Apertura', start: iso(year, 1, 1), end: iso(year, 6, 5), startTs: D(year, 1, 24, 23),
        ko: [koStage(2, 'Apertura - Quarterfinals', year, 6, 8, 8), koStage(3, 'Apertura - Semifinals', year, 6, 17, 8), koStage(4, 'Apertura - Final', year, 6, 27, 8)] },
      { id: 5, name: 'Finalización', start: iso(year, 7, 1), end: iso(year, 11, 30), startTs: D(year, 7, 25, 23),
        ko: [koStage(6, 'Finalización - Quarterfinals', year, 12, 1, 8), koStage(7, 'Finalización - Semifinals', year, 12, 10, 8), koStage(8, 'Finalización - Final', year, 12, 20, 8)] },
    ],
  }),
};

const currentRounds = Number(roundsArg) || 13;
const LEAGUES = [
  { slug: 'eng.1', name: 'Premier League', fullName: 'English Premier League', clubs: realClubs, seasons: [
    { year: 2026, rounds: currentRounds, upcoming: true, coverage: 'full' },
    { year: 2025, rounds: 26, double: true, coverage: 'full' },
    { year: 2024, rounds: 26, double: true, coverage: 'partial' },
    { year: 2023, rounds: 26, double: true, coverage: 'scores' }] },
  { slug: 'esp.1', name: 'La Liga', fullName: 'Spanish LALIGA', clubs: 20, seasons: [{ year: 2026, rounds: 10, upcoming: true, coverage: 'full' }, { year: 2025, rounds: 14, coverage: 'full' }] },
  { slug: 'ger.1', name: 'Bundesliga', fullName: 'German Bundesliga', clubs: 18, seasons: [{ year: 2026, rounds: 10, upcoming: true, coverage: 'full' }, { year: 2025, rounds: 14, coverage: 'partial' }] },
  { slug: 'ita.1', name: 'Serie A', fullName: 'Italian Serie A', clubs: 20, seasons: [{ year: 2026, rounds: 10, upcoming: true, coverage: 'full' }, { year: 2025, rounds: 14, coverage: 'scores' }] },
  { slug: 'fra.1', name: 'Ligue 1', fullName: 'French Ligue 1', clubs: 18, seasons: [{ year: 2026, rounds: 10, upcoming: true, coverage: 'full' }, { year: 2025, rounds: 14, coverage: 'full' }] },
  { slug: 'arg.1', name: 'Liga Profesional', fullName: 'Argentine Liga Profesional de Fútbol', clubs: 30, format: 'tournaments', seasons: [
    { year: 2026, tournaments: 2, zones: true }, { year: 2025, tournaments: 2, zones: true }, { year: 2024, tournaments: 1, zones: false, clubs: 16 }] },
  { slug: 'usa.1', name: 'MLS', fullName: 'Major League Soccer', clubs: 30, format: 'planned', years: [2026, 2025], plan: PLANS['usa.1'] },
  { slug: 'mex.1', name: 'Liga MX', fullName: 'Mexican Liga MX', clubs: 18, format: 'planned', years: [2026, 2025], plan: PLANS['mex.1'] },
  { slug: 'col.1', name: 'Primera A', fullName: 'Colombian Primera A', clubs: 20, format: 'planned', years: [2026, 2025], plan: PLANS['col.1'] },
];

console.log(`→ ${outDir}`);
LEAGUES.forEach((lg, li) => {
  useClubs(typeof lg.clubs === 'number' ? syntheticClubs(li, lg.clubs) : lg.clubs);
  const leagueDir = join(outDir, lg.slug);
  mkdirSync(leagueDir, { recursive: true });
  if (lg.format === 'tournaments') { buildTournamentLeague(leagueDir, lg, li); return; }
  if (lg.format === 'planned') { buildPlannedLeague(leagueDir, lg, li); return; }
  for (const spec of lg.seasons) buildSeason(leagueDir, lg, spec, li);
  writeFileSync(join(leagueDir, 'seasons.json'), JSON.stringify(lg.seasons.map((x) => x.year)));
});

/* ECharts stub — loaded only when the app is opened with ?stubcharts=1 (never replaces a real echarts.min.js) */
const here = dirname(fileURLToPath(import.meta.url));
copyFileSync(join(here, 'echarts-stub.js'), join(dirname(outDir), 'echarts-stub.js'));
