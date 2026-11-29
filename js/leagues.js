// The leagues Scoreline can show, and how each one's table is banded.
// Pure data + helpers (no DOM, no network).
//
// ESPN identifies a league by a slug in the URL (…/soccer/<slug>/scoreboard). These slugs are from memory of
// ESPN's public API and have NOT been verified against live responses from this project's sandbox — if one
// returns nothing, the app shows an error banner and the league picker is the only thing that needs changing.
//
// Table bands are *indicative* (typical European and relegation allocations), not official: the real number of
// Champions League places, play-off spots etc. varies by season. Positions are counted from the top
// (`top`, `europe`) and from the bottom (`playoff`, `rel`).

export const DEFAULT_LEAGUE = 'eng.1';

export const LEAGUES = {
  'eng.1': { slug: 'eng.1', name: 'Premier League', country: 'England', clubs: 20, zones: { top: 4, europe: 2, playoff: 0, rel: 3 } },
  'esp.1': { slug: 'esp.1', name: 'La Liga', country: 'Spain', clubs: 20, zones: { top: 4, europe: 3, playoff: 0, rel: 3 } },
  'ger.1': { slug: 'ger.1', name: 'Bundesliga', country: 'Germany', clubs: 18, zones: { top: 4, europe: 2, playoff: 1, rel: 2 } },
  'ita.1': { slug: 'ita.1', name: 'Serie A', country: 'Italy', clubs: 20, zones: { top: 4, europe: 2, playoff: 0, rel: 3 } },
  'fra.1': { slug: 'fra.1', name: 'Ligue 1', country: 'France', clubs: 18, zones: { top: 3, europe: 3, playoff: 1, rel: 2 } },
};

export const leagueList = Object.values(LEAGUES);
export const isLeague = (slug) => Object.prototype.hasOwnProperty.call(LEAGUES, slug);
export const getLeague = (slug) => (isLeague(slug) ? LEAGUES[slug] : LEAGUES[DEFAULT_LEAGUE]);

/** 'top' | 'europe' | 'playoff' | 'rel' | null for a 1-based table position in a league of `n` clubs. */
export function zoneFor(rank, n, zones = LEAGUES[DEFAULT_LEAGUE].zones) {
  if (n < 10) return null; // too few clubs for bands to mean anything
  const { top = 0, europe = 0, playoff = 0, rel = 0 } = zones ?? {};
  if (rank <= top) return 'top';
  if (rank <= top + europe) return 'europe';
  if (rel && rank > n - rel) return 'rel';
  if (playoff && rank > n - rel - playoff) return 'playoff';
  return null;
}

const ord = (v) => { const s = ['th', 'st', 'nd', 'rd'], m = v % 100; return v + (s[(m - 20) % 10] || s[m] || s[0]); };

/** Legend entries for the bands, in table order: [{key, label}] */
export function zoneBands(zones, n) {
  const { top = 0, europe = 0, playoff = 0, rel = 0 } = zones ?? {};
  const out = [];
  if (top) out.push({ key: 'top', label: `Top ${top}` });
  if (europe) out.push({ key: 'europe', label: europe === 1 ? ord(top + 1) : `${ord(top + 1)}–${ord(top + europe)}` });
  if (playoff) out.push({ key: 'playoff', label: `${ordPlayoff(n, rel, playoff)} (play-off)` });
  if (rel) out.push({ key: 'rel', label: `Bottom ${rel}` });
  return out;
}
const ordPlayoff = (n, rel, playoff) => (playoff === 1 ? ord(n - rel) : `${ord(n - rel - playoff + 1)}–${ord(n - rel)}`);

export const ZONE_COLOR = { top: 'var(--s1)', europe: 'var(--s3)', playoff: 'var(--warning)', rel: 'var(--critical)' };
