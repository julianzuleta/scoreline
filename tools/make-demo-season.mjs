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

const WORDS = ['Alba', 'Brava', 'Cruz', 'Dorada', 'Esmera', 'Fuerte', 'Gala', 'Haven', 'Isla', 'Jade', 'Kora', 'Luna', 'Monte', 'Norte', 'Oro', 'Prado', 'Quinta', 'Roca', 'Sol', 'Torre'];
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
];

console.log(`→ ${outDir}`);
LEAGUES.forEach((lg, li) => {
  useClubs(typeof lg.clubs === 'number' ? syntheticClubs(li, lg.clubs) : lg.clubs);
  const leagueDir = join(outDir, lg.slug);
  mkdirSync(leagueDir, { recursive: true });
  for (const spec of lg.seasons) buildSeason(leagueDir, lg, spec, li);
  writeFileSync(join(leagueDir, 'seasons.json'), JSON.stringify(lg.seasons.map((x) => x.year)));
});

/* ECharts stub — loaded only when the app is opened with ?stubcharts=1 (never replaces a real echarts.min.js) */
const here = dirname(fileURLToPath(import.meta.url));
copyFileSync(join(here, 'echarts-stub.js'), join(dirname(outDir), 'echarts-stub.js'));
