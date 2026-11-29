import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { buildDataset } from '../js/model.js';
import { slugify, seasonStages, seasonList, classifyMatch, defaultTournament, groupsFromStandings, tournamentLabel } from '../js/stages.js';

test('slugify mirrors ESPN’s stage slugs', () => {
  assert.equal(slugify('Clausura - Round of 16'), 'clausura---round-of-16');
  assert.equal(slugify('Torneo Clausura'), 'torneo-clausura');
  assert.equal(slugify('Copa Diego Armando Maradona - Fase Campeón'), 'copa-diego-armando-maradona---fase-campeon');
  assert.equal(tournamentLabel('Torneo Apertura'), 'Apertura');
});

/* ── a small hand-built season shaped like ESPN's ── */
const std = { seasons: [{ year: 2026, displayName: '2026 Argentine Liga Profesional de Fútbol', startDate: '2026-01-01T05:00Z', endDate: '2026-12-31T05:00Z', types: [
  { id: '1', name: 'Torneo Apertura', startDate: '2026-01-01T05:00Z', endDate: '2026-05-07T05:00Z', hasStandings: true },
  { id: '2', name: 'Apertura - Round of 16', startDate: '2026-05-07T05:00Z', endDate: '2026-05-12T05:00Z', hasStandings: false },
  { id: '3', name: 'Apertura - Final', startDate: '2026-05-12T05:00Z', endDate: '2026-07-01T05:00Z', hasStandings: false },
  { id: '6', name: 'Torneo Clausura', startDate: '2026-07-01T05:00Z', endDate: '2026-11-09T05:00Z', hasStandings: true },
  { id: '7', name: 'Clausura - Round of 16', startDate: '2026-11-09T05:00Z', endDate: '2026-11-24T05:00Z', hasStandings: false },
] }, { year: 2024, displayName: '2024 Argentine Liga Profesional', startDate: '2024-05-01T05:00Z', endDate: '2024-12-28T05:00Z', types: [
  { id: '1', name: '2024 Argentine Liga Profesional', startDate: '2024-05-01T05:00Z', endDate: '2024-12-28T05:00Z', hasStandings: true },
] }, { year: 2019, displayName: '2019-20 Argentine Superliga', startDate: '2019-07-01T05:00Z', endDate: '2020-07-01T05:00Z', types: [
  { id: '1', name: 'Superliga Argentina 2019-20', startDate: '2019-07-01T05:00Z', endDate: '2020-07-01T05:00Z', hasStandings: true },
] }] };

test('seasonStages groups knockout rounds under the tournament before them', () => {
  const s = seasonStages(std, 2026);
  assert.equal(s.label, '2026');
  assert.deepEqual(s.tournaments.map((t) => [t.id, t.playoffStageIds]), [['1', ['2', '3']], ['6', ['7']]]);
  assert.equal(s.stages.find((x) => x.id === '7').slug, 'clausura---round-of-16');
  assert.equal(s.stages.find((x) => x.id === '6').table, true);
  assert.equal(seasonStages(std, 2030), null);
});
test('a season with one tournament has one tournament; labels follow ESPN’s names', () => {
  assert.equal(seasonStages(std, 2024).tournaments.length, 1);
  assert.equal(seasonStages(std, 2019).label, '2019-20');
  assert.deepEqual(seasonList(std).map((s) => s.year), [2026, 2024, 2019]);
});

const mk = (ts, slug) => ({ ts, stageSlug: slug });
test('classifyMatch uses the match’s stage slug first', () => {
  const s = seasonStages(std, 2026);
  const a = classifyMatch(mk(Date.parse('2026-11-21T15:00Z'), 'clausura---round-of-16'), s);
  assert.deepEqual([a.stage.id, a.tournamentId, a.knockout], ['7', '6', true]);
  const b = classifyMatch(mk(Date.parse('2026-03-01T15:00Z'), 'torneo-apertura'), s);
  assert.deepEqual([b.stage.id, b.tournamentId, b.knockout], ['1', '1', false]);
});
test('classifyMatch falls back to the date when the slug is unknown or missing', () => {
  const s = seasonStages(std, 2026);
  assert.deepEqual([classifyMatch(mk(Date.parse('2026-09-12T15:00Z'), null), s).tournamentId, classifyMatch(mk(Date.parse('2026-09-12T15:00Z'), null), s).knockout], ['6', false]);
  assert.equal(classifyMatch(mk(Date.parse('2026-05-09T15:00Z'), 'who-knows'), s).knockout, true, 'a date inside a knockout window');
  assert.equal(classifyMatch(mk(Date.parse('2026-12-20T15:00Z'), null), s).tournamentId, '6', 'after every window: the latest stage');
  assert.deepEqual(classifyMatch(mk(0, null), { stages: [] }), { stage: null, tournamentId: null, knockout: false });
});

test('defaultTournament is the latest one that has started', () => {
  const s = seasonStages(std, 2026);
  assert.equal(defaultTournament(s, Date.parse('2026-03-01')), '1');
  assert.equal(defaultTournament(s, Date.parse('2026-11-28')), '6');
  assert.equal(defaultTournament(s, Date.parse('2025-12-01')), '1', 'before anything has started: the first');
  assert.equal(defaultTournament(seasonStages(std, 2024), Date.parse('2024-09-01')), '1');
  assert.equal(defaultTournament(null), null);
});

test('groupsFromStandings reads zones and the tournament they belong to', () => {
  const g = groupsFromStandings({ children: [
    { id: '1', name: 'Group A', standings: { season: 2026, seasonType: 6, entries: [{ team: { id: 5 } }, { team: { id: 7 } }] } },
    { id: '2', name: 'Group B', standings: { season: 2026, seasonType: 6, entries: [{ team: { id: 3 } }] } },
  ] });
  assert.equal(g.typeId, '6'); assert.deepEqual(g.groups.map((x) => [x.name, x.teamIds]), [['Group A', ['5', '7']], ['Group B', ['3']]]);
  assert.deepEqual(groupsFromStandings({}), { typeId: null, season: null, groups: [] });
});

/* ── against ESPN's real Argentina payloads, if they have been saved ── */
const FILE = (n) => new URL(`../.fixtures/${n}`, import.meta.url);
const real = existsSync(FILE('arg.1.json')) && existsSync(FILE('arg.1-standings.json'));
const load = (n) => JSON.parse(readFileSync(FILE(n), 'utf8'));

test('real Argentina standings: 25 seasons since 2002, with the current one split into Apertura and Clausura', { skip: !real }, () => {
  const list = seasonList(load('arg.1-standings.json'));
  assert.equal(list[0].year, 2026); assert.ok(list.at(-1).year <= 2002 + 0, `oldest season ${list.at(-1).year}`);
  assert.ok(list.length >= 24, String(list.length));
  const s26 = list[0];
  assert.deepEqual(s26.tournaments.map((t) => t.name), ['Torneo Apertura', 'Torneo Clausura']);
  assert.equal(s26.tournaments[1].playoffStageIds.length, 4);
  assert.equal(list.find((s) => s.year === 2024).tournaments.length, 1, '2024 was a single tournament');
});

test('real Argentina payloads: the Round-of-16 matches are knockouts of the Clausura', { skip: !real }, () => {
  const season = seasonStages(load('arg.1-standings.json'), 2026);
  const { matches } = buildDataset([load('arg.1.json')]);
  assert.equal(matches.length, 2);
  for (const m of matches) {
    assert.equal(m.stageSlug, 'clausura---round-of-16');
    const c = classifyMatch(m, season);
    assert.deepEqual([c.stage.name, c.tournamentId, c.knockout], ['Clausura - Round of 16', '6', true]);
  }
  assert.equal(defaultTournament(season, Date.parse('2026-11-28')), '6');
});

test('real Argentina standings: two zones of 15 clubs, tied to tournament 6 (Clausura)', { skip: !real }, () => {
  const g = groupsFromStandings(load('arg.1-standings.json'));
  assert.equal(g.typeId, '6');
  assert.deepEqual(g.groups.map((x) => [x.name, x.teamIds.length]), [['Group A', 15], ['Group B', 15]]);
  assert.equal(new Set(g.groups.flatMap((x) => x.teamIds)).size, 30, 'no club is in both zones');
});
