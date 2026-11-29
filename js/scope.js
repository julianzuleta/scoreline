// Season + date-range scope. Pure helpers (no DOM, no network) so they can be unit-tested in Node.
//
//  - A *season* is identified by its start year (2026 = 2026-27), matching ESPN's `season.year`.
//  - A *range* narrows the loaded season to a window of kickoff dates (local time).
//    Serialised form (URL / storage):  all | 7d | 30d | 60d | 90d | m:2026-10 | c:2026-10-01_2026-10-31
//    (either bound of a custom range may be empty).

import { isLeague, DEFAULT_LEAGUE } from './leagues.js';
import { t, tn, locale } from './i18n.js';

export const FIRST_SEASON = 1992; // the Premier League's first season is 1992-93; the search never goes back further

export const seasonLabel = (year) => `${year}-${String((year + 1) % 100).padStart(2, '0')}`;

/** ESPN's season window opens on 1 June, so Jan–May still belong to the season that started the previous year. */
export function currentSeasonYear(now = new Date()) {
  return now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

/* ───────────────────────── data coverage ───────────────────────── */

export const COVERAGE = {
  full: { label: 'Full stats', hint: 'Scores, team stats (possession, shots…) and timed goal & card events.' },
  partial: { label: 'Partial stats', hint: 'Scores plus some team stats or goal/card events. Some charts will be sparse or empty.' },
  scores: { label: 'Scores only', hint: 'Results and scores only. Stat- and event-based charts will be empty.' },
  none: { label: 'No finished matches', hint: 'No finished matches were found in the sample.' },
};

/**
 * Classify how much detail ESPN holds for a set of raw scoreboard events.
 * @returns {'full'|'partial'|'scores'|'none'}
 */
export function coverageOf(events) {
  const d = coverageDetail(events);
  if (!d.matches) return 'none';
  const sf = d.withStats / d.matches;
  const ef = d.withEvents / d.matches;
  if (sf >= 0.7 && ef >= 0.6) return 'full';
  if (sf > 0 || ef > 0) return 'partial';
  return 'scores';
}

/** The counts behind a coverage label: finished matches, how many have team stats, how many have timed goal/card events. */
export function coverageDetail(events) {
  const done = (events ?? []).filter((e) => e?.status?.type?.completed);
  const hasStats = (e) => (e.competitions?.[0]?.competitors ?? []).some(
    (c) => (c.statistics ?? []).filter((s) => s?.displayValue !== undefined && s?.displayValue !== null && s?.displayValue !== '').length >= 3);
  const hasEvents = (e) => (e.competitions?.[0]?.details ?? []).length > 0;
  return { matches: done.length, withStats: done.filter(hasStats).length, withEvents: done.filter(hasEvents).length };
}

/** What a season's data is missing, in words: {short:'no team stats', long:'…'} (null when there's nothing to explain). */
export function describeCoverage(detail) {
  if (!detail?.matches) return null;
  const { matches: n, withStats: s, withEvents: e } = detail;
  const short = s === 0 && e === 0 ? t('scores only') : s === 0 ? t('no team stats') : e === 0 ? t('no goal/card events') : s < n || e < n ? t('some matches incomplete') : '';
  return { short, long: t('{n} finished matches · team stats on {s} · goal/card events on {e}', { n, s, e }) };
}

/** Does ESPN's season window (leagues[0].season) contain this `YYYYMMDD` date? Guards against ESPN silently answering with a different season. */
export function windowContains(season, dateKey) {
  const t = Date.parse(`${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}T12:00:00Z`);
  const s = Date.parse(season?.startDate);
  const e = Date.parse(season?.endDate);
  return Number.isFinite(t) && Number.isFinite(s) && Number.isFinite(e) && t >= s && t <= e;
}

/* ───────────────────────── date ranges ───────────────────────── */

const pad = (n) => String(n).padStart(2, '0');
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const endOfDay = (ms) => { const d = new Date(ms); d.setHours(23, 59, 59, 999); return d.getTime(); };
/** Local calendar day as YYYY-MM-DD (what <input type="date"> uses). */
export const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}
const fmtDay = (ms) => (ms == null ? null : new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }));

export const RANGE_PRESETS = [
  { id: 'all', label: 'Whole season' },
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '60d', label: 'Last 60 days', days: 60 },
  { id: '90d', label: 'Last 90 days', days: 90 },
];

export function parseRange(s) {
  s = String(s ?? 'all');
  if (RANGE_PRESETS.some((p) => p.id === s)) return { id: s };
  let m = /^m:(\d{4})-(\d{2})$/.exec(s);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { id: s, month: `${m[1]}-${m[2]}` };
  m = /^c:(\d{4}-\d{2}-\d{2})?_(\d{4}-\d{2}-\d{2})?$/.exec(s);
  if (m && (m[1] || m[2]) && (!m[1] || parseDay(m[1]) != null) && (!m[2] || parseDay(m[2]) != null)) {
    let [from, to] = [m[1] || null, m[2] || null];
    if (from && to && from > to) [from, to] = [to, from];
    return { id: `c:${from ?? ''}_${to ?? ''}`, from, to };
  }
  return { id: 'all' };
}
export const customRange = (from, to) => parseRange(`c:${from || ''}_${to || ''}`);
export const monthRange = (id) => parseRange(`m:${id}`);

/**
 * Turn a range into concrete bounds. "Last N days" is anchored on the most recent *finished* match, so it
 * means "the last N days of data" for past seasons too.
 * @returns {{id:string, fromMs:number|null, toMs:number|null, active:boolean, label:string}}
 */
export function resolveRange(range, matches) {
  const r = typeof range === 'string' ? parseRange(range) : (range ?? { id: 'all' });
  let fromMs = null, toMs = null, label = t('Whole season');
  const preset = RANGE_PRESETS.find((p) => p.id === r.id);
  const finished = (matches ?? []).filter((m) => m.completed).map((m) => m.ts);
  if (preset?.days && finished.length) {
    const anchor = Math.max(...finished);
    const d = new Date(anchor);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (preset.days - 1));
    fromMs = d.getTime();
    toMs = endOfDay(anchor);
    label = t(preset.label);
  } else if (r.month) {
    const [y, mo] = r.month.split('-').map(Number);
    fromMs = new Date(y, mo - 1, 1).getTime();
    toMs = endOfDay(new Date(y, mo, 0).getTime());
    label = new Date(y, mo - 1, 1).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  } else if (r.from || r.to) {
    fromMs = r.from ? startOfDay(parseDay(r.from)) : null;
    toMs = r.to ? endOfDay(parseDay(r.to)) : null;
    label = `${fmtDay(fromMs) ?? t('Start')} – ${fmtDay(toMs) ?? t('End')}`;
  }
  return { id: fromMs == null && toMs == null ? 'all' : r.id, fromMs, toMs, active: fromMs != null || toMs != null, label };
}

export const inRange = (ms, b) => (b.fromMs == null || ms >= b.fromMs) && (b.toMs == null || ms <= b.toMs);
export const filterMatches = (matches, b) => (b?.active ? matches.filter((m) => inRange(m.ts, b)) : matches);

/** Months that contain at least one finished match, oldest first: [{id:'2026-10', label:'Oct', year, count}] */
export function monthsOf(matches) {
  const map = new Map();
  for (const m of matches) {
    if (!m.completed) continue;
    const d = new Date(m.ts);
    const id = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    const e = map.get(id) ?? { id, year: d.getFullYear(), month: d.getMonth(), count: 0 };
    e.count++;
    map.set(id, e);
  }
  return [...map.values()].sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => ({ ...e, label: new Date(e.year, e.month, 1).toLocaleDateString(locale(), { month: 'short' }).replace(/\.$/, '') }));
}

/* ───────────────────────── URL state ───────────────────────── */

/** Read `?league=esp.1&season=2024&range=m:2024-10` (other params are left alone). */
export function readScope(search) {
  const p = new URLSearchParams(search);
  const y = parseInt(p.get('season'), 10);
  const league = p.get('league');
  return {
    league: isLeague(league) ? league : DEFAULT_LEAGUE,
    season: Number.isFinite(y) && y >= FIRST_SEASON && y < 2100 ? y : null,
    tournament: /^[\w-]{1,12}$/.test(p.get('tournament') ?? '') ? p.get('tournament') : null, // a stage id from ESPN, e.g. "6"
    range: parseRange(p.get('range')),
  };
}

/** Write the scope into a query string, preserving unrelated params (e.g. ?fixtures=demo). Defaults (Premier League, current season, whole season) are omitted. */
export function writeScope(search, { league = DEFAULT_LEAGUE, season, range, tournament = null, currentYear }) {
  const p = new URLSearchParams(search);
  if (tournament) p.set('tournament', String(tournament)); else p.delete('tournament');
  if (league && league !== DEFAULT_LEAGUE) p.set('league', league); else p.delete('league');
  if (season != null && season !== currentYear) p.set('season', String(season)); else p.delete('season');
  if (range && range.id !== 'all') p.set('range', range.id); else p.delete('range');
  const s = p.toString();
  return s ? `?${s}` : '';
}
