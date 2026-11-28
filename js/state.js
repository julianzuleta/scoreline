// Global app state: the normalised dataset plus memoised derived data.
import { buildDataset } from './model.js';
import { buildGames, standings, leagueSummary, completed } from './stats.js';

export const S = {
  teams: new Map(),
  matches: [],
  byId: new Map(),
  games: new Map(),
  table: [],
  summary: null,
  source: null, // 'live' | 'fixtures'
  updatedAt: null,
  errors: [],
  calendar: [],
};

const memos = new Map();

/** Cache a derived value until the dataset changes. */
export function memo(key, fn) {
  if (!memos.has(key)) memos.set(key, fn());
  return memos.get(key);
}

export function setDataset(payloads, meta = {}) {
  const { teams, matches } = buildDataset(payloads);
  S.teams = teams;
  S.matches = matches;
  S.byId = new Map(matches.map((m) => [m.id, m]));
  S.games = buildGames(matches);
  S.table = standings(S.games, teams);
  S.summary = leagueSummary(matches);
  S.source = meta.source ?? null;
  S.errors = meta.errors ?? [];
  S.calendar = meta.calendar ?? [];
  S.updatedAt = Date.now();
  memos.clear();
}

const FALLBACK = (id) => ({ id: String(id), abbr: String(id), name: String(id), short: String(id), color: null, altColor: null, logo: null });
export const team = (id) => S.teams.get(String(id)) ?? FALLBACK(id);
export const match = (id) => S.byId.get(String(id));
export const finished = () => memo('finished', () => completed(S.matches));
export const upcoming = () => memo('upcoming', () => S.matches.filter((m) => !m.completed).sort((a, b) => a.ts - b.ts));
export const teamsSorted = () => memo('teamsSorted', () => [...S.teams.values()].sort((a, b) => a.name.localeCompare(b.name)));
export const rankOf = (id) => S.table.find((r) => r.teamId === id)?.rank ?? null;
