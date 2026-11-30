import test from 'node:test';
import assert from 'node:assert/strict';
import { LEAGUES, leagueList, DEFAULT_LEAGUE, isLeague, getLeague, zoneFor, zoneBands, leagueLogo, seasonLabelFor, currentSeasonFor, isTournamentLeague } from '../js/leagues.js';
import { standings } from '../js/stats.js';
import { readScope, writeScope } from '../js/scope.js';

/* ── registry ── */
test('nine leagues, England is the default, slugs are ESPN-style', () => {
  assert.deepEqual(Object.keys(LEAGUES), ['eng.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1', 'arg.1', 'usa.1', 'mex.1', 'col.1']);
  assert.equal(DEFAULT_LEAGUE, 'eng.1');
  for (const l of leagueList) assert.match(l.slug, /^[a-z]{3}\.1$/);
  assert.equal(getLeague('nope').slug, 'eng.1');
  assert.equal(isLeague('esp.1'), true); assert.equal(isLeague('constructor'), false); assert.equal(isLeague(null), false);
});

test('every league’s table bands fit inside its clubs', () => {
  for (const l of leagueList) {
    const z = l.zones;
    const perZone = l.format === 'tournaments' ? l.clubs / (l.groups ?? 1) : l.clubs; // Argentina's bands apply per zone
    assert.ok(z.top + z.europe + z.playoff + z.rel < perZone, `${l.name}: bands overlap`);
    if (l.format !== 'tournaments') assert.ok(z.rel >= 2 && z.top >= 3, `${l.name}: implausible bands`);
    else assert.ok(z.top >= 1 && z.rel === 0, `${l.name}: a tournament league has no relegation in a single tournament`);
  }
});

/* ── zones ── */
const zonesOf = (slug) => { const l = LEAGUES[slug]; return Array.from({ length: l.clubs }, (_, i) => zoneFor(i + 1, l.clubs, l.zones)); };
const count = (arr, k) => arr.filter((z) => z === k).length;

test('Premier League (20): top 4, 5th–6th, bottom 3, no play-off', () => {
  const z = zonesOf('eng.1');
  assert.deepEqual([count(z, 'top'), count(z, 'europe'), count(z, 'playoff'), count(z, 'rel')], [4, 2, 0, 3]);
  assert.equal(z[0], 'top'); assert.equal(z[3], 'top'); assert.equal(z[4], 'europe'); assert.equal(z[6], null); assert.equal(z[16], null); assert.equal(z[17], 'rel');
});

test('Bundesliga (18): 16th is the relegation play-off, 17th–18th go down', () => {
  const z = zonesOf('ger.1');
  assert.equal(z[14], null);        // 15th: safe
  assert.equal(z[15], 'playoff');   // 16th
  assert.equal(z[16], 'rel'); assert.equal(z[17], 'rel');
  assert.deepEqual([count(z, 'top'), count(z, 'europe'), count(z, 'playoff'), count(z, 'rel')], [4, 2, 1, 2]);
});

test('Ligue 1 (18): top 3, then 4th–6th, play-off, bottom 2', () => {
  const z = zonesOf('fra.1');
  assert.deepEqual([count(z, 'top'), count(z, 'europe'), count(z, 'playoff'), count(z, 'rel')], [3, 3, 1, 2]);
  assert.equal(z[2], 'top'); assert.equal(z[3], 'europe'); assert.equal(z[5], 'europe'); assert.equal(z[6], null);
});

test('La Liga and Serie A have no play-off band', () => {
  for (const s of ['esp.1', 'ita.1']) assert.equal(count(zonesOf(s), 'playoff'), 0, s);
  assert.equal(count(zonesOf('esp.1'), 'europe'), 3);
});

test('tiny tables get no bands', () => {
  assert.equal(zoneFor(1, 8, LEAGUES['eng.1'].zones), null);
  assert.equal(zoneFor(8, 8, LEAGUES['eng.1'].zones), null);
});

test('legend labels describe the bands in table order', () => {
  const labels = (slug) => zoneBands(LEAGUES[slug].zones, LEAGUES[slug].clubs).map((b) => b.label);
  assert.deepEqual(labels('eng.1'), ['Top 4', '5th–6th', 'Bottom 3']);
  assert.deepEqual(labels('ger.1'), ['Top 4', '5th–6th', '16th (play-off)', 'Bottom 2']);
  assert.deepEqual(labels('fra.1'), ['Top 3', '4th–6th', '16th (play-off)', 'Bottom 2']);
  assert.deepEqual(labels('esp.1'), ['Top 4', '5th–7th', 'Bottom 3']);
});

test('standings() assigns the league’s bands to real rows', () => {
  const l = LEAGUES['ger.1'];
  const teams = new Map(Array.from({ length: l.clubs }, (_, i) => [`t${i}`, { id: `t${i}`, name: `Team ${String(i).padStart(2, '0')}` }]));
  // everyone wins one game by a different margin → a strict, known order t0 > t1 > … > t17
  const games = new Map([...teams.keys()].map((id, i) => [id, [{ result: 'W', gf: l.clubs - i, ga: 0 }]]));
  const rows = standings(games, teams, { zones: l.zones });
  assert.deepEqual(rows.map((r) => r.teamId), [...teams.keys()]);
  assert.equal(rows[15].zone, 'playoff'); assert.equal(rows[16].zone, 'rel'); assert.equal(rows[0].zone, 'top');
  // without a config it falls back to the Premier League's bands: 16th of 18 is then simply 'bottom 3', not a play-off
  assert.equal(standings(games, teams)[15].zone, 'rel');
});

/* ── URL state ── */
test('league in the URL: read, write, defaults omitted, junk ignored', () => {
  assert.equal(readScope('?league=esp.1&season=2024').league, 'esp.1');
  assert.equal(readScope('?league=bogus').league, 'eng.1');
  assert.equal(readScope('').league, 'eng.1');
  const out = writeScope('?fixtures=demo', { league: 'ger.1', season: 2024, range: { id: 'all' }, currentYear: 2026 });
  const p = new URLSearchParams(out);
  assert.equal(p.get('league'), 'ger.1'); assert.equal(p.get('season'), '2024'); assert.equal(p.get('fixtures'), 'demo');
  assert.equal(writeScope('?league=ger.1', { league: 'eng.1', season: 2026, range: { id: 'all' }, currentYear: 2026 }), '');
});

/* ── pins are kept per league ── */
test('pins are per league, and the Premier League picks up pins saved before leagues existed', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  store.set('scoreline:pins', JSON.stringify([{ id: '360', slot: 0 }, { id: '359', slot: 1 }])); // saved by the single-league version
  const pins = await import('../js/pins.js?per-league');
  assert.deepEqual(pins.getPins().map((p) => p.id), ['360', '359']);

  pins.usePinScope('esp.1');
  assert.deepEqual(pins.getPins(), []);
  pins.pin('86');
  assert.deepEqual(pins.getPins().map((p) => p.id), ['86']);
  assert.ok(store.has('scoreline:pins:esp.1'));

  pins.usePinScope('eng.1');
  assert.deepEqual(pins.getPins().map((p) => p.id), ['360', '359'], 'England’s pins are untouched');
  pins.usePinScope('esp.1');
  assert.deepEqual(pins.getPins().map((p) => p.id), ['86'], 'and Spain’s were remembered');
});

test('a new league with no pins gets the top clubs seeded once, and a season without your clubs shows others without saving', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const pins = await import('../js/pins.js?seeding');
  pins.usePinScope('fra.1');
  pins.seedPins(['a', 'b', 'c', 'd']);
  assert.deepEqual(pins.getPins().map((p) => p.id), ['a', 'b', 'c']);
  assert.ok(store.has('scoreline:pins:fra.1'), 'first seed is saved');
  pins.seedPins(['x', 'y', 'z']); // none of the pinned clubs exist in this season
  assert.deepEqual(pins.getPins().map((p) => p.id), ['x', 'y', 'z']);
  assert.deepEqual(JSON.parse(store.get('scoreline:pins:fra.1')).map((p) => p.id), ['a', 'b', 'c'], 'the temporary view is not saved over the user’s pins');
});

/* ── landing page ── */
test('every league has a remote logo (ESPN by id, or an explicit URL) and a short monogram for when it does not load', () => {
  const ids = leagueList.map((l) => l.logoId).filter((id) => id !== null);
  assert.ok(ids.every((id) => Number.isInteger(id) && id > 0), 'a logo id is an ESPN league id (or null when it is not known)');
  assert.equal(new Set(ids).size, ids.length, 'two leagues share a logo');
  assert.equal(leagueList.filter((l) => l.logoId === null).map((l) => l.slug).join(), 'col.1', 'only Colombia has no known ESPN logo id');
  assert.equal(leagueLogo(LEAGUES['col.1']), 'https://upload.wikimedia.org/wikipedia/commons/e/e0/BetPlay-Dimayor_logo.svg', 'Colombia uses the Wikimedia BetPlay-Dimayor logo');
  assert.equal(leagueLogo({ logoId: null }), null, 'a league with neither an id nor a URL has no logo (the monogram is shown)');
  assert.equal(leagueLogo({ logoId: 7, logoUrl: 'https://example.org/x.svg' }), 'https://example.org/x.svg', 'an explicit URL wins over an id');
  assert.ok(leagueList.every((l) => leagueLogo(l)), 'every league has a logo to show');
  assert.equal(LEAGUES['eng.1'].logoId, 23, 'confirmed from a saved ESPN payload');
  assert.equal(LEAGUES['arg.1'].logoId, 1, 'confirmed from a saved ESPN payload');
  for (const l of leagueList) {
    assert.match(leagueLogo(l), l.logoUrl ? /^https:\/\/upload\.wikimedia\.org\/.+\.(svg|png)$/ : /^https:\/\/a\.espncdn\.com\/i\/leaguelogos\/soccer\/500\/\d+\.png$/, `${l.slug}: logos are loaded from a remote CDN, never hosted here`);
    assert.match(l.short, /^[A-Z0-9]{2,3}$/, `${l.slug}: monogram`);
  }
  assert.equal(new Set(leagueList.map((l) => l.short)).size, leagueList.length, 'monograms must be distinct');
});

/* ── MLS, Liga MX, Colombia ── */
test('MLS: calendar-year seasons, two conferences of 15, the nine best of each reach the playoffs', () => {
  const l = LEAGUES['usa.1'];
  assert.equal(l.yearModel, 'calendar'); assert.equal(l.format, 'tournaments'); assert.equal(l.groups, 2); assert.equal(l.groupNoun, 'conference');
  assert.equal(l.clubs / l.groups, 15);
  const z = Array.from({ length: 15 }, (_, i) => zoneFor(i + 1, 15, l.zones));
  assert.deepEqual([count(z, 'top'), count(z, null)], [9, 6]);
  assert.equal(seasonLabelFor(l, 2026), '2026');
  assert.equal(currentSeasonFor(l, new Date(Date.UTC(2026, 11, 20))), 2026, 'the MLS Cup is played in December: still the same season');
  assert.equal(currentSeasonFor(l, new Date(Date.UTC(2027, 0, 5))), 2027);
});

test('Liga MX: one table of 18; the top six go straight to the liguilla, 7th–10th play in, no relegation band', () => {
  const l = LEAGUES['mex.1'];
  const z = zonesOf('mex.1');
  assert.deepEqual([count(z, 'top'), count(z, 'europe'), count(z, 'playoff'), count(z, 'rel')], [6, 4, 0, 0]);
  assert.equal(z[5], 'top'); assert.equal(z[6], 'europe'); assert.equal(z[9], 'europe'); assert.equal(z[10], null);
  assert.equal(l.groups, undefined, 'one combined table');
  assert.equal(seasonLabelFor(l, 2026), '2026-27');
  assert.deepEqual(zoneBands(l.zones, 18, l.zoneLabels).map((b) => b.label), ['Top 6 · Liguilla', '7th–10th · Play-in']);
});

test('Colombia: calendar-year seasons, one table of 20, the top eight reach the playoffs, no relegation band', () => {
  const l = LEAGUES['col.1'];
  const z = zonesOf('col.1');
  assert.deepEqual([count(z, 'top'), count(z, 'europe'), count(z, 'playoff'), count(z, 'rel')], [8, 0, 0, 0]);
  assert.equal(l.yearModel, 'calendar'); assert.equal(seasonLabelFor(l, 2026), '2026');
  assert.deepEqual(zoneBands(l.zones, 20, l.zoneLabels).map((b) => b.label), ['Top 8 · Playoff places']);
});

test('the new leagues are tournament leagues, so their season list comes from the standings and knockouts stay out of the tables', () => {
  for (const slug of ['usa.1', 'mex.1', 'col.1']) assert.equal(isTournamentLeague(LEAGUES[slug]), true, slug);
});
