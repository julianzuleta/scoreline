import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseClock, bucketOf, normalizeEvent, buildDataset } from '../js/model.js';
import {
  buildGames, standings, positionHistory, streak, STREAKS, gameState, tally,
  leagueSummary, playerStats, scorelineMatrix, goalBuckets, records, radarProfiles, rolling, cumulative,
} from '../js/stats.js';

const FIXTURE = new URL('../.fixtures/scoreboard.json', import.meta.url);
const hasFixture = existsSync(FIXTURE);
const raw = hasFixture ? JSON.parse(readFileSync(FIXTURE, 'utf8')) : null;

/* ───────── model: clock parsing ───────── */

test('parseClock handles plain and stoppage-time minutes', () => {
  assert.deepEqual(parseClock("57'"), { base: 57, added: 0, key: 57, label: "57'" });
  const s = parseClock("45'+3'");
  assert.equal(s.base, 45); assert.equal(s.added, 3); assert.equal(s.label, "45+3'");
  assert.ok(parseClock("45'+3'").key > parseClock("45'").key);
  assert.ok(parseClock("45'+3'").key < parseClock("46'").key);
  assert.equal(parseClock('').base, 0);
});

test('bucketOf puts stoppage time in the closing bucket of its half', () => {
  assert.equal(bucketOf(1), 0); assert.equal(bucketOf(15), 0); assert.equal(bucketOf(16), 1);
  assert.equal(bucketOf(45), 2); assert.equal(bucketOf(46), 3); assert.equal(bucketOf(90), 5);
});

/* ───────── model: against the real ESPN payload ───────── */

test('fixture: normalises all events', { skip: !hasFixture }, () => {
  const { teams, matches } = buildDataset([raw]);
  assert.equal(matches.length, raw.events.length);
  assert.equal(teams.size, raw.events.length * 2);
  for (const m of matches) {
    assert.ok(m.completed, `${m.id} should be finished`);
    assert.equal(typeof m.home.score, 'number');
    assert.ok(teams.get(m.home.id)?.logo.startsWith('https://'));
  }
});

test('fixture: timed goal events agree with the final score for every match', { skip: !hasFixture }, () => {
  const { matches } = buildDataset([raw]);
  for (const m of matches) {
    const h = m.goals.filter((g) => g.teamId === m.home.id).length;
    const a = m.goals.filter((g) => g.teamId === m.away.id).length;
    assert.equal(h, m.home.score, `${m.id} home goals`);
    assert.equal(a, m.away.score, `${m.id} away goals`);
    assert.equal(m.home.stats.goalsStat, m.home.score, `${m.id} stat totalGoals`);
  }
});

test('fixture: zero attendance is treated as unknown', { skip: !hasFixture }, () => {
  const { matches } = buildDataset([raw]);
  assert.ok(matches.some((m) => m.attendance === null), 'expected at least one unknown attendance');
  assert.ok(matches.every((m) => m.attendance === null || m.attendance > 0));
});

test('fixture: own goal is credited to the beneficiary but charged to the other team’s player', { skip: !hasFixture }, () => {
  const { matches } = buildDataset([raw]);
  const og = matches.flatMap((m) => m.goals.map((e) => ({ m, e }))).find((x) => x.e.kind === 'ownGoal');
  assert.ok(og, 'fixture has an own goal');
  assert.equal(og.e.playerTeamId, null);
  const ps = playerStats(matches).find((p) => p.name === og.e.player);
  assert.equal(ps.ownGoals, 1);
  assert.equal(ps.goals, 0);
  const otherTeam = og.e.teamId === og.m.home.id ? og.m.away.id : og.m.home.id;
  assert.equal(ps.teamId, otherTeam);
});

test('fixture: games, standings and league totals are self-consistent', { skip: !hasFixture }, () => {
  const { teams, matches } = buildDataset([raw]);
  const games = buildGames(matches);
  const totalGames = [...games.values()].reduce((s, g) => s + g.length, 0);
  assert.equal(totalGames, matches.length * 2);
  const table = standings(games, teams);
  assert.equal(table.reduce((s, r) => s + r.W, 0), table.reduce((s, r) => s + r.L, 0));
  assert.equal(table.reduce((s, r) => s + r.GF, 0), table.reduce((s, r) => s + r.GA, 0));
  const lg = leagueSummary(matches);
  assert.equal(table.reduce((s, r) => s + r.GF, 0), lg.goals);
  assert.equal(lg.homeWins + lg.awayWins + lg.draws, lg.played);
  assert.equal(scorelineMatrix(matches).flat().reduce((s, x) => s + x, 0), lg.played);
  // radar percentiles stay in range
  const { radar } = radarProfiles(games);
  for (const rows of radar.values()) for (const r of rows) if (r.pct !== null) assert.ok(r.pct >= 0 && r.pct <= 100);
});

/* ───────── stats: hand-built mini-season ───────── */

function mk(id, day, home, away, hs, as, goals = []) {
  const ev = goals.map(([min, team, added = 0]) => ({
    kind: 'goal', minute: min, added, key: min + added / 100, half: min <= 45 ? 1 : 2,
    bucket: bucketOf(min), teamId: team, player: `P-${team}-${min}`, playerId: `${team}${min}`,
  }));
  return {
    id, ts: Date.UTC(2026, 7, day), completed: true,
    home: { id: home, score: hs, stats: { shots: 10, shotsOnTarget: 4, possession: 55, corners: 5, fouls: 10 } },
    away: { id: away, score: as, stats: { shots: 8, shotsOnTarget: 3, possession: 45, corners: 3, fouls: 12 } },
    goals: ev, cards: [], events: ev, attendance: 30000,
  };
}
const teams = new Map(['A', 'B', 'C'].map((id) => [id, { id, name: `Team ${id}` }]));
const season = [
  mk('1', 1, 'A', 'B', 2, 0, [[10, 'A'], [70, 'A']]),
  mk('2', 8, 'B', 'C', 1, 1, [[30, 'B'], [88, 'C']]),
  mk('3', 15, 'C', 'A', 0, 3, [[5, 'A'], [50, 'A'], [90, 'A', 2]]),
  mk('4', 22, 'A', 'C', 1, 2, [[20, 'C'], [40, 'A'], [85, 'C']]),
];

test('standings: points, goal difference, ordering', () => {
  const games = buildGames(season);
  const t = standings(games, teams);
  assert.deepEqual(t.map((r) => r.teamId), ['A', 'C', 'B']);
  const a = t[0];
  assert.deepEqual([a.P, a.W, a.D, a.L, a.GF, a.GA, a.Pts], [3, 2, 0, 1, 6, 2, 6]);
  assert.equal(t.find((r) => r.teamId === 'C').Pts, 4);
  assert.equal(t.find((r) => r.teamId === 'B').Pts, 1);
  assert.deepEqual(t.map((r) => r.rank), [1, 2, 3]);
});

test('standings: venue split and last-N filter', () => {
  const games = buildGames(season);
  const home = standings(games, teams, { venue: 'H' });
  assert.equal(home.find((r) => r.teamId === 'A').P, 2);
  const last1 = standings(games, teams, { last: 1 });
  assert.ok(last1.every((r) => r.P <= 1));
});

test('positionHistory ranks the table after each team’s n-th game', () => {
  const games = buildGames(season);
  const h = positionHistory(games, teams);
  assert.equal(h.rounds, 3);
  assert.equal(h.byTeam.get('A').points.at(-1), 6);
  assert.equal(h.byTeam.get('A').rank[0], 1); // 3 pts after one game
});

test('streaks: longest, current, and the game range', () => {
  const games = buildGames(season).get('A');
  const s = streak(games, STREAKS.win.test);
  assert.equal(s.longest, 2); assert.equal(s.current, 0); assert.deepEqual([s.from, s.to], [1, 2]);
  const unb = streak(games, STREAKS.unbeaten.test);
  assert.equal(unb.longest, 2);
});

test('gameState: scoring first, comebacks, dropped leads, HT state', () => {
  const games = buildGames(season);
  // A scored first in matches 1 and 3, conceded first in match 4 (C 20')
  const gs = gameState(games.get('A'));
  assert.equal(gs.scoredFirst.games, 2);
  assert.equal(gs.scoredFirst.Pts, 6);
  assert.equal(gs.concededFirst.games, 1);
  assert.equal(gs.concededFirst.Pts, 0);
  // C: scored first only in match 4; conceded first in matches 2 and 3
  const c = gameState(games.get('C'));
  assert.equal(c.scoredFirst.games, 1);
  assert.equal(c.concededFirst.games, 2);
  // C trailed only in match 2 (B 30') and rescued a point at 88'
  assert.equal(c.comebackGames, 1);
  assert.equal(c.pointsFromTrailing, 1);
  // A trailed in match 4 (C 20') and lost → no points from trailing
  assert.equal(gs.pointsFromTrailing, 0);
});

test('gameState counts a lead that was thrown away', () => {
  const m = mk('x', 1, 'A', 'B', 1, 2, [[10, 'A'], [60, 'B'], [80, 'B']]);
  const g = buildGames([m]).get('A')[0];
  assert.equal(g.led, true);
  assert.equal(gameState([g]).pointsDroppedFromLead, 3);
});

test('goal buckets split scored vs conceded by 15-minute window', () => {
  const b = goalBuckets(buildGames(season).get('A'));
  assert.equal(b.for.reduce((s, x) => s + x, 0), 6);
  assert.equal(b.for[4], 1); // 70'
  assert.equal(b.for[5], 1); // 90+2' only (the 85' goal in match 4 was C's)
  assert.equal(b.against[5], 1); // C's 85'
});

test('rolling average & cumulative sum', () => {
  assert.deepEqual(rolling([3, 0, 3, 3], 2), [3, 1.5, 1.5, 3]);
  assert.deepEqual(cumulative([{ pts: 3 }, { pts: 1 }, { pts: 0 }], (g) => g.pts), [3, 4, 4]);
});

test('records and tally basics', () => {
  const r = records(season, buildGames(season));
  assert.equal(r.biggestWins[0].id, '3');
  assert.equal(tally(buildGames(season).get('B')).CS, 0);
  assert.ok(r.streaks.win[0].longest >= 1);
});
