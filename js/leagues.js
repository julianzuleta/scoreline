// The leagues Scoreline can show, and how each one's table is banded.
// Pure data + helpers (no DOM, no network).
//
// ESPN identifies a league by a slug in the URL (…/soccer/<slug>/scoreboard). These slugs are from memory of
// ESPN's public API and have NOT been verified against live responses from this project's sandbox — if one
// returns nothing, the app shows an error banner and the entry in LEAGUES below is the only thing that needs changing.
//
// Table bands are *indicative* (typical European and relegation allocations), not official: the real number of
// Champions League places, play-off spots etc. varies by season. Positions are counted from the top
// (`top`, `europe`) and from the bottom (`playoff`, `rel`).

import { t, ordinal } from './i18n.js';

export const DEFAULT_LEAGUE = 'eng.1';

/** ESPN's own league logo (a remote image, nothing is hosted here). `logoId` is ESPN's league id: 23 and 1 are confirmed from saved payloads
 *  (leagues[0].logos); the others are from memory of ESPN's CDN and fall back to the `short` monogram if the image doesn't load.
 *  A league can instead name an explicit remote image with `logoUrl` (it wins over `logoId`); a league with neither (`logoId: null`) just shows the
 *  monogram, which is better than risking another league's logo. */
export const leagueLogo = (league) => league.logoUrl ?? (league.logoId ? `https://a.espncdn.com/i/leaguelogos/soccer/500/${league.logoId}.png` : null); // null = no logo known: the monogram is used

export const LEAGUES = {
  'eng.1': { slug: 'eng.1', name: 'Premier League', short: 'PL', logoId: 23, country: 'England', clubs: 20, zones: { top: 4, europe: 2, playoff: 0, rel: 3 } },
  'esp.1': { slug: 'esp.1', name: 'La Liga', short: 'LL', logoId: 15, country: 'Spain', clubs: 20, zones: { top: 4, europe: 3, playoff: 0, rel: 3 } },
  'ger.1': { slug: 'ger.1', name: 'Bundesliga', short: 'BL', logoId: 10, country: 'Germany', clubs: 18, zones: { top: 4, europe: 2, playoff: 1, rel: 2 } },
  'ita.1': { slug: 'ita.1', name: 'Serie A', short: 'SA', logoId: 12, country: 'Italy', clubs: 20, zones: { top: 4, europe: 2, playoff: 0, rel: 3 } },
  'fra.1': { slug: 'fra.1', name: 'Ligue 1', short: 'L1', logoId: 9, country: 'France', clubs: 18, zones: { top: 3, europe: 3, playoff: 1, rel: 2 } },
  // Argentina plays calendar-year seasons made of tournaments (Apertura, Clausura), each with a group stage in two
  // zones of 15 and then knockouts. `zones` applies *per zone*: the top 8 of each zone reach the knockouts.
  'arg.1': {
    slug: 'arg.1', name: 'Liga Profesional', short: 'LPF', logoId: 1, country: 'Argentina', clubs: 30, format: 'tournaments', yearModel: 'calendar', firstSeason: 2002,
    groups: 2, zones: { top: 8, europe: 0, playoff: 0, rel: 0 }, zoneLabels: { top: 'Knockout places' },
  },
  // MLS: calendar-year seasons, one regular season in two conferences of 15 (each ranked on its own), then the MLS Cup Playoffs. The nine best of each
  // conference qualify (seeds 8 and 9 play a Wild Card game). Modelled like Argentina's zones: the "Regular Season" stage is the table, later stages are knockouts.
  'usa.1': {
    slug: 'usa.1', name: 'MLS', short: 'MLS', logoId: 19, country: 'United States', clubs: 30, format: 'tournaments', yearModel: 'calendar', firstSeason: 1996,
    groups: 2, groupNoun: 'conference', zones: { top: 9, europe: 0, playoff: 0, rel: 0 }, zoneLabels: { top: 'Playoff places' },
  },
  // Liga MX: two short tournaments a season (Apertura from July, Clausura from January), each one table of 18 clubs, then the play-in (7th–10th) and the liguilla
  // (the top six go straight in). ESPN's season is assumed to span both ("2026-27"). No relegation band: relegation was suspended in 2020.
  'mex.1': {
    slug: 'mex.1', name: 'Liga MX', short: 'MX', logoId: 22, country: 'Mexico', clubs: 18, format: 'tournaments', firstSeason: 2000,
    zones: { top: 6, europe: 4, playoff: 0, rel: 0 }, zoneLabels: { top: 'Liguilla', europe: 'Play-in' },
  },
  // Colombia's Primera A: two tournaments in a calendar year (Apertura, then Finalización), each one table of 20 clubs; the top eight reach the playoffs.
  // (Relegation is decided on a three-year average, so there is no relegation band.) ESPN's league logo id isn't known, so the logo is Wikimedia's BetPlay-Dimayor SVG (`logoUrl`); `short` is the fallback monogram.
  'col.1': {
    slug: 'col.1', name: 'Primera A', short: 'COL', logoId: null, logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/e/e0/BetPlay-Dimayor_logo.svg', country: 'Colombia', clubs: 20, format: 'tournaments', yearModel: 'calendar', firstSeason: 2002,
    zones: { top: 8, europe: 0, playoff: 0, rel: 0 }, zoneLabels: { top: 'Playoff places' },
  },
};

export const leagueList = Object.values(LEAGUES);
export const isLeague = (slug) => Object.prototype.hasOwnProperty.call(LEAGUES, slug);
export const getLeague = (slug) => (isLeague(slug) ? LEAGUES[slug] : LEAGUES[DEFAULT_LEAGUE]);

/** Does this league run as separate tournaments (with their own tables and knockouts) rather than one season-long table? */
export const isTournamentLeague = (league) => league?.format === 'tournaments';

/* ── seasons: European leagues run Aug–May and are named by the year they start ("2026-27"); Argentina's run
      January–December and are named by the calendar year ("2026"). ── */
export const firstSeasonOf = (league) => league?.firstSeason ?? 1992;
export function seasonLabelFor(league, year) {
  return league?.yearModel === 'calendar' ? String(year) : `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}
/** The season in progress now (European: rolls over on 1 June, like ESPN's season window; calendar: the current year). */
export function currentSeasonFor(league, now = new Date()) {
  if (league?.yearModel === 'calendar') return now.getUTCFullYear();
  return now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}
/** "2026-27 English Premier League" → "2026-27"; "2014/15 Primera División" → "2014/15"; falls back to `fallback`. */
export function labelFromDisplayName(displayName, fallback = null) {
  const m = /^\s*(\d{4}(?:[-/]\d{2,4})?)/.exec(String(displayName ?? ''));
  return m ? m[1] : fallback;
}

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

/** Legend entries for the bands, in table order: [{key, label}] */
export function zoneBands(zones, n, labels = {}) {
  const { top = 0, europe = 0, playoff = 0, rel = 0 } = zones ?? {};
  const out = [];
  if (top) out.push({ key: 'top', label: labels.top ? t('Top {n} · {label}', { n: top, label: t(labels.top) }) : t('Top {n}', { n: top }) });
  if (europe) { const range = europe === 1 ? ordinal(top + 1) : `${ordinal(top + 1)}–${ordinal(top + europe)}`; out.push({ key: 'europe', label: labels.europe ? `${range} · ${t(labels.europe)}` : range }); }
  if (playoff) out.push({ key: 'playoff', label: t('{place} (play-off)', { place: ordPlayoff(n, rel, playoff) }) });
  if (rel) out.push({ key: 'rel', label: t('Bottom {n}', { n: rel }) });
  return out;
}
const ordPlayoff = (n, rel, playoff) => (playoff === 1 ? ordinal(n - rel) : `${ordinal(n - rel - playoff + 1)}–${ordinal(n - rel)}`);

export const ZONE_COLOR = { top: 'var(--s1)', europe: 'var(--s3)', playoff: 'var(--warning)', rel: 'var(--critical)' };
