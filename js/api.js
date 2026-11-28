// ESPN public API client (unofficial, keyless). Everything is fetched at runtime
// in the browser; nothing is hosted in this repo.
//
// Strategy (driven by the real response shape):
//  1. Bootstrap with the scoreboard for "today". Its `leagues[0].calendar` lists
//     every matchday of the season.
//  2. Fetch one scoreboard per *played* matchday (+ a few upcoming ones). Each
//     event already carries per-team stats, timed goal/card events, attendance…
//  3. Per-match `summary` (lineups, referee, extra stats) is fetched lazily when a
//     match drawer opens.
//
// Dev: `?fixtures=1` reads your saved ESPN JSON from `.fixtures/` (git-ignored);
// `?fixtures=demo` reads a synthetic multi-week season from `.fixtures/demo/` (see tools/).

import { cacheGet, cacheSet } from './cache.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1';
const LIVE_TTL = 90 * 1000; // matchdays that are not fully finished
const FUTURE_TTL = 30 * 60 * 1000; // fixtures lists

const fixtureParam = new URLSearchParams(location.search).get('fixtures');
export const useFixtures = fixtureParam !== null;
export const fixtureDir = fixtureParam === 'demo' ? '.fixtures/demo/' : '.fixtures/';

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
export const dateKeyFromIso = (iso) => iso.slice(0, 10).replace(/-/g, '');

async function getJson(url, { signal } = {}) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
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

/**
 * Scoreboard for one matchday (`YYYYMMDD`). Finished days are cached permanently;
 * anything else honours a short TTL (or the caller can pass `force`).
 */
export async function fetchScoreboard(dateKey, { force = false, signal } = {}) {
  const key = `sb:${dateKey}`;
  const hit = await cacheGet(key);
  if (hit && !force) {
    const done = allFinished(hit.value);
    const fresh = Date.now() - hit.ts < (hit.value?.events?.length ? LIVE_TTL : FUTURE_TTL);
    const past = dateKey < ymd(new Date(Date.now() - 36 * 3600 * 1000));
    if (done && past) return hit.value;
    if (fresh) return hit.value;
  }
  const payload = await getJson(`${BASE}/scoreboard?dates=${dateKey}&limit=100`, { signal });
  await cacheSet(key, payload);
  return payload;
}

/** Lazy per-match detail (lineups, referee, extra stats). Cached permanently once final. */
export async function fetchSummary(eventId, { signal } = {}) {
  if (useFixtures) {
    return getJson(`${fixtureDir}summary-${eventId}.json`, { signal });
  }
  const key = `sum:${eventId}`;
  const hit = await cacheGet(key);
  if (hit) return hit.value;
  const payload = await getJson(`${BASE}/summary?event=${eventId}`, { signal });
  const done = payload?.header?.competitions?.[0]?.status?.type?.completed;
  if (done) await cacheSet(key, payload);
  return payload;
}

async function loadFixturePayloads() {
  let names = ['scoreboard.json'];
  try {
    const idx = await getJson(`${fixtureDir}index.json`);
    if (Array.isArray(idx) && idx.length) names = idx;
  } catch { /* single-file mode */ }
  return Promise.all(names.map((n) => getJson(`${fixtureDir}${n}`)));
}

/**
 * Load the whole season so far.
 * @param {{onProgress?:(done:number,total:number)=>void, force?:boolean}} opts
 * @returns {Promise<{payloads:any[], calendar:string[], source:'live'|'fixtures', errors:Error[]}>}
 */
export async function loadSeason({ onProgress = () => {}, force = false } = {}) {
  if (useFixtures) {
    const payloads = await loadFixturePayloads();
    const calendar = payloads.find((p) => p?.leagues?.[0]?.calendar)?.leagues[0].calendar ?? [];
    onProgress(payloads.length, payloads.length);
    return { payloads, calendar, source: 'fixtures', errors: [] };
  }

  const today = ymd(new Date());
  const boot = await fetchScoreboard(today, { force });
  let calendar = boot?.leagues?.[0]?.calendar ?? [];

  let dates;
  if (calendar.length) {
    const keys = calendar.map(dateKeyFromIso);
    const upcoming = keys.filter((k) => k > today).slice(0, 3);
    dates = [...keys.filter((k) => k <= today), ...upcoming];
  } else {
    // Fallback: no calendar in the payload → walk every day since the season opened.
    const start = new Date(boot?.leagues?.[0]?.season?.startDate ?? '2026-08-01');
    dates = [];
    for (let d = start; d <= new Date(); d = new Date(d.getTime() + 864e5)) dates.push(ymd(d));
  }
  dates = [...new Set(dates)];

  let done = 0;
  onProgress(0, dates.length);
  const results = await pool(dates, 6, async (k) => {
    const p = k === today ? boot : await fetchScoreboard(k, { force });
    onProgress(++done, dates.length);
    return p;
  });
  const errors = results.filter((r) => !r.ok).map((r) => r.error);
  const payloads = results.filter((r) => r.ok).map((r) => r.value);
  if (!payloads.length) throw errors[0] ?? new Error('No data returned from ESPN');
  return { payloads, calendar, source: 'live', errors };
}
