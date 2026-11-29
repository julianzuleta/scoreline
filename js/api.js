// ESPN public API client (unofficial, keyless). Everything is fetched at runtime
// in the browser; nothing is hosted in this repo.
//
// Every call takes the league slug first (see leagues.js: 'eng.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1').
//
// Loading a season (driven by the real response shape):
//  1. Get the season's calendar: `leagues[0].calendar` lists every matchday. For the current season we
//     read it from the scoreboard for "today"; for a past season from a *probe* (below).
//  2. Fetch one scoreboard per played matchday (+ a few upcoming ones). Each event already carries
//     per-team stats, timed goal/card events, attendance…  Finished matchdays are cached forever.
//  3. Per-match `summary` (lineups, referee, extra stats) is fetched lazily when a match drawer opens.
//
// Discovering seasons: a *probe* asks for a matchday of that season and checks that ESPN's answer really
// belongs to it. That one response also tells us how much detail the season has (see coverageOf) and gives
// its calendar. English seasons are sampled on Boxing Day; every league falls back to weekend dates spread
// across the season (the Bundesliga and Serie A have a winter break). Probing walks backwards from last
// season until ESPN stops answering with data.
//
// Dev: `?fixtures=1` reads your saved ESPN JSON from `.fixtures/` (git-ignored, Premier League only);
// `?fixtures=demo` reads synthetic leagues from `.fixtures/demo/<league>/<year>/` (see tools/).

import { cacheGet, cacheSet } from './cache.js';
import { coverageOf, coverageDetail, windowContains } from './scope.js';
import { DEFAULT_LEAGUE, getLeague, isTournamentLeague, seasonLabelFor, currentSeasonFor, firstSeasonOf } from './leagues.js';
import { seasonStages, seasonList, groupsFromStandings } from './stages.js';

const espn = (league) => `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}`;
const espnV2 = (league) => `https://site.api.espn.com/apis/v2/sports/soccer/${league}`; // standings live under v2
const labelOf = (league, year) => seasonLabelFor(getLeague(league), year);
const curOf = (league) => currentSeasonFor(getLeague(league));
const LIVE_TTL = 90 * 1000; // matchdays that are not fully finished
const FUTURE_TTL = 30 * 60 * 1000; // fixtures lists
const PROBE_TTL = 6 * 3600 * 1000; // re-probe the *current* season now and then
const NEG_TTL = 24 * 3600 * 1000; // …and re-check a season that had "no data" (a one-off bad answer must not hide it forever)

const fixtureParam = new URLSearchParams(location.search).get('fixtures');
export const useFixtures = fixtureParam !== null;
export const fixtureDir = fixtureParam === 'demo' ? '.fixtures/demo/' : '.fixtures/';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
export const dateKeyFromIso = (iso) => iso.slice(0, 10).replace(/-/g, '');

async function getJson(url, { signal } = {}) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText} — ${url}`), { status: res.status });
  return res.json();
}

/** Run `worker` over `items` with at most `limit` in flight. */
export async function pool(items, limit, worker) {
  const out = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { ok: true, value: await worker(items[i], i) };
      } catch (error) {
        out[i] = { ok: false, error };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

function allFinished(payload) {
  const ev = payload?.events ?? [];
  return ev.length > 0 && ev.every((e) => e.status?.type?.completed);
}

const isPast = (dateKey) => dateKey < ymd(new Date(Date.now() - 36 * 3600 * 1000));

/* ── cache keys are namespaced by league: "sb:<league>:<date>". Before leagues existed they were "sb:<date>"
      (Premier League only); those entries are picked up and copied on first read so nothing is re-downloaded. ── */
async function cacheRead(kind, league, id) {
  const hit = await cacheGet(`${kind}:${league}:${id}`);
  if (hit || league !== DEFAULT_LEAGUE) return hit;
  const legacy = await cacheGet(`${kind}:${id}`);
  if (legacy) await cacheSet(`${kind}:${league}:${id}`, legacy.value);
  return legacy;
}
const cacheWrite = (kind, league, id, value) => cacheSet(`${kind}:${league}:${id}`, value);

/**
 * Scoreboard for one matchday (`YYYYMMDD`). Finished days are cached permanently;
 * anything else honours a short TTL (or the caller can pass `force`).
 */
export async function fetchScoreboard(league, dateKey, { force = false, signal } = {}) {
  const hit = await cacheRead('sb', league, dateKey);
  if (hit && !force) {
    const fresh = Date.now() - hit.ts < (hit.value?.events?.length ? LIVE_TTL : FUTURE_TTL);
    if (allFinished(hit.value) && isPast(dateKey)) return hit.value;
    if (fresh) return hit.value;
  }
  const payload = await getJson(`${espn(league)}/scoreboard?dates=${dateKey}&limit=100`, { signal });
  await cacheWrite('sb', league, dateKey, payload);
  return payload;
}

/** A date range (`YYYYMMDD`–`YYYYMMDD`). Only used as a fallback when a season has no calendar. */
async function fetchRange(league, from, to, { force = false, signal } = {}) {
  const id = `${from}-${to}`;
  const hit = await cacheRead('sbr', league, id);
  if (hit && !force) {
    if (allFinished(hit.value) && isPast(to)) return hit.value;
    if (Date.now() - hit.ts < LIVE_TTL) return hit.value;
  }
  const payload = await getJson(`${espn(league)}/scoreboard?dates=${from}-${to}&limit=500`, { signal });
  await cacheWrite('sbr', league, id, payload);
  return payload;
}

/** Lazy per-match detail (lineups, referee, extra stats). Cached permanently once final. */
export async function fetchSummary(league, eventId, { signal } = {}) {
  if (useFixtures) {
    return getJson(`${fixtureDir}summary-${eventId}.json`, { signal });
  }
  const hit = await cacheRead('sum', league, eventId);
  if (hit) return hit.value;
  const payload = await getJson(`${espn(league)}/summary?event=${eventId}`, { signal });
  const done = payload?.header?.competitions?.[0]?.status?.type?.completed;
  if (done) await cacheWrite('sum', league, eventId, payload);
  return payload;
}

/**
 * ESPN standings. With no arguments: the league's current tournament, plus `seasons[]` — every season with its stages.
 * `season` / `type` ask for a particular season / stage (type = ESPN's stage id). Past seasons are cached permanently.
 */
export async function fetchStandings(league, { season = null, type = null, force = false, signal } = {}) {
  if (useFixtures) return fetchFixtureStandings(league, season, type);
  const id = `${season ?? 'default'}:${type ?? 'default'}`;
  const hit = await cacheRead('st', league, id);
  const past = season != null && season !== curOf(league);
  if (hit && !force && (past || Date.now() - hit.ts < 30 * 60 * 1000)) return hit.value;
  const qs = new URLSearchParams();
  if (season != null) qs.set('season', String(season));
  if (type != null) qs.set('type', String(type));
  const payload = await getJson(`${espnV2(league)}/standings${qs.toString() ? `?${qs}` : ''}`, { signal });
  await cacheWrite('st', league, id, payload);
  return payload;
}

/**
 * For a league made of tournaments: the season's stages, and the zones of each tournament.
 * A zones payload is only accepted if ESPN says it describes the tournament (and season) we asked for, so a payload
 * for the wrong tournament is never shown. Anything that fails just means "zones unknown" → one combined table.
 */
async function tournamentExtras(league, year, { force = false } = {}) {
  let st = null;
  try { st = await fetchStandings(league, { force }); } catch { /* try the season-specific request below */ }
  let seasonInfo = seasonStages(st, year);
  if (!seasonInfo) {
    try { const st2 = await fetchStandings(league, { season: year, force }); seasonInfo = seasonStages(st2, year); if (seasonInfo) st = st2; } catch { /* no stage info */ }
  }
  const groups = [];
  if (!seasonInfo) return { seasonInfo: null, groups };
  const take = (payload, typeId) => {
    const g = groupsFromStandings(payload);
    if (g.groups.length > 1 && g.typeId === String(typeId) && (g.season == null || Number(g.season) === Number(year))) { groups.push(g); return true; }
    return false;
  };
  await Promise.all(seasonInfo.tournaments.map(async (t) => {
    if (st && take(st, t.id)) return; // the default payload is this very tournament
    try { take(await fetchStandings(league, { season: year, type: t.id, force }), t.id); } catch { /* zones unknown for this tournament */ }
  }));
  return { seasonInfo, groups };
}

/** A season's matchday list: ask for a date in the middle of the season's window until ESPN returns a calendar for it. */
async function sampleCalendar(league, info) {
  const start = Date.parse(info?.startDate), end = Date.parse(info?.endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
  for (const f of [0.5, 0.42, 0.58, 0.3, 0.7, 0.2, 0.8]) {
    const key = ymd(new Date(start + (end - start) * f));
    try {
      const p = await fetchScoreboard(league, key);
      const lg = p?.leagues?.[0];
      if (lg?.calendar?.length && (!lg.season || windowContains(lg.season, key))) return lg.calendar;
    } catch { /* try the next date */ }
  }
  return [];
}

/* ───────────────────────── season discovery ───────────────────────── */

const dkey = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

/** Saturdays and Sundays spread across the season: the first Saturday on/after each anchor date, and the day after it. */
function weekendProbeDates(year) {
  const out = [];
  for (const [m, d] of [[10, 25], [11, 29], [12, 6], [2, 7], [3, 7], [1, 24], [4, 11], [9, 20]]) {
    const base = new Date(Date.UTC(m >= 6 ? year : year + 1, m - 1, d));
    const sat = new Date(base);
    sat.setUTCDate(base.getUTCDate() + ((6 - base.getUTCDay() + 7) % 7));
    const sun = new Date(sat);
    sun.setUTCDate(sat.getUTCDate() + 1);
    out.push(dkey(sat), dkey(sun));
  }
  return out;
}

/** Saturdays/Sundays spread through a calendar-year season (February–November). */
function calendarProbeDates(year) {
  const out = [];
  for (const [m, d] of [[8, 15], [4, 11], [10, 10], [3, 14], [9, 12], [5, 2], [11, 7], [2, 21]]) {
    const base = new Date(Date.UTC(year, m - 1, d));
    const sat = new Date(base);
    sat.setUTCDate(base.getUTCDate() + ((6 - base.getUTCDay() + 7) % 7));
    const sun = new Date(sat);
    sun.setUTCDate(sat.getUTCDate() + 1);
    out.push(dkey(sat), dkey(sun));
  }
  return out;
}

/** Matchdays to sample, in order of preference. English seasons always have Boxing Day matches; other leagues use weekends. */
function probeDates(league, year) {
  if (getLeague(league).yearModel === 'calendar') return calendarProbeDates(year);
  const boxingDay = [[year, 12, 26], [year, 12, 27], [year, 12, 28], [year + 1, 1, 1], [year + 1, 1, 2], [year, 12, 20], [year, 12, 21]]
    .map(([y, m, d]) => `${y}${pad(m)}${pad(d)}`);
  return [...new Set([...(league === 'eng.1' ? boxingDay : []), ...weekendProbeDates(year)])];
}

/**
 * Is there data for this season, and how detailed is it?
 * @returns {Promise<{year:number,label:string,ok:boolean,coverage?:string,detail?:object,calendar?:string[],reason?:string,error?:string}>}
 *  `ok:false` with `reason:'outside-season'` means ESPN answered with a *different* season, i.e. it has nothing for this one.
 */
export async function probeSeason(league, year, { force = false, signal } = {}) {
  if (useFixtures) return probeFixtureSeason(league, year);
  const hit = await cacheRead('probe', league, year);
  if (hit && !force) {
    const v = hit.value;
    if (v.ok && year !== curOf(league)) return v; // a past season's history doesn't change
    if (Date.now() - hit.ts < (v.ok ? PROBE_TTL : NEG_TTL)) return v;
  }

  let result = { year, label: labelOf(league, year), ok: false };
  let transient = null;
  let errors = 0, empties = 0; // trying more dates can't fix a dead network, and a season with no matches on 10 sample days has none worth showing
  for (const dateKey of probeDates(league, year)) {
    if (errors >= 2 || empties >= 10) break;
    let p;
    try { p = await fetchScoreboard(league, dateKey, { signal }); } catch (e) {
      // a definitive 4xx (other than "slow down") means ESPN has nothing for this date → this season is unavailable
      if (e.status >= 400 && e.status < 500 && e.status !== 429) { result = { ...result, reason: 'unavailable' }; transient = null; break; }
      transient = e.message; errors++; continue;
    }
    const lg = p?.leagues?.[0];
    // ESPN answered with a different season's metadata → it has nothing for this one
    if (lg?.season && !windowContains(lg.season, dateKey)) { result = { ...result, reason: 'outside-season' }; transient = null; break; }
    if (p.events?.length) {
      result = {
        year, label: labelOf(league, year), ok: true, coverage: coverageOf(p.events), detail: coverageDetail(p.events),
        calendar: lg?.calendar ?? [], startDate: lg?.season?.startDate, endDate: lg?.season?.endDate,
      };
      transient = null;
      break;
    }
    empties++; // no matches that day (and possibly no metadata either): try the next sample date
  }
  if (transient) result.error = transient; // network trouble: don't cache, and don't treat as "no data"
  else await cacheWrite('probe', league, year, result);
  return result;
}

/**
 * Walk backwards from last season, reporting each season that has data. Stops after two seasons in a row
 * for which ESPN has nothing (network errors are skipped, not counted).
 */
export async function discoverSeasons(league, { onFound = () => {}, signal, maxMisses = 2, batch = 3 } = {}) {
  if (isTournamentLeague(getLeague(league))) {
    // ESPN's standings payload lists every season of the league (with its stages): one request instead of probing
    try {
      const first = firstSeasonOf(getLeague(league));
      const out = seasonList(await fetchStandings(league, { signal })).filter((x) => x.year >= first)
        .map((x) => ({ year: x.year, label: x.label, ok: true, coverage: null, detail: null }));
      for (const r of out) onFound(r);
      if (out.length) return out;
    } catch (e) { console.warn('[seasons]', e.message); }
  }
  if (useFixtures) {
    const out = [];
    for (const y of (await fixtureManifest(league)) ?? []) {
      const r = await probeFixtureSeason(league, y);
      if (r.ok) { out.push(r); onFound(r); }
    }
    return out;
  }
  const found = [];
  let misses = 0;
  let failedBatches = 0; // consecutive batches where every probe hit a network error (offline / blocked) → give up quietly
  const firstSeason = firstSeasonOf(getLeague(league));
  for (let y = curOf(league) - 1; y >= firstSeason && misses < maxMisses && failedBatches < 2; y -= batch) {
    if (signal?.aborted) break;
    const years = Array.from({ length: batch }, (_, i) => y - i).filter((v) => v >= firstSeason);
    const results = await Promise.all(years.map((v) => probeSeason(league, v, { signal }).catch((e) => ({ year: v, ok: false, error: e.message }))));
    failedBatches = results.every((r) => r.error) ? failedBatches + 1 : 0;
    for (const r of results) { // descending year order
      if (r.ok) { misses = 0; found.push(r); onFound(r); } else if (!r.error) misses++;
    }
  }
  return found;
}

/* ───────────────────────── fixtures (dev) ───────────────────────── */

/** `.fixtures/demo/<league>/seasons.json` → [2026, 2025, …]; absent in single-file mode. */
async function fixtureManifest(league) {
  try {
    const m = await getJson(`${fixtureDir}${league}/seasons.json`);
    return Array.isArray(m) && m.length ? m : null;
  } catch { return null; }
}

async function readFixtureSeason(league, year) {
  const man = await fixtureManifest(league);
  if (!man && league !== DEFAULT_LEAGUE) throw new Error(`No fixture data for ${league}`);
  const dir = man ? `${fixtureDir}${league}/${year ?? man[0]}/` : fixtureDir;
  let names = ['scoreboard.json'];
  try {
    const idx = await getJson(`${dir}index.json`);
    if (Array.isArray(idx) && idx.length) names = idx;
  } catch { /* single-file mode */ }
  const payloads = await Promise.all(names.map((n) => getJson(`${dir}${n}`)));
  const lg = payloads.find((p) => p?.leagues?.[0]?.season)?.leagues[0];
  const startYear = lg ? new Date(lg.season.startDate).getUTCFullYear() : (year ?? curOf(league));
  return { payloads, calendar: lg?.calendar ?? [], year: man ? (year ?? man[0]) : startYear };
}

/** Standings from the demo fixtures: <league>/standings.json (the season list + current zones), <league>/<year>/standings-<type>.json. */
async function fetchFixtureStandings(league, season, type) {
  const tries = season == null && type == null
    ? [`${fixtureDir}${league}/standings.json`, `${fixtureDir}${league}-standings.json`]
    : [`${fixtureDir}${league}/${season}/standings-${type ?? 'default'}.json`];
  let err;
  for (const url of tries) { try { return await getJson(url); } catch (e) { err = e; } }
  throw err;
}

async function probeFixtureSeason(league, year) {
  try {
    const { payloads, calendar, year: y } = await readFixtureSeason(league, year);
    const events = payloads.flatMap((p) => p?.events ?? []);
    return { year: y, label: labelOf(league, y), ok: true, coverage: coverageOf(events), detail: coverageDetail(events), calendar };
  } catch { return { year, label: labelOf(league, year), ok: false, reason: 'outside-season' }; }
}

/* ───────────────────────── loading a season ───────────────────────── */

/** Every month of the season as `[from, to]` date keys (Aug → May), for the no-calendar fallback. */
function monthWindows(year, today, L, info) {
  const out = [];
  let months = [[year, 8], [year, 9], [year, 10], [year, 11], [year, 12], [year + 1, 1], [year + 1, 2], [year + 1, 3], [year + 1, 4], [year + 1, 5]];
  if (info?.startDate && info?.endDate) { // the season's own window (calendar-year leagues, odd historical seasons)
    months = [];
    const e = new Date(info.endDate);
    for (let d = new Date(info.startDate), cur = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); cur <= e; cur.setUTCMonth(cur.getUTCMonth() + 1)) months.push([cur.getUTCFullYear(), cur.getUTCMonth() + 1]);
  } else if (L?.yearModel === 'calendar') months = Array.from({ length: 12 }, (_, i) => [year, i + 1]);
  for (const [y, m] of months) {
    const from = `${y}${pad(m)}01`;
    if (from > today) break;
    out.push([from, `${y}${pad(m)}${pad(new Date(y, m, 0).getDate())}`]);
  }
  return out;
}

/**
 * Load one season of one league (default: the current season).
 * @param {{league?:string, season?:number|null, onProgress?:(done:number,total:number)=>void, force?:boolean}} opts
 * @returns {Promise<{payloads:any[], calendar:string[], source:'live'|'fixtures', errors:Error[], year:number, league:string}>}
 */
export async function loadSeason({ league = DEFAULT_LEAGUE, season = null, onProgress = () => {}, force = false } = {}) {
  if (useFixtures) {
    const r = await readFixtureSeason(league, season);
    onProgress(r.payloads.length, r.payloads.length);
    const extra = isTournamentLeague(getLeague(league)) ? await tournamentExtras(league, r.year) : {};
    return { payloads: r.payloads, calendar: r.calendar, source: 'fixtures', errors: [], year: r.year, league, ...extra };
  }

  const cur = curOf(league);
  const year = season ?? cur;
  const today = ymd(new Date());
  const L = getLeague(league);
  const extra = isTournamentLeague(L) ? await tournamentExtras(league, year, { force }) : {};

  let boot = null;
  let calendar = [];
  if (year === cur) {
    boot = await fetchScoreboard(league, today, { force });
    calendar = boot?.leagues?.[0]?.calendar ?? [];
  } else if (isTournamentLeague(L)) {
    calendar = await sampleCalendar(league, extra.seasonInfo);
    if (!calendar.length && !extra.seasonInfo) throw new Error(`ESPN has no data for the ${labelOf(league, year)} season.`);
  } else {
    const probe = await probeSeason(league, year);
    if (!probe.ok) throw new Error(probe.error ? `Couldn’t reach ESPN for the ${labelOf(league, year)} season (${probe.error}).` : `ESPN has no data for the ${labelOf(league, year)} season.`);
    calendar = probe.calendar ?? [];
  }

  const errors = [];
  let payloads;
  if (calendar.length) {
    const keys = calendar.map(dateKeyFromIso);
    const upcoming = keys.filter((k) => k > today).slice(0, 3);
    const dates = [...new Set([...keys.filter((k) => k <= today), ...upcoming])];
    let done = 0;
    onProgress(0, dates.length);
    const results = await pool(dates, 6, async (k) => {
      const p = k === today && boot ? boot : await fetchScoreboard(league, k, { force });
      onProgress(++done, dates.length);
      return p;
    });
    errors.push(...results.filter((r) => !r.ok).map((r) => r.error));
    payloads = results.filter((r) => r.ok).map((r) => r.value);
  } else {
    // No calendar in the payload: ask month by month instead.
    const windows = monthWindows(year, today, L, extra.seasonInfo);
    let done = 0;
    onProgress(0, windows.length);
    const results = await pool(windows, 4, async ([from, to]) => {
      const p = await fetchRange(league, from, to, { force });
      onProgress(++done, windows.length);
      return p;
    });
    errors.push(...results.filter((r) => !r.ok).map((r) => r.error));
    payloads = results.filter((r) => r.ok).map((r) => r.value);
  }
  if (!payloads.length) throw errors[0] ?? new Error('No data returned from ESPN');
  return { payloads, calendar, source: 'live', errors, year, league, ...extra };
}
