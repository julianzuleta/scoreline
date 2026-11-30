// Translation core. The English text IS the key: t('Matchweek {n}', { n }) returns it unchanged in English and looks
// the Spanish up in the dictionary otherwise, so code stays readable and a missing translation falls back to English
// instead of breaking. Pure module (no DOM needed except applyStatic / setLang).
//
//   t(key, params)          translate; {name} placeholders are filled from params
//   tn(n, one, other, p)    plural helper: t(n === 1 ? one : other, { n, ...p })
//   ordinal(n)              1st / 2nd … or 1.º / 2.º
//   locale()                the Intl locale for the active language (used for numbers and dates)
//
// Dictionaries live in js/i18n/<lang>/*.js (one file per area, merged by index.js) and are loaded on demand.

const STORE_KEY = 'scoreline:lang';

export const LANGS = [
  { code: 'en', name: 'English', short: 'EN', locale: 'en-GB' },
  { code: 'es', name: 'Español', short: 'ES', locale: 'es' },
];
const LOADERS = { es: () => import('./i18n/es/index.js') };

let lang = 'en';
let dict = null; // plain object for the active non-English language
const subs = new Set();
/** Keys asked for while a non-English language was active but absent from its dictionary (QA: should stay empty). */
export const missing = new Set();

export const getLang = () => lang;

const numCache = new Map();
/** v with exactly d decimals in the active language (comma decimals in Spanish). For pure modules; views use fmt.num from ui.js. */
export function fmtNum(v, d = 1) {
  const k = `${locale()}|${d}`;
  if (!numCache.has(k)) numCache.set(k, new Intl.NumberFormat(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }));
  return numCache.get(k).format(v);
}
export const locale = () => LANGS.find((l) => l.code === lang)?.locale ?? 'en-GB';
export const isLang = (c) => LANGS.some((l) => l.code === c);

const fill = (s, params) => (params ? s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined && params[k] !== null ? String(params[k]) : m)) : s);

export function t(key, params) {
  if (lang === 'en' || !dict) return fill(key, params);
  const hit = dict[key];
  if (hit === undefined) { missing.add(key); return fill(key, params); }
  return fill(hit, params);
}
export const tn = (n, one, other, params) => t(n === 1 ? one : other, { n, ...params });

export function ordinal(n) {
  if (lang === 'es') return `${n}.º`;
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/* ── names that come from ESPN in English but follow a pattern we can translate ── */
const STAGE_WORDS = [
  // longer phrases first, so "Conference Semifinals" isn't half-translated by the "Semifinals" rule below
  [/\bConference Semi-?finals?\b/gi, 'Conference Semifinals'], [/\bConference Finals?\b/gi, 'Conference Finals'], [/\bMLS Cup\b/g, 'MLS Cup'],
  [/\bWild Card\b/gi, 'Wild Card'], [/\bRound One\b/gi, 'Round One'], [/\bRegular Season\b/gi, 'Regular Season'], [/\bPlay-?in\b/gi, 'Play-in'],
  [/\bRound of 16\b/g, 'Round of 16'], [/\bQuarter-?finals?\b/gi, 'Quarterfinals'], [/\bSemi-?finals?\b/gi, 'Semifinals'],
  [/\bPlayoffs?\b/g, 'Playoffs'], [/\bGroup Stage\b/g, 'Group Stage'], // ("Final" is the same in Spanish)
];
/** "Clausura - Round of 16" → "Clausura - Octavos de final" (club/tournament names such as "Torneo Apertura" are already Spanish). */
export function stageLabel(name) {
  if (lang === 'en' || !name) return name ?? '';
  let out = String(name);
  for (const [re, key] of STAGE_WORDS) out = out.replace(re, () => t(key));
  return out;
}
/** "Group A" → "Zona A" in Argentina (where zones are called zonas) or "Grupo A" elsewhere; MLS's "Eastern Conference" → "Conferencia Este"; unchanged in English. */
export function groupLabel(name, leagueSlug) {
  if (lang === 'en' || !name) return name ?? '';
  return String(name).replace(/^Group\b/i, leagueSlug === 'arg.1' ? t('Zone') : t('Group'))
    .replace(/^Eastern Conference$/i, () => t('Eastern Conference')).replace(/^Western Conference$/i, () => t('Western Conference'));
}

/**
 * A lineup position code as ESPN sends it ("G", "CD-L", "RB", "CM-R", "SUB"…) in the active language ("ARQ", "DFC-I", "LD", "MC-D", "SUP").
 * Codes are looked up as "position:<code>" in the dictionary, and a trailing -L / -R as "position:-L" / "position:-R".
 * A code we have no entry for is shown exactly as ESPN sent it (it is data, not UI text, so it is not recorded in `missing`).
 */
export function positionLabel(code) {
  if (lang === 'en' || !dict || !code) return code ?? '';
  const [base, ...sides] = String(code).split('-');
  const b = dict[`position:${base}`];
  const tails = sides.map((x) => dict[`position:-${x}`]);
  if (b === undefined || tails.some((x) => x === undefined)) return String(code);
  return [b, ...tails].join('-');
}

/** Which language to start in: ?lang= wins, then the saved choice, then the browser's preference. */
export function detectLang(search = (typeof location !== 'undefined' ? location.search : ''), saved = readSaved(), languages = (typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [])) {
  const q = new URLSearchParams(search).get('lang');
  if (isLang(q)) return q;
  if (isLang(saved)) return saved;
  const pref = (languages ?? []).map((l) => String(l ?? '').toLowerCase().slice(0, 2)).find(isLang);
  return pref ?? 'en';
}
function readSaved() { try { return localStorage.getItem(STORE_KEY); } catch { return null; } }

async function loadDict(code) {
  if (code === 'en') return null;
  const mod = await LOADERS[code]();
  return mod.default;
}

/** Re-translate everything marked in static HTML: data-i18n (text) and data-i18n-<attr> (aria-label, title, placeholder). */
export function applyStatic(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.getAttribute('data-i18n'));
  for (const attr of ['aria-label', 'title', 'placeholder', 'content']) {
    for (const el of root.querySelectorAll(`[data-i18n-${attr}]`)) el.setAttribute(attr, t(el.getAttribute(`data-i18n-${attr}`)));
  }
}

function reflect() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  applyStatic();
}

/** Load the starting language (call once, before the first render). */
export async function initLang(code = detectLang()) {
  try { dict = await loadDict(code); lang = code; } catch (e) { console.warn(`[i18n] couldn't load "${code}", staying in English`, e); dict = null; lang = 'en'; }
  reflect();
  return lang;
}

/** Switch language; remembers the choice, puts it in the URL and tells subscribers (who re-render). */
export async function setLang(code, { persist = true } = {}) {
  if (!isLang(code) || code === lang) return lang;
  try { dict = await loadDict(code); } catch (e) { console.warn(`[i18n] couldn't load "${code}"; keeping ${lang}`, e); return lang; }
  lang = code;
  if (persist) {
    try { localStorage.setItem(STORE_KEY, code); } catch { /* ignore */ }
    if (typeof history !== 'undefined' && typeof location !== 'undefined') {
      const p = new URLSearchParams(location.search);
      p.set('lang', code);
      history.replaceState(null, '', `${location.pathname}?${p}${location.hash}`);
    }
  }
  reflect();
  for (const fn of subs) fn(lang);
  return lang;
}
export const onLang = (fn) => { subs.add(fn); return () => subs.delete(fn); };
