import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seasonLabel, currentSeasonYear, coverageOf, coverageDetail, describeCoverage, windowContains, parseRange, customRange, resolveRange,
  filterMatches, monthsOf, readScope, writeScope, dayKey, parseDay, RANGE_PRESETS,
} from '../js/scope.js';

// Build local-time timestamps so these tests pass in any timezone.
const at = (y, m, d, hh = 15) => new Date(y, m - 1, d, hh, 0).getTime();
const match = (id, ts, completed = true) => ({ id, ts, completed });
const season = [
  match('a', at(2026, 8, 22)), match('b', at(2026, 9, 12)), match('c', at(2026, 10, 3)),
  match('d', at(2026, 10, 31)), match('e', at(2026, 11, 21)), match('f', at(2026, 11, 28)), match('g', at(2026, 12, 5), false),
];

test('season labels handle century roll-over', () => {
  assert.equal(seasonLabel(2026), '2026-27');
  assert.equal(seasonLabel(1999), '1999-00');
  assert.equal(seasonLabel(1992), '1992-93');
});

test('current season year follows the 1 June boundary', () => {
  assert.equal(currentSeasonYear(new Date(Date.UTC(2026, 10, 28))), 2026); // Nov 2026
  assert.equal(currentSeasonYear(new Date(Date.UTC(2027, 2, 1))), 2026);   // Mar 2027
  assert.equal(currentSeasonYear(new Date(Date.UTC(2027, 5, 2))), 2027);   // Jun 2027
});

/* ── coverage ── */
const ev = (done, stats, details) => ({
  status: { type: { completed: done } },
  competitions: [{ competitors: [{ statistics: stats }], details }],
});
const S3 = [{ displayValue: '1' }, { displayValue: '2' }, { displayValue: '3' }];
test('coverageOf: full / partial / scores / none', () => {
  assert.equal(coverageOf([ev(true, S3, [{}]), ev(true, S3, [{}]), ev(true, S3, [{}])]), 'full');
  assert.equal(coverageOf([ev(true, S3, []), ev(true, S3, []), ev(true, S3, [])]), 'partial');
  assert.equal(coverageOf([ev(true, [], [{}]), ev(true, [], [{}])]), 'partial');
  assert.equal(coverageOf([ev(true, [], []), ev(true, undefined, undefined)]), 'scores');
  assert.equal(coverageOf([ev(false, S3, [{}])]), 'none');
  assert.equal(coverageOf([]), 'none');
});
test('coverageOf tolerates the odd goalless, card-less match in an otherwise full sample', () => {
  const sample = [...Array(8)].map(() => ev(true, S3, [{}]));
  sample.push(ev(true, S3, [])); // 0-0 with no cards
  assert.equal(coverageOf(sample), 'full');
});

test('windowContains rejects a date outside ESPN’s season window', () => {
  const w = { startDate: '2025-06-01T04:00Z', endDate: '2026-06-01T03:59Z' };
  assert.equal(windowContains(w, '20251226'), true);
  assert.equal(windowContains(w, '20260102'), true);
  assert.equal(windowContains(w, '20241226'), false);
  assert.equal(windowContains({}, '20251226'), false);
});

/* ── ranges ── */
test('parseRange accepts presets, months, custom ranges and rejects junk', () => {
  assert.deepEqual(parseRange('all'), { id: 'all' });
  assert.equal(parseRange('30d').id, '30d');
  assert.deepEqual(parseRange('m:2026-10'), { id: 'm:2026-10', month: '2026-10' });
  assert.deepEqual(parseRange('c:2026-10-01_2026-10-31'), { id: 'c:2026-10-01_2026-10-31', from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(parseRange('c:2026-10-01_'), { id: 'c:2026-10-01_', from: '2026-10-01', to: null });
  assert.deepEqual(parseRange('c:_2026-10-31'), { id: 'c:_2026-10-31', from: null, to: '2026-10-31' });
  for (const junk of ['', 'weird', 'm:2026-13', 'c:_', 'c:2026-02-30x_', null, undefined]) assert.equal(parseRange(junk).id, 'all', String(junk));
});
test('a reversed custom range is swapped', () => {
  const r = customRange('2026-11-30', '2026-11-01');
  assert.equal(r.from, '2026-11-01'); assert.equal(r.to, '2026-11-30');
});

test('whole season does not filter', () => {
  const b = resolveRange('all', season);
  assert.equal(b.active, false);
  assert.equal(filterMatches(season, b).length, season.length);
});

test('"last N days" is anchored on the latest finished match, not on today', () => {
  const b = resolveRange('7d', season); // anchor = 28 Nov → the 7 days 22–28 Nov (21 Nov is out)
  assert.deepEqual(filterMatches(season, b).map((m) => m.id), ['f']);
  // boundary: the first moment of day 1 is in, the last moment of the day before is out
  const edge = [...season, match('in', new Date(2026, 10, 22, 0, 0, 1).getTime()), match('out', new Date(2026, 10, 21, 23, 59, 59).getTime())];
  assert.deepEqual(filterMatches(edge, resolveRange('7d', edge)).map((m) => m.id).sort(), ['f', 'in']);
  const b30 = resolveRange('30d', season); // 30 days ending 28 Nov → from 30 Oct
  assert.deepEqual(filterMatches(season, b30).map((m) => m.id), ['d', 'e', 'f']);
});
test('"last N days" over a finished season counts from the final match', () => {
  const past = [match('x', at(2025, 8, 16)), match('y', at(2026, 5, 24))];
  assert.deepEqual(filterMatches(past, resolveRange('30d', past)).map((m) => m.id), ['y']);
});

test('month and custom ranges include both end days entirely', () => {
  assert.deepEqual(filterMatches(season, resolveRange('m:2026-10', season)).map((m) => m.id), ['c', 'd']);
  const c = resolveRange(customRange('2026-11-21', '2026-11-28'), season);
  assert.deepEqual(filterMatches(season, c).map((m) => m.id), ['e', 'f']);
  const late = [match('late', new Date(2026, 10, 28, 23, 59).getTime())];
  assert.equal(filterMatches(late, resolveRange(customRange('2026-11-28', '2026-11-28'), late)).length, 1);
});
test('open-ended custom ranges', () => {
  assert.deepEqual(filterMatches(season, resolveRange(customRange('2026-11-01', ''), season)).map((m) => m.id), ['e', 'f', 'g']);
  assert.deepEqual(filterMatches(season, resolveRange(customRange('', '2026-09-30'), season)).map((m) => m.id), ['a', 'b']);
});
test('a range with no matches yields an empty list rather than throwing', () => {
  assert.equal(filterMatches(season, resolveRange('m:2027-02', season)).length, 0);
});
test('"last N days" with no finished matches falls back to the whole season', () => {
  const none = [match('u', at(2026, 12, 5), false)];
  assert.equal(resolveRange('7d', none).active, false);
});

test('monthsOf lists months with finished matches only, oldest first', () => {
  const ms = monthsOf(season);
  assert.deepEqual(ms.map((m) => m.id), ['2026-08', '2026-09', '2026-10', '2026-11']);
  assert.equal(ms.find((m) => m.id === '2026-10').count, 2);
});

test('every preset resolves', () => {
  for (const p of RANGE_PRESETS) assert.ok(resolveRange(p.id, season).label);
});

test('day helpers round-trip in local time', () => {
  assert.equal(dayKey(at(2026, 3, 9)), '2026-03-09');
  assert.equal(dayKey(parseDay('2026-03-09')), '2026-03-09');
  assert.equal(parseDay('nope'), null);
});

/* ── URL state ── */
test('readScope / writeScope round-trip and preserve unrelated params', () => {
  const s = readScope('?fixtures=demo&season=2024&range=m:2024-10');
  assert.equal(s.season, 2024); assert.equal(s.range.month, '2024-10');
  assert.equal(readScope('?season=1800').season, null);
  assert.equal(readScope('?season=abc').season, null);
  const out = writeScope('?fixtures=demo&season=2023', { season: 2024, range: parseRange('7d'), currentYear: 2026 });
  const p = new URLSearchParams(out);
  assert.equal(p.get('fixtures'), 'demo'); assert.equal(p.get('season'), '2024'); assert.equal(p.get('range'), '7d');
});
test('writeScope omits defaults (current season, whole-season range)', () => {
  assert.equal(writeScope('?season=2024&range=7d', { season: 2026, range: { id: 'all' }, currentYear: 2026 }), '');
  assert.equal(writeScope('?fixtures=1', { season: null, range: { id: 'all' }, currentYear: 2026 }), '?fixtures=1');
});

test('coverageDetail counts finished matches with team stats and with goal/card events', () => {
  const d = coverageDetail([ev(true, S3, [{}]), ev(true, S3, []), ev(true, [], [{}]), ev(false, S3, [{}])]);
  assert.deepEqual(d, { matches: 3, withStats: 2, withEvents: 2 });
  assert.deepEqual(coverageDetail([]), { matches: 0, withStats: 0, withEvents: 0 });
});
test('describeCoverage says what is missing', () => {
  assert.equal(describeCoverage({ matches: 380, withStats: 0, withEvents: 380 }).short, 'no team stats');
  assert.equal(describeCoverage({ matches: 380, withStats: 380, withEvents: 0 }).short, 'no goal/card events');
  assert.equal(describeCoverage({ matches: 380, withStats: 0, withEvents: 0 }).short, 'scores only');
  assert.equal(describeCoverage({ matches: 380, withStats: 300, withEvents: 380 }).short, 'some matches incomplete');
  assert.match(describeCoverage({ matches: 380, withStats: 0, withEvents: 380 }).long, /380 finished matches · team stats on 0 · goal\/card events on 380/);
  assert.equal(describeCoverage({ matches: 0, withStats: 0, withEvents: 0 }), null);
});

test('the selected tournament is carried in the URL (and only when chosen)', () => {
  assert.equal(readScope('?league=arg.1&tournament=6').tournament, '6');
  assert.equal(readScope('?tournament=<script>').tournament, null, 'junk is ignored');
  assert.equal(readScope('').tournament, null);
  const p = new URLSearchParams(writeScope('?fixtures=demo', { league: 'arg.1', season: 2025, range: { id: 'all' }, tournament: '1', currentYear: 2026 }));
  assert.equal(p.get('tournament'), '1'); assert.equal(p.get('league'), 'arg.1'); assert.equal(p.get('fixtures'), 'demo');
  assert.ok(!new URLSearchParams(writeScope('?tournament=1', { league: 'arg.1', range: { id: 'all' }, tournament: null, currentYear: 2026 })).has('tournament'));
});
