import test from 'node:test';
import assert from 'node:assert/strict';
import { LEAGUES, zoneBands, seasonLabelFor, currentSeasonFor, firstSeasonOf } from '../js/leagues.js';
import { standings, splitByGroup, positionHistory, buildGames } from '../js/stats.js';
import { numberMatchweeks } from '../js/model.js';
import { S, setDataset, setTournament, applyScope, tableOptions, tournamentName, seasonTitle, period, groupOf, finished } from '../js/state.js';
import { seasonStages } from '../js/stages.js';
import { parseRange } from '../js/scope.js';

const ARG = LEAGUES['arg.1'];

/* ── league config ── */
test('Argentina: calendar-year seasons, labels, and the per-zone top-8 band', () => {
  assert.equal(seasonLabelFor(ARG, 2026), '2026'); assert.equal(seasonLabelFor(LEAGUES['eng.1'], 2026), '2026-27');
  assert.equal(currentSeasonFor(ARG, new Date(Date.UTC(2027, 1, 3))), 2027, 'in February 2027 the Argentine season is 2027');
  assert.equal(currentSeasonFor(LEAGUES['eng.1'], new Date(Date.UTC(2027, 1, 3))), 2026, '…while the Premier League is still on 2026-27');
  assert.equal(firstSeasonOf(ARG), 2002); assert.equal(firstSeasonOf(LEAGUES['eng.1']), 1992);
  assert.deepEqual(zoneBands(ARG.zones, 15, ARG.zoneLabels).map((b) => b.label), ['Top 8 · Knockout places']);
});

/* ── zones ── */
const ids = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const groups = [{ id: '1', name: 'Group A', teamIds: ids('a', 15) }, { id: '2', name: 'Group B', teamIds: ids('b', 15) }];
const teams = new Map([...groups[0].teamIds, ...groups[1].teamIds].map((id) => [id, { id, name: id.toUpperCase() }]));
// every club won one game by a distinct margin, so each zone's order is a1 > a2 > … and b1 > b2 > …
const gamesMap = new Map([...teams.keys()].map((id) => [id, [{ result: 'W', gf: 40 - Number(id.slice(1)) * 2 - (id[0] === 'b' ? 1 : 0), ga: 0, venue: 'H', pts: 3 }]]));

test('standings with groups ranks each club inside its own zone', () => {
  const rows = standings(gamesMap, teams, { zones: ARG.zones, groups });
  assert.equal(rows.length, 30);
  assert.deepEqual(rows.slice(0, 4).map((r) => r.teamId), ['a1', 'b1', 'a2', 'b2'], 'zone leaders first, then the runners-up…');
  for (const g of ['Group A', 'Group B']) {
    const z = rows.filter((r) => r.group === g);
    assert.deepEqual(z.map((r) => r.rank), Array.from({ length: 15 }, (_, i) => i + 1));
  }
});
test('the top-8 band applies per zone (16 clubs qualify), nothing else is banded', () => {
  const rows = standings(gamesMap, teams, { zones: ARG.zones, groups });
  assert.equal(rows.filter((r) => r.zone === 'top').length, 16);
  assert.ok(rows.filter((r) => r.zone === 'top').every((r) => r.rank <= 8));
  assert.ok(rows.filter((r) => r.zone !== 'top').every((r) => r.zone === null));
});
test('a club missing from every zone is kept, in an "Other" group', () => {
  const rows = standings(gamesMap, teams, { zones: ARG.zones, groups: [{ ...groups[0], teamIds: groups[0].teamIds.slice(0, 14) }, groups[1]] });
  assert.equal(rows.find((r) => r.teamId === 'a15').group, 'Other');
});
test('splitByGroup gives one table per zone, in zone order, sorted by rank', () => {
  const tables = splitByGroup(standings(gamesMap, teams, { zones: ARG.zones, groups }));
  assert.deepEqual(tables.map((t) => [t.name, t.rows.length]), [['Group A', 15], ['Group B', 15]]);
  assert.deepEqual(tables[1].rows.slice(0, 2).map((r) => r.teamId), ['b1', 'b2']);
  assert.deepEqual(splitByGroup([{ rank: 1 }]).map((t) => t.name), [null], 'no groups → a single unnamed table');
});
test('positionHistory with groups reports ranks within the zone (never above the zone size)', () => {
  const g2 = new Map([...teams.keys()].map((id) => [id, [{ result: 'W', gf: 2, ga: 0, venue: 'H', pts: 3 }, { result: 'D', gf: 1, ga: 1, venue: 'A', pts: 1 }]]));
  const h = positionHistory(g2, teams, { zones: ARG.zones, groups });
  for (const { rank } of h.byTeam.values()) for (const r of rank) assert.ok(r >= 1 && r <= 15, `rank ${r} out of range for a 15-club zone`);
});

/* ── matchweeks restart per tournament; knockouts have none ── */
test('numberMatchweeks restarts per group and skips knockouts', () => {
  const m = (id, t, h, a, ko = false) => ({ id, ts: id, completed: true, tournamentId: t, knockout: ko, home: { id: h }, away: { id: a } });
  const ms = [m(1, 'A', 'x', 'y'), m(2, 'A', 'x', 'z'), m(3, 'A', 'x', 'y', true), m(4, 'B', 'x', 'y')];
  numberMatchweeks(ms, (q) => q.tournamentId, (q) => !q.knockout);
  assert.deepEqual(ms.map((q) => q.matchweek), [1, 2, null, 1], 'the second tournament starts again from matchweek 1');
});

/* ── the store: tournaments, playoffs, zones ── */
const std = { seasons: [{ year: 2026, displayName: '2026 Argentine Liga Profesional de Fútbol', startDate: '2026-01-01T05:00Z', endDate: '2026-12-31T05:00Z', types: [
  { id: '1', name: 'Torneo Apertura', startDate: '2026-01-01T05:00Z', endDate: '2026-05-07T05:00Z', hasStandings: true },
  { id: '2', name: 'Apertura - Final', startDate: '2026-05-07T05:00Z', endDate: '2026-07-01T05:00Z', hasStandings: false },
  { id: '6', name: 'Torneo Clausura', startDate: '2026-07-01T05:00Z', endDate: '2026-11-09T05:00Z', hasStandings: true },
  { id: '7', name: 'Clausura - Round of 16', startDate: '2026-11-09T05:00Z', endDate: '2026-12-31T05:00Z', hasStandings: false },
] }] };
const raw = (id, date, h, a, hs, as, slug) => ({
  id: String(id), date, season: { year: 2026, slug },
  status: { type: { completed: true, state: 'post', shortDetail: 'FT' }, displayClock: "90'" },
  competitions: [{ attendance: 0, venue: {}, details: [], competitors: [
    { homeAway: 'home', score: String(hs), team: { id: h, displayName: h.toUpperCase(), abbreviation: h }, statistics: [] },
    { homeAway: 'away', score: String(as), team: { id: a, displayName: a.toUpperCase(), abbreviation: a }, statistics: [] }] }], links: [],
});
const payload = { leagues: [{ season: { year: 2026, displayName: '2026 Argentine Liga Profesional de Fútbol', startDate: '2026-01-01T05:00Z', endDate: '2026-12-31T05:00Z' } }], events: [
  raw(1, '2026-02-01T20:00Z', 'a', 'b', 2, 0, 'torneo-apertura'), raw(2, '2026-02-08T20:00Z', 'b', 'c', 1, 1, 'torneo-apertura'),
  raw(3, '2026-05-20T20:00Z', 'a', 'c', 1, 0, 'apertura---final'),
  raw(4, '2026-08-01T20:00Z', 'a', 'b', 0, 1, 'torneo-clausura'), raw(5, '2026-08-08T20:00Z', 'b', 'c', 3, 0, 'torneo-clausura'), raw(6, '2026-08-15T20:00Z', 'c', 'a', 2, 2, 'torneo-clausura'),
  raw(7, '2026-11-21T20:00Z', 'b', 'a', 1, 0, 'clausura---round-of-16'),
] };
const meta = { league: 'arg.1', year: 2026, seasonInfo: seasonStages(std, 2026), groups: [
  { typeId: '6', groups: [{ id: '1', name: 'Group A', teamIds: ['a', 'c'] }, { id: '2', name: 'Group B', teamIds: ['b'] }] },
] };

test('setDataset splits a tournament league into tournaments, league phase and playoffs', () => {
  S.range = parseRange('all');
  setDataset([payload], meta);
  assert.equal(S.league.slug, 'arg.1'); assert.equal(S.season.label, '2026');
  assert.deepEqual(S.tournaments.map((t) => t.name), ['Apertura', 'Clausura']);
  setTournament('6');
  assert.deepEqual(S.matches.map((m) => m.id), ['4', '5', '6'], 'only the Clausura league phase feeds the tables');
  assert.deepEqual(S.playoffs.map((m) => m.id), ['7'], 'its knockout is kept apart');
  assert.deepEqual(S.table.map((r) => r.group).sort(), ['Group A', 'Group A', 'Group B'], 'clubs are ranked within their zone');
  assert.equal(groupOf('b'), 'Group B'); assert.equal(tournamentName(), 'Clausura');
  assert.equal(S.table.find((r) => r.teamId === 'a').P, 2, 'the playoff defeat does not count in the table');
  assert.equal(S.byId.get('7').knockout, true, 'a playoff match can still be opened from anywhere');
});
test('switching tournament swaps the data; clubs without zone info fall back to one combined table', () => {
  setTournament('1');
  assert.deepEqual(S.matches.map((m) => m.id), ['1', '2']); assert.deepEqual(S.playoffs.map((m) => m.id), ['3']);
  assert.deepEqual(S.groups, [], 'no zones known for the Apertura in this data');
  assert.ok(S.table.every((r) => !r.group), 'one combined table');
  assert.equal(tableOptions().zones.top, ARG.zones.top * ARG.groups, 'the knockout band is widened to cover both zones');
  setTournament('nope');
  assert.equal(S.tournament, '1', 'an unknown tournament is ignored');
});
test('matchweeks restart in the second tournament; playoff matches have none', () => {
  setTournament('6');
  // Clausura league phase: a–b (both on their 1st game), b–c (b's 2nd, c's 1st), c–a (both on their 2nd)
  assert.deepEqual(S.matches.map((m) => m.matchweek), [1, 2, 2]);
  assert.equal(S.byId.get('4').matchweek, 1); assert.equal(S.byId.get('1').matchweek, 1, 'Apertura matchday 1 is also matchweek 1');
  assert.equal(S.byId.get('7').matchweek, null);
});
test('title and wording follow the tournament', () => {
  setTournament('6');
  assert.equal(seasonTitle(), 'Liga Profesional 2026 · Clausura'); assert.equal(period(), 'the Clausura');
  applyScope(parseRange('c:2026-08-05_2026-08-31'));
  assert.equal(period(), 'this date range'); assert.deepEqual(S.matches.map((m) => m.id), ['5', '6']);
  assert.equal(S.bounds.active, true);
  applyScope(parseRange('all'));
});
test('a date range is resolved against the selected tournament, not the whole year', () => {
  setTournament('1');
  applyScope(parseRange('7d')); // anchored on the latest finished match *in the Apertura* (the 20 May final), not on the Clausura
  assert.deepEqual([S.matches.length, S.playoffs.length], [0, 1]);
  applyScope(parseRange('all'));
});
test('a season with a single tournament shows no tournament chrome', () => {
  const one = { ...std, seasons: [{ ...std.seasons[0], types: [{ id: '1', name: '2024 Argentine Liga Profesional', startDate: '2026-01-01T05:00Z', endDate: '2026-12-31T05:00Z', hasStandings: true }] }] };
  setDataset([payload], { ...meta, seasonInfo: seasonStages(one, 2026), groups: [] });
  assert.equal(S.tournaments.length, 1); assert.equal(seasonTitle(), 'Liga Profesional 2026');
  assert.equal(S.matches.length, 7, 'with only a table stage everything is league phase');
});
test('European leagues are untouched: no tournaments, no playoffs, one table', () => {
  setDataset([payload], { league: 'eng.1', year: 2026 });
  assert.deepEqual([S.tournaments.length, S.playoffs.length, S.groups.length], [0, 0, 0]);
  assert.equal(S.matches.length, 7); assert.equal(S.season.label, '2026');
  assert.equal(finished().length, 7);
});
