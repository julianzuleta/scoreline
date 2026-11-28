// DEV TOOL — builds a SYNTHETIC multi-week season for offline UI testing.
// It clones the structure of a real ESPN scoreboard payload and fills it with
// seeded-random results. Output goes to .fixtures/demo/ (git-ignored) and is only
// ever read when the app is opened with  ?fixtures=demo  — never in normal use.
//
//   node tools/make-demo-season.mjs .fixtures/scoreboard.json .fixtures/demo
//   node tools/make-demo-season.mjs <template.json> <outDir> [rounds]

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

/* teams from the template payload */
const teamMap = new Map();
for (const ev of tpl.events) for (const c of ev.competitions[0].competitors) teamMap.set(String(c.team.id), c.team);
const teams = [...teamMap.values()].map((t) => ({ ...t, id: String(t.id), att: 0.7 + rnd() * 0.9, def: 0.7 + rnd() * 0.9, fans: ri(28000, 58000) }));
const n = teams.length; // 14 in the real fixture → 13 rounds × 7 matches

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
const schedule = roundRobin(teams);
const totalRounds = Math.min(Number(roundsArg) || schedule.length, schedule.length);

const tmplEvent = tpl.events[0];
const tmplDetail = tmplEvent.competitions[0].details.find((d) => d.scoringPlay) ?? tmplEvent.competitions[0].details[0];
const isoMin = (d) => d.toISOString().slice(0, 16) + 'Z';
const start = Date.UTC(2026, 7, 22, 15, 0); // Sat 22 Aug 2026
const KICKOFFS = [[0, 12, 30], [0, 15, 0], [0, 15, 0], [0, 15, 0], [0, 17, 30], [1, 14, 0], [1, 16, 30]];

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
const squads = new Map(teams.map((t) => [t.id, Array.from({ length: 16 }, (_, i) => ({ n: i + 1, id: `${t.id}${String(i + 1).padStart(2, '0')}`, name: `${t.abbreviation} Player ${i + 1}`, short: `${t.abbreviation} P${i + 1}`, teamId: t.id, w: i < 4 ? 5 : i < 9 ? 2 : 1 }))]));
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
  const id = String(401880000 + idx);
  const competitors = [[home, 'home', hs, possH], [away, 'away', as, 100 - possH]].map(([t, ha, sc, pp], i) => {
    const c = JSON.parse(JSON.stringify(comp.competitors[0]));
    c.id = t.id; c.uid = `s:600~t:${t.id}`; c.order = i; c.homeAway = ha; c.score = String(sc); c.winner = false;
    c.team = { ...JSON.parse(JSON.stringify(t)), id: t.id };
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

/* build per-date payloads */
const byDate = new Map();
let idx = 0;
const calendar = [];
for (let r = 0; r <= totalRounds; r++) {
  const completed = r < totalRounds;
  const pairs = r < schedule.length ? schedule[r] : schedule[r % schedule.length].map(([a, b]) => [b, a]);
  pairs.forEach(([home, away], i) => {
    const [dayOff, hh, mm] = KICKOFFS[i % KICKOFFS.length];
    const kickoff = start + (r * 7 + dayOff) * 864e5 + (hh - 15) * 36e5 + mm * 6e4;
    const ev = makeMatch(idx++, home, away, kickoff, completed);
    const key = new Date(kickoff).toISOString().slice(0, 10);
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(ev);
  });
}
for (const k of byDate.keys()) calendar.push(`${k}T07:00Z`);
calendar.sort();

const names = [];
for (const [k, events] of [...byDate].sort()) {
  const payload = { leagues: [{ ...tpl.leagues[0], calendar }], events, provider: tpl.provider };
  const name = `scoreboard-${k.replace(/-/g, '')}.json`;
  writeFileSync(join(outDir, name), JSON.stringify(payload));
  names.push(name);
}
writeFileSync(join(outDir, 'index.json'), JSON.stringify(names));

/* ECharts stub — loaded only when the app is opened with ?stubcharts=1 (never replaces a real echarts.min.js) */
const here = dirname(fileURLToPath(import.meta.url));
copyFileSync(join(here, 'echarts-stub.js'), join(dirname(outDir), 'echarts-stub.js'));

console.log(`wrote ${names.length} matchday files, ${idx} matches (${totalRounds} played rounds + 1 upcoming) for ${n} teams → ${outDir}`);
