import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheClear, cacheGet, cacheSet } from '../js/cache.js';

// api.js reads location.search at import time and uses `fetch` — give it a fake ESPN.
globalThis.location = { search: '', hash: '', hostname: '' };

const { currentSeasonYear, seasonLabel } = await import('../js/scope.js');
const api = await import('../js/api.js');

const CUR = currentSeasonYear();
const pad = (n) => String(n).padStart(2, '0');
const seasonOfDate = (k) => { const y = +k.slice(0, 4), m = +k.slice(4, 6); return m >= 6 ? y : y - 1; };

/**
 * A pretend ESPN.
 *  available: season year → { coverage:'full'|'partial'|'scores', calendar:[YYYYMMDD…], noCalendar?:bool, boxingDay?:bool }
 * For a season ESPN doesn't have, it answers with the CURRENT season's metadata and no events — the behaviour
 * we're guarding against (it must not be mistaken for data).
 */
function fakeEspn(available, { failFor = new Set(), league = 'eng.1', leagues = null } = {}) {
  const calls = [];
  const table = leagues ?? { [league]: available }; // league slug → { year → spec }
  const isWeekend = (k) => [0, 6].includes(new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8))).getUTCDay());
  const seasonMeta = (y) => ({ year: y, startDate: `${y}-06-01T04:00Z`, endDate: `${y + 1}-06-01T03:59Z`, displayName: `${seasonLabel(y)} English Premier League` });
  const event = (id, coverage) => ({
    id: String(id), date: '2024-12-26T15:00Z',
    status: { type: { completed: true, state: 'post', name: 'STATUS_FULL_TIME' } },
    competitions: [{
      competitors: [
        { homeAway: 'home', score: '2', team: { id: '1' }, statistics: coverage === 'scores' ? [] : [{ name: 'a', displayValue: '1' }, { name: 'b', displayValue: '2' }, { name: 'c', displayValue: '3' }] },
        { homeAway: 'away', score: '1', team: { id: '2' }, statistics: coverage === 'scores' ? [] : [{ name: 'a', displayValue: '1' }, { name: 'b', displayValue: '2' }, { name: 'c', displayValue: '3' }] },
      ],
      details: coverage === 'full' ? [{ scoringPlay: true }] : [],
    }],
  });
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    const m = /dates=(\d{8})(?:-(\d{8}))?/.exec(u);
    const from = m[1], to = m[2];
    const slug = /\/soccer\/([^/]+)\//.exec(u)?.[1];
    const y = seasonOfDate(from);
    if (failFor.has(y)) throw new Error('network down');
    const spec = (table[slug] ?? {})[y];
    const json = (body) => ({ ok: true, status: 200, statusText: 'OK', json: async () => body });
    if (!spec) return json({ leagues: [{ season: seasonMeta(CUR), calendar: [] }], events: [] });
    const lg = { season: seasonMeta(y), calendar: spec.noCalendar ? undefined : spec.calendar.map((k) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6)}T07:00Z`) };
    if (to) { // a range request
      const evs = spec.calendar.filter((k) => k >= from && k <= to).flatMap((k) => [event(`${k}-a`, spec.coverage), event(`${k}-b`, spec.coverage)]);
      return json({ leagues: [lg], events: evs });
    }
    const hasMatches = spec.weekends ? isWeekend(from) : spec.calendar.includes(from);
    if (!hasMatches && spec.bareEmpty) return json({ events: [] }); // some "no matches today" answers carry no league metadata
    return json({ leagues: [lg], events: hasMatches ? [event(`${from}-a`, spec.coverage), event(`${from}-b`, spec.coverage)] : [] });
  };
  return calls;
}
const boxing = (y) => `${y}1226`;
test.beforeEach(() => cacheClear()); // the probe/scoreboard caches are module-level; keep tests independent

test('probeSeason finds a real season, its coverage and its calendar', async () => {
  const y = CUR - 1;
  fakeEspn({ [y]: { coverage: 'full', calendar: [boxing(y), `${y}1227`] } });
  const r = await api.probeSeason('eng.1', y, { force: true });
  assert.equal(r.ok, true); assert.equal(r.coverage, 'full'); assert.equal(r.label, seasonLabel(y)); assert.equal(r.calendar.length, 2);
});

test('probeSeason refuses ESPN’s fallback answer for a season it does not have', async () => {
  fakeEspn({});
  const r = await api.probeSeason('eng.1', CUR - 15, { force: true });
  assert.equal(r.ok, false); assert.equal(r.reason, 'outside-season');
});

test('probeSeason falls back to other matchdays when Boxing Day has no matches', async () => {
  const y = CUR - 2;
  const calls = fakeEspn({ [y]: { coverage: 'partial', calendar: [`${y}1228`] } });
  const r = await api.probeSeason('eng.1', y, { force: true });
  assert.equal(r.ok, true); assert.equal(r.coverage, 'partial');
  assert.ok(calls.some((c) => c.includes(boxing(y))) && calls.some((c) => c.includes(`${y}1228`)));
});

test('a network error is reported as an error, not as "no data", and is not cached', async () => {
  const y = CUR - 3;
  fakeEspn({ [y]: { coverage: 'full', calendar: [boxing(y)] } }, { failFor: new Set([y]) });
  const bad = await api.probeSeason('eng.1', y, { force: true });
  assert.equal(bad.ok, false); assert.ok(bad.error); assert.equal(bad.reason, undefined);
  fakeEspn({ [y]: { coverage: 'full', calendar: [boxing(y)] } }); // network back
  const good = await api.probeSeason('eng.1', y); // no force: the failure must not have been cached
  assert.equal(good.ok, true);
});

test('discoverSeasons walks back through available seasons and stops after two misses', async () => {
  const avail = {};
  for (const [i, cov] of ['full', 'full', 'partial', 'scores'].entries()) { const y = CUR - 1 - i; avail[y] = { coverage: cov, calendar: [boxing(y)] }; }
  const calls = fakeEspn(avail);
  // fresh module state: bypass the memory cache by forcing probes through distinct years isn't possible, so just check results
  const found = [];
  const res = await api.discoverSeasons('eng.1', { onFound: (r) => found.push(r.year) });
  const years = res.map((r) => r.year);
  assert.deepEqual(years, [CUR - 1, CUR - 2, CUR - 3, CUR - 4]);
  assert.deepEqual(found, years);
  assert.deepEqual(res.map((r) => r.coverage), ['full', 'full', 'partial', 'scores']);
  // it must not have probed all the way back to 1992 (two misses end the search; one batch of 3 beyond the data at most)
  const oldest = Math.min(...calls.map((c) => seasonOfDate(/dates=(\d{8})/.exec(c)[1])));
  assert.ok(oldest >= CUR - 4 - 3, `probed too far back: ${oldest}`);
});

test('discoverSeasons ignores transient errors instead of ending the search', async () => {
  const avail = { [CUR - 1]: { coverage: 'full', calendar: [boxing(CUR - 1)] }, [CUR - 3]: { coverage: 'full', calendar: [boxing(CUR - 3)] } };
  fakeEspn(avail, { failFor: new Set([CUR - 2]) }); // 2 seasons ago errors, later ones are fine
  const res = await api.discoverSeasons('eng.1', { maxMisses: 2 });
  const years = res.map((r) => r.year);
  assert.ok(years.includes(CUR - 1) && years.includes(CUR - 3), JSON.stringify(years));
  assert.ok(!years.includes(CUR - 2));
});

test('loadSeason loads every calendar matchday of a past season', async () => {
  const y = CUR - 1;
  const days = [boxing(y), `${y}1227`, `${y + 1}0101`];
  const calls = fakeEspn({ [y]: { coverage: 'full', calendar: days } });
  const progress = [];
  const r = await api.loadSeason({ season: y, onProgress: (d, t) => progress.push([d, t]) });
  assert.equal(r.year, y); assert.equal(r.source, 'live'); assert.equal(r.errors.length, 0);
  assert.equal(r.payloads.length, 3);
  assert.deepEqual(progress.at(-1), [3, 3]);
  assert.equal(r.payloads.flatMap((p) => p.events).length, 6);
  assert.ok(calls.length >= 3);
});

test('loadSeason throws a clear error for a season ESPN does not have', async () => {
  fakeEspn({});
  await assert.rejects(() => api.loadSeason({ season: CUR - 20 }), /no data for the .* season/i);
});

test('loadSeason falls back to month-by-month ranges when the season has no calendar', async () => {
  const y = CUR - 5;
  const calls = fakeEspn({ [y]: { coverage: 'full', calendar: [boxing(y), `${y + 1}0314`], noCalendar: true } });
  const r = await api.loadSeason({ season: y });
  assert.ok(calls.some((c) => /dates=\d{8}-\d{8}/.test(c)), 'expected range requests');
  assert.ok(r.payloads.length >= 1);
  assert.equal(r.payloads.flatMap((p) => p.events).length, 4);
});

test('a cached "no data" answer is re-checked after a day, but a found past season is kept', async () => {
  const y = CUR - 6;
  fakeEspn({ [y]: { coverage: 'full', calendar: [boxing(y)] } });
  await cacheSet(`probe:eng.1:${y}`, { year: y, label: seasonLabel(y), ok: false, reason: 'outside-season' });
  assert.equal((await api.probeSeason('eng.1', y)).ok, false, 'fresh negative answers are trusted');
  const rec = await cacheGet(`probe:eng.1:${y}`);
  rec.ts = Date.now() - 25 * 3600 * 1000; // pretend it is a day old
  assert.equal((await api.probeSeason('eng.1', y)).ok, true, 'a stale negative answer is re-probed');
  const kept = await cacheGet(`probe:eng.1:${y}`);
  kept.ts = Date.now() - 400 * 24 * 3600 * 1000; // very old, but a positive past-season result never expires
  fakeEspn({}); // ESPN now "has nothing" — must not matter
  assert.equal((await api.probeSeason('eng.1', y)).ok, true);
});

test('a definitive HTTP 4xx for old dates means "no data": discovery stops instead of retrying forever', async () => {
  const y = CUR - 1;
  let calls = 0;
  fakeEspn({ [y]: { coverage: 'full', calendar: [boxing(y)] } });
  const inner = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls++;
    const k = /dates=(\d{8})/.exec(String(url))[1];
    if (seasonOfDate(k) < y) return { ok: false, status: 400, statusText: 'Bad Request', json: async () => ({}) };
    return inner(url);
  };
  const res = await api.discoverSeasons('eng.1');
  assert.deepEqual(res.map((r) => r.year), [y]);
  assert.ok(calls < 20, `expected a handful of requests, made ${calls}`);
});

test('when every request fails (offline), discovery gives up after two batches and caches nothing', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('Failed to fetch'); };
  const res = await api.discoverSeasons('eng.1', { batch: 3 });
  assert.deepEqual(res, []);
  assert.ok(calls <= 2 * 3 * 2, `too many requests while offline: ${calls}`);
  assert.equal((await cacheGet(`probe:eng.1:${CUR - 1}`)), undefined);
});

/* ───────────── leagues ───────────── */

test('a league with a winter break is probed on weekends, not Boxing Day', async () => {
  const y = CUR - 1;
  const calls = fakeEspn(null, { leagues: { 'ger.1': { [y]: { coverage: 'full', weekends: true, calendar: [`${y}1010`] } } } });
  const r = await api.probeSeason('ger.1', y, { force: true });
  assert.equal(r.ok, true); assert.equal(r.coverage, 'full');
  assert.ok(calls.every((c) => c.includes('/soccer/ger.1/')), 'requests must go to the Bundesliga');
  assert.ok(!calls.some((c) => c.includes(`dates=${y}1226`)), 'Boxing Day is only sampled for English leagues');
});

test('the English probe still tries Boxing Day first', async () => {
  const y = CUR - 1;
  const calls = fakeEspn({ [y]: { coverage: 'full', calendar: [boxing(y)] } });
  await api.probeSeason('eng.1', y, { force: true });
  assert.ok(calls[0].includes(`dates=${boxing(y)}`), calls[0]);
});

test('an empty sample date with no league metadata is skipped, not mistaken for "no such season"', async () => {
  const y = CUR - 1;
  fakeEspn(null, { leagues: { 'fra.1': { [y]: { coverage: 'full', weekends: true, bareEmpty: true, calendar: [`${y}1010`] } } } });
  const r = await api.probeSeason('fra.1', y, { force: true });
  assert.equal(r.ok, true, JSON.stringify(r));
});

test('caches are per league: one league’s probe never answers for another', async () => {
  const y = CUR - 1;
  fakeEspn(null, { leagues: { 'eng.1': { [y]: { coverage: 'full', calendar: [boxing(y)] } } } }); // only England has data
  assert.equal((await api.probeSeason('eng.1', y)).ok, true);
  const esp = await api.probeSeason('esp.1', y);
  assert.equal(esp.ok, false);
  assert.ok(await cacheGet(`probe:eng.1:${y}`));
  assert.ok(await cacheGet(`probe:esp.1:${y}`));
});

test('Premier League data cached before leagues existed is still used (and copied to the new key)', async () => {
  const dateKey = '20250105';
  const payload = { leagues: [{ season: { startDate: '2024-06-01T04:00Z', endDate: '2025-06-01T03:59Z' } }], events: [{ id: '1', status: { type: { completed: true } } }] };
  await cacheSet(`sb:${dateKey}`, payload); // the old, un-namespaced key
  let fetched = 0;
  globalThis.fetch = async () => { fetched++; throw new Error('should not be called'); };
  const got = await api.fetchScoreboard('eng.1', dateKey);
  assert.equal(fetched, 0); assert.equal(got.events[0].id, '1');
  assert.ok(await cacheGet(`sb:eng.1:${dateKey}`), 'copied under the league-namespaced key');
  // …but another league must never see it
  globalThis.fetch = async (url) => ({ ok: true, status: 200, statusText: 'OK', json: async () => ({ events: [], url }) });
  const other = await api.fetchScoreboard('esp.1', dateKey);
  assert.equal(other.events.length, 0);
});

test('loadSeason requests the chosen league', async () => {
  const y = CUR - 1;
  const calls = fakeEspn(null, { leagues: { 'ita.1': { [y]: { coverage: 'full', weekends: true, calendar: [`${y}1011`, `${y}1018`] } } } });
  const r = await api.loadSeason({ league: 'ita.1', season: y });
  assert.equal(r.league, 'ita.1'); assert.equal(r.payloads.length, 2);
  assert.ok(calls.length >= 2 && calls.every((c) => c.includes('/soccer/ita.1/')));
});

test('loadSeason fails clearly for a league/season ESPN does not have', async () => {
  fakeEspn(null, { leagues: { 'eng.1': {} } });
  await assert.rejects(() => api.loadSeason({ league: 'esp.1', season: CUR - 1 }), /no data for the .* season/i);
});
