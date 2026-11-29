// Global app state: the normalised dataset plus memoised derived data.
//
// Layers:
//  - `S.full`  — everything we loaded for the selected season (never filtered)
//  - `S.*`     — the *scoped* view the pages read, recomputed by applyScope():
//        for most leagues: the matches inside the selected date range;
//        for leagues made of tournaments (Argentina): the *league phase* of the selected tournament inside the range
//        (`S.matches`, which feed every table and stat) plus that tournament's knockouts (`S.playoffs`, shown separately).
// So a tournament or date range scopes every page without any view having to know about it.
import { buildDataset, numberMatchweeks } from './model.js';
import { buildGames, standings, leagueSummary, completed } from './stats.js';
import { DEFAULT_LEAGUE, getLeague, seasonLabelFor, currentSeasonFor, labelFromDisplayName } from './leagues.js';
import { resolveRange, filterMatches, coverageOf, coverageDetail } from './scope.js';
import { classifyMatch, defaultTournament, tournamentLabel } from './stages.js';
import { t } from './i18n.js';

export const S = {
  league: getLeague(DEFAULT_LEAGUE), // {slug, name, country, clubs, zones, …}
  full: { teams: new Map(), matches: [] },
  fullById: new Map(),
  teams: new Map(),
  matches: [],
  playoffs: [], // knockout matches of the selected tournament (tournament leagues only)
  byId: new Map(), // every match of the season, regardless of the range (so an open match drawer never "vanishes")
  games: new Map(),
  table: [],
  groups: [], // zones of the selected tournament: [{id, name, teamIds}] (empty = one table)
  stages: null, // the season's stages (tournament leagues): see stages.js seasonStages()
  tournaments: [], // [{id, name, fullName}] — the stages that have a table
  tournament: null, // id of the selected tournament
  groupsByTournament: new Map(),
  summary: null,
  season: null, // {year, label, coverage, detail}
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

/**
 * Load a freshly fetched season. The current range (and tournament, if still valid) is kept and re-applied.
 * meta: {source, errors, calendar, year, league, seasonInfo (stages.js seasonStages), groups ([{typeId, groups}])}
 */
export function setDataset(payloads, meta = {}) {
  const { teams, matches } = buildDataset(payloads);
  S.league = getLeague(meta.league ?? S.league.slug);
  const year = meta.year ?? S.season?.year ?? currentSeasonFor(S.league);
  S.full = { teams, matches };
  S.byId = S.fullById = new Map(matches.map((m) => [m.id, m]));
  const events = payloads.flatMap((p) => p?.events ?? []);
  const lg = payloads.map((p) => p?.leagues?.[0]).find((l) => l?.season && Number(l.season.year) === Number(year));
  S.season = {
    year, label: labelFromDisplayName(lg?.season?.displayName, seasonLabelFor(S.league, year)),
    coverage: coverageOf(events), detail: coverageDetail(events), // from every match, not a sample
  };
  S.source = meta.source ?? null;
  S.errors = meta.errors ?? [];
  S.calendar = meta.calendar ?? [];
  S.updatedAt = Date.now();

  // leagues made of tournaments: tag every match with its stage and tournament, and number matchweeks per tournament
  S.stages = meta.seasonInfo ?? null;
  S.tournaments = (S.stages?.tournaments ?? []).map((t) => ({ id: t.id, name: tournamentLabel(t.name), fullName: t.name }));
  S.groupsByTournament = new Map((meta.groups ?? []).filter((g) => g.typeId && g.groups?.length).map((g) => [String(g.typeId), g.groups]));
  if (S.tournaments.length) {
    for (const m of matches) {
      const c = classifyMatch(m, S.stages);
      m.stageId = c.stage?.id ?? null; m.stageName = c.stage?.name ?? null; m.tournamentId = c.tournamentId; m.knockout = c.knockout;
    }
    numberMatchweeks(matches, (m) => m.tournamentId, (m) => !m.knockout);
    if (!S.tournaments.some((t) => t.id === S.tournament)) S.tournament = defaultTournament(S.stages);
  } else {
    S.tournament = null;
  }
  applyScope(S.range);
}

/** Pick a tournament (by id) in a season made of several; ignored if it doesn't exist. */
export function setTournament(id) {
  if (S.tournaments.some((t) => t.id === String(id))) S.tournament = String(id);
  applyScope(S.range);
}

/** The table bands to use: per zone when zones are known, otherwise scaled up for one combined table. */
function effectiveZones() {
  const z = S.league.zones;
  return !S.groups.length && S.league.groups > 1 ? { ...z, top: z.top * S.league.groups } : z;
}

/** Every match of the selected tournament (league phase and knockouts), or the whole season for leagues without tournaments. */
export const scopeMatches = () => (S.tournaments.length ? S.full.matches.filter((m) => m.tournamentId === S.tournament) : S.full.matches);
/** Just the league phase of that (the matches that make up the tables). */
export const leaguePhaseMatches = () => (S.tournaments.length ? scopeMatches().filter((m) => !m.knockout) : S.full.matches);

/** Re-derive everything the pages read from the full season + tournament + date range. */
export function applyScope(range = S.range) {
  S.range = typeof range === 'string' ? { id: range } : range;
  const tournaments = S.tournaments.length > 0;
  const inTournament = scopeMatches();
  S.bounds = resolveRange(S.range, inTournament);
  S.teams = S.full.teams;
  const ranged = filterMatches(inTournament, S.bounds);
  S.matches = tournaments ? ranged.filter((m) => !m.knockout) : ranged;
  S.playoffs = tournaments ? ranged.filter((m) => m.knockout) : [];
  S.groups = tournaments ? (S.groupsByTournament.get(S.tournament) ?? []) : [];
  S.games = buildGames(S.matches);
  for (const id of S.teams.keys()) if (!S.games.has(id)) S.games.set(id, []); // clubs with no games in range still get a (zero) row
  S.table = standings(S.games, S.teams, { zones: effectiveZones(), groups: S.groups });
  S.summary = leagueSummary(S.matches);
  memos.clear();
}

/** Options for standings()/positionHistory() that match the current scope (so views don't each re-derive them). */
export const tableOptions = () => ({ zones: effectiveZones(), groups: S.groups });

/** Record a discovered season (keeps the list sorted newest first, without duplicates). */
export function addSeason(info) {
  const entry = { year: info.year, label: info.label ?? seasonLabelFor(S.league, info.year), coverage: info.coverage ?? null, detail: info.detail ?? null };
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
export const groupOf = (id) => S.groups.find((g) => g.teamIds.includes(String(id)))?.name ?? null;
export const tournamentName = () => S.tournaments.find((t) => t.id === S.tournament)?.name ?? null;

/** "Premier League 2024-25" / "La Liga 2025-26" / "Liga Profesional 2026 · Clausura" — for page eyebrows. */
export const seasonTitle = () => {
  const base = S.season ? `${S.league.name} ${S.season.label}` : S.league.name;
  return S.tournaments.length > 1 && tournamentName() ? `${base} · ${tournamentName()}` : base;
};
export const isCurrentSeason = () => !S.season || S.season.year === currentSeasonFor(S.league);
/** Wording for "the period being shown": 'this season' | 'the 2024-25 season' | 'this tournament' | 'this date range'. */
export const period = () => {
  if (S.bounds.active) return t('this date range');
  if (S.tournaments.length > 1) return t('the {name}', { name: tournamentName() });
  return S.season && !isCurrentSeason() ? t('the {label} season', { label: S.season.label }) : t('this season');
};
