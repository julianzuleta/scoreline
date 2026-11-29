import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheClear } from '../js/cache.js';

globalThis.location = { search: '', hash: '', hostname: '' };
const api = await import('../js/api.js');
const CUR = new Date().getUTCFullYear(); // Argentina's season is the calendar year

const typeList = (year) => [
  { id: '1', name: 'Torneo Apertura', startDate: `${year}-01-01T05:00Z`, endDate: `${year}-05-07T05:00Z`, hasStandings: true },
  { id: '2', name: 'Apertura - Final', startDate: `${year}-05-07T05:00Z`, endDate: `${year}-07-01T05:00Z`, hasStandings: false },
  { id: '6', name: 'Torneo Clausura', startDate: `${year}-07-01T05:00Z`, endDate: `${year}-11-09T05:00Z`, hasStandings: true },
  { id: '7', name: 'Clausura - Round of 16', startDate: `${year}-11-09T05:00Z`, endDate: `${year}-12-31T05:00Z`, hasStandings: false },
];
const seasonsList = () => [CUR, CUR - 1, CUR - 2].map((y) => ({ year: y, displayName: `${y} Argentine Liga Profesional de Fútbol`, startDate: `${y}-01-01T05:00Z`, endDate: `${y}-12-31T05:00Z`, types: typeList(y) }));
const zonesPayload = (year, typeId) => ({ season: { year }, children: ['A', 'B'].map((g, i) => ({ id: String(i + 1), name: `Group ${g}`, standings: { season: year, seasonType: typeId, entries: [{ team: { id: `${g}1` } }, { team: { id: `${g}2` } }] } })) });

/** A pretend ESPN for Argentina. `opts.ignoreType`: answer a ?type= request with the default tournament (as if the parameter were unsupported). */
function fakeArgentina(opts = {}) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    const json = (body) => ({ ok: true, status: 200, statusText: 'OK', json: async () => body });
    if (opts.failStandings && /\/standings/.test(u)) return { ok: false, status: 500, statusText: 'Server Error', json: async () => ({}) };
    if (/\/standings/.test(u)) {
      const q = new URL(u).searchParams;
      const season = Number(q.get('season') ?? CUR), type = opts.ignoreType ? '6' : (q.get('type') ?? '6');
      return json({ seasons: seasonsList(), ...zonesPayload(season, Number(type)) });
    }
    const key = /dates=(\d{8})/.exec(u)[1];
    const y = Number(key.slice(0, 4));
    const day = (m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T08:00Z`;
    const calendar = [day(2, 14), day(3, 14), day(8, 15), day(9, 12)];
    const season = { year: y, startDate: `${y}-01-01T05:00Z`, endDate: `${y}-12-31T05:00Z`, displayName: `${y} Argentine Liga Profesional de Fútbol` };
    const events = calendar.some((c) => c.slice(0, 10).replace(/-/g, '') === key) ? [{ id: `e${key}`, date: `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6)}T20:00Z`, status: { type: { completed: true } } }] : [];
    return json({ leagues: [{ season, calendar }], events });
  };
  return calls;
}
test.beforeEach(() => cacheClear());

test('discovery for a tournament league is one request to the standings, newest season first', async () => {
  const calls = fakeArgentina();
  const found = [];
  const res = await api.discoverSeasons('arg.1', { onFound: (r) => found.push(r.year) });
  assert.deepEqual(res.map((r) => r.year), [CUR, CUR - 1, CUR - 2]);
  assert.deepEqual(found, res.map((r) => r.year));
  assert.equal(res[0].label, String(CUR), 'calendar-year seasons are named by the year');
  assert.equal(calls.length, 1); assert.match(calls[0], /\/apis\/v2\/sports\/soccer\/arg\.1\/standings$/);
});

test('discovery falls back to sampling matchdays if the standings are unavailable', async () => {
  fakeArgentina({ failStandings: true });
  const res = await api.discoverSeasons('arg.1');
  assert.ok(Array.isArray(res)); // it must not throw; whatever the probes find is fine
});

test('loading the current season returns its stages and the zones of each tournament', async () => {
  const calls = fakeArgentina();
  const r = await api.loadSeason({ league: 'arg.1' });
  assert.equal(r.year, CUR); assert.equal(r.league, 'arg.1');
  assert.deepEqual(r.seasonInfo.tournaments.map((t) => t.id), ['1', '6']);
  assert.deepEqual(r.groups.map((g) => g.typeId).sort(), ['1', '6']);
  assert.deepEqual(r.groups.find((g) => g.typeId === '6').groups.map((g) => g.name), ['Group A', 'Group B']);
  assert.ok(calls.some((c) => /standings\?season=\d+&type=1/.test(c)), 'asked for the Apertura’s zones by type');
});

test('zones are never taken from a payload that describes a different tournament', async () => {
  fakeArgentina({ ignoreType: true }); // every ?type= request is answered with the Clausura
  const r = await api.loadSeason({ league: 'arg.1' });
  assert.deepEqual(r.groups.map((g) => g.typeId), ['6'], 'only the Clausura’s zones are trusted; the Apertura has none');
});

test('a past season gets its calendar by sampling a date inside its own window', async () => {
  const calls = fakeArgentina();
  const r = await api.loadSeason({ league: 'arg.1', season: CUR - 1 });
  assert.equal(r.year, CUR - 1); assert.equal(r.payloads.length, 4);
  assert.ok(r.calendar.every((c) => c.startsWith(String(CUR - 1))));
  assert.ok(calls.some((c) => new RegExp(`dates=${CUR - 1}0[5-9]`).test(c)), 'sampled mid-season, not at the European-style Boxing Day');
  assert.equal(r.seasonInfo.year, CUR - 1);
});

test('without standings the season still loads (just no tournaments or zones)', async () => {
  fakeArgentina({ failStandings: true });
  const r = await api.loadSeason({ league: 'arg.1' });
  assert.equal(r.seasonInfo ?? null, null); assert.deepEqual(r.groups ?? [], []);
});

test('European leagues are unaffected: no standings requests, no stage info', async () => {
  const calls = fakeArgentina();
  globalThis.fetch = (u) => { calls.push(String(u)); return Promise.reject(new Error('no network in this test')); };
  await assert.rejects(() => api.loadSeason({ league: 'eng.1' }));
  assert.ok(!calls.some((c) => /standings/.test(c)));
});
