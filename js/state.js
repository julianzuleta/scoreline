// Global app state: the normalised dataset plus memoised derived data.
//
// Two layers:
//  - `S.full`  — everything we loaded for the selected season (never filtered)
//  - `S.*`     — the *scoped* view the pages read: matches inside the selected date range, with games,
//                standings and summaries recomputed for just those matches.
// So a date range scopes every page without any view having to know about it.
import { buildDataset } from './model.js';
import { buildGames, standings, leagueSummary, completed } from './stats.js';
import { DEFAULT_LEAGUE, getLeague } from './leagues.js';
import { resolveRange, filterMatches, coverageOf, coverageDetail, seasonLabel, currentSeasonYear } from './scope.js';

export const S = {
  league: getLeague(DEFAULT_LEAGUE), // {slug, name, country, clubs, zones}
  full: { teams: new Map(), matches: [] },
  fullById: new Map(),
  teams: new Map(),
  matches: [],
  byId: new Map(), // every match of the season, regardless of the range (so an open match drawer never "vanishes")
  games: new Map(),
  table: [],
  summary: null,
  season: null, // {year, label, coverage}
  seasons: [], // discovered seasons: [{year,label,coverage}] newest first
  range: { id: 'all' },
  bounds: { id: 'all', fromMs: null, toMs: null, active: false, label: 'Whole season' },
  source: null, // 'live' | 'fixtures'
  updatedAt: null,
  errors: [],
  calendar: [],
};

const memos = new Map();

/** Cache a derived value until the dataset or scope changes. */
export function memo(key, fn) {
  if (!memos.has(key)) memos.set(key, fn());
  return memos.get(key);
}

/** Load a freshly fetched season. The current range is kept and re-applied. */
export function setDataset(payloads, meta = {}) {
  const { teams, matches } = buildDataset(payloads);
  const year = meta.year ?? S.season?.year ?? currentSeasonYear();
  S.league = getLeague(meta.league ?? S.league.slug);
  S.full = { teams, matches };
  S.byId = S.fullById = new Map(matches.map((m) => [m.id, m]));
  const events = payloads.flatMap((p) => p?.events ?? []);
  S.season = { year, label: seasonLabel(year), coverage: coverageOf(events), detail: coverageDetail(events) }; // from every match, not a sample
  S.source = meta.source ?? null;
  S.errors = meta.errors ?? [];
  S.calendar = meta.calendar ?? [];
  S.updatedAt = Date.now();
  applyScope(S.range);
}

/** Re-derive everything the pages read from the full season + a date range. */
export function applyScope(range = S.range) {
  S.range = typeof range === 'string' ? { id: range } : range;
  S.bounds = resolveRange(S.range, S.full.matches);
  S.teams = S.full.teams;
  S.matches = filterMatches(S.full.matches, S.bounds);
  S.games = buildGames(S.matches);
  for (const id of S.teams.keys()) if (!S.games.has(id)) S.games.set(id, []); // clubs with no games in range still get a (zero) row
  S.table = standings(S.games, S.teams, { zones: S.league.zones });
  S.summary = leagueSummary(S.matches);
  memos.clear();
}

/** Record a discovered season (keeps the list sorted newest first, without duplicates). */
export function addSeason(info) {
  const entry = { year: info.year, label: info.label ?? seasonLabel(info.year), coverage: info.coverage ?? null, detail: info.detail ?? null };
  const next = S.seasons.filter((s) => s.year !== entry.year);
  next.push(entry);
  S.seasons = next.sort((a, b) => b.year - a.year);
}

const FALLBACK = (id) => ({ id: String(id), abbr: String(id), name: String(id), short: String(id), color: null, altColor: null, logo: null });
export const team = (id) => S.teams.get(String(id)) ?? FALLBACK(id);
export const match = (id) => S.fullById.get(String(id));
export const finished = () => memo('finished', () => completed(S.matches));
export const upcoming = () => memo('upcoming', () => S.matches.filter((m) => !m.completed).sort((a, b) => a.ts - b.ts));
export const teamsSorted = () => memo('teamsSorted', () => [...S.teams.values()].sort((a, b) => a.name.localeCompare(b.name)));
export const rankOf = (id) => S.table.find((r) => r.teamId === id)?.rank ?? null;

/** "Premier League 2024-25" / "La Liga 2025-26" — for page eyebrows. */
export const seasonTitle = () => (S.season ? `${S.league.name} ${S.season.label}` : S.league.name);
/** Wording for "the period being shown": 'this season' | 'the 2024-25 season' | 'this date range'. */
export const period = () => (S.bounds.active ? 'this date range' : S.season && S.season.year !== currentSeasonYear() ? `the ${S.season.label} season` : 'this season');
export const isCurrentSeason = () => !S.season || S.season.year === currentSeasonYear();
