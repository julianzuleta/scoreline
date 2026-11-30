// App shell: data loading, routing, theme, command palette, banners + errors.
import { loadSeason, discoverSeasons, useFixtures } from './api.js';
import { LEAGUES, DEFAULT_LEAGUE, leagueList, currentSeasonFor, seasonLabelFor } from './leagues.js';
import { S, setDataset, setTournament, applyScope, addSeason, team, finished, isCurrentSeason, seasonTitle, tournamentName } from './state.js';
import { readScope, writeScope, parseRange } from './scope.js';
import { mountScopebar, setDiscovering } from './components/scopebar.js';
import { parseHash, openMatch } from './router.js';
import { seedPins, usePinScope } from './pins.js';
import { disposeCharts } from './charts.js';
import { syncDrawer } from './components/drawer.js';
import { h, crest, fmt, skeletonPage, pageHead } from './ui.js';
import { t, tn, initLang, setLang, getLang, onLang } from './i18n.js';

const ECHARTS_CDN = 'https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js';
const ECHARTS_LOCAL = '.fixtures/echarts.min.js'; // dev fallback (git-ignored)

const ROUTES = {
  home: { label: 'Leagues', load: () => import('./views/home.js'), nav: false }, // the landing page: choose a league (needs no data)
  overview: { label: 'Overview', load: () => import('./views/overview.js'), nav: true },
  teams: { label: 'Teams', load: () => import('./views/teams.js'), nav: true },
  team: { label: 'Team', load: () => import('./views/team.js'), nav: false, parent: 'teams' },
  matches: { label: 'Matches', load: () => import('./views/matches.js'), nav: true },
  compare: { label: 'Compare', load: () => import('./views/compare.js'), nav: true },
  players: { label: 'Players', load: () => import('./views/players.js'), nav: true },
  grid: { label: 'Results grid', load: () => import('./views/grid.js'), nav: true },
  records: { label: 'Records', load: () => import('./views/records.js'), nav: true },
};

const $ = (s) => document.querySelector(s);
const view = $('#view');
let lastViewKey = null;
let renderToken = 0;
let loadSeq = 0; // newest load wins; older in-flight loads are ignored when they finish
let wantedLeague = DEFAULT_LEAGUE;
let wantedSeason = null; // null = the current season
let wantedTournament = null; // null = the default (latest started) tournament; only set by an explicit choice
const curYear = (slug = wantedLeague) => currentSeasonFor(LEAGUES[slug]); // each league has its own idea of "the current season"
let scopebar = null;
let loadingNow = false; // a loadData() is in flight
/** The scope bar needs a loaded league, so it is mounted by the first successful load (or by init when a league was asked for in the URL). */
function ensureScopebar() {
  scopebar ??= mountScopebar($('#scope-root'), { onSeason: changeSeason, onTournament: changeTournament, onRange: changeRange });
  return scopebar;
}
let discoveryStarted = false;

/* ───────── ECharts loader (CDN first, local dev copy second) ───────── */
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = resolve; s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.append(s);
  });
}
let chartsPromise = null;
const ensureChartsOnce = () => (chartsPromise ??= ensureECharts());
/** Charts need ECharts; if neither the CDN nor the local copy loaded, say so (every chart then shows its table view). */
async function warnIfNoCharts() {
  if (await ensureChartsOnce()) return;
  showBanner(() => banner('warn', t('Charts couldn’t load'), t('ECharts didn’t load from the CDN, so every chart shows its table view instead.'), { label: t('Reload'), run: () => location.reload() }));
}
async function ensureECharts() {
  if (window.echarts) return true;
  try { await loadScript(ECHARTS_CDN); return true; } catch (e) { console.warn(e.message); }
  if (useFixtures || location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    try { await loadScript(ECHARTS_LOCAL); return true; } catch { /* fall through */ }
  }
  // Dev only, opt-in: a no-draw stub that exercises chart builders (see tools/echarts-stub.js).
  if (new URLSearchParams(location.search).has('stubcharts')) {
    try { await loadScript('.fixtures/echarts-stub.js'); return true; } catch { /* fall through */ }
  }
  return false;
}

/* ───────── theme ───────── */
function setupTheme() {
  $('#theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('scoreline:theme', next); } catch { /* ignore */ }
    window.dispatchEvent(new Event('themechange'));
  });
}

/* ───────── nav + banners ───────── */
function buildNav() {
  $('#nav').replaceChildren(...Object.entries(ROUTES).filter(([, r]) => r.nav).map(([k, r]) => h('a', { href: `#/${k}`, 'data-route': k }, t(r.label))));
}
function markNav(name) {
  const active = ROUTES[name]?.parent ?? name;
  document.querySelectorAll('#nav a').forEach((a) => (a.getAttribute('data-route') === active ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}
/** The top bar gets taller when the menu moves to its own row (or wraps), so anchors need its real height. */
function trackTopbarHeight() {
  const bar = document.querySelector('.topbar');
  if (!bar || typeof ResizeObserver === 'undefined') return;
  const set = () => document.documentElement.style.setProperty('--topbar-real', `${bar.offsetHeight}px`);
  new ResizeObserver(set).observe(bar);
  set();
}
function paintBrand() {
  $('#brand-season').textContent = S.league.name; // just the league: the season and tournament live in the scope bar and on each page
  document.title = `${S.league.name} · Scoreline`;
}
/** Keep ?season= and ?range= in the address bar (shareable) without touching the hash route. */
function syncUrl() {
  const search = writeScope(location.search, { league: S.league.slug, season: S.season?.year ?? wantedSeason, range: S.range, tournament: wantedTournament, currentYear: curYear(S.league.slug) });
  if (search !== location.search) history.replaceState(null, '', `${location.pathname}${search}${location.hash}`);
}
function progress(done, total) {
  const bar = $('#progress');
  bar.classList.toggle('on', done < total);
  bar.firstElementChild.style.width = `${total ? (done / total) * 100 : 0}%`;
}
let lastBanner = null; // a function that draws the current banner, so it can be redrawn when the language changes
const showBanner = (draw) => { lastBanner = draw; draw(); };
const clearBanner = () => { lastBanner = null; banner(null); };
function banner(kind, title, detail, action) {
  const root = $('#banner-root');
  if (!kind) { root.replaceChildren(); return; }
  root.replaceChildren(h('div', { class: `banner ${kind}` }, h('div', null,
    h('div', { class: 'grow' }, h('b', null, title), detail && h('small', null, detail)),
    action && h('button', { class: 'btn', type: 'button', onClick: action.run }, action.label))));
}

/* ───────── data ───────── */
async function loadData({ force = false, silent = false, render = true } = {}) {
  const seq = ++loadSeq;
  loadingNow = true;
  const btn = $('#refresh');
  btn.classList.add('spin');
  const label = `${LEAGUES[wantedLeague].name} ${seasonLabelFor(LEAGUES[wantedLeague], wantedSeason ?? curYear())}`;
  if (!silent) view.classList.toggle('view-loading', S.matches.length > 0); // keep the previous page visible, just dimmed
  try {
    const res = await loadSeason({
      league: wantedLeague, season: wantedSeason, force,
      onProgress: (d, tot) => { if (seq !== loadSeq) return; progress(d, tot); },
    });
    if (seq !== loadSeq) return; // superseded by a newer request
    const before = signature();
    const prevYear = S.season?.year;
    if (res.year !== prevYear || res.league !== S.league.slug) S.tournament = null; // a different season/league starts on its own default tournament…
    setDataset(res.payloads, { source: res.source, errors: res.errors, calendar: res.calendar, year: res.year, league: res.league, seasonInfo: res.seasonInfo, groups: res.groups });
    // …unless the user asked for one that exists here. A choice only means something in a season with several tournaments
    // (a single-tournament season may reuse the same stage id for something else), so it is dropped elsewhere.
    if (wantedTournament && S.tournaments.length > 1 && S.tournaments.some((t) => t.id === wantedTournament)) setTournament(wantedTournament);
    else wantedTournament = null;
    usePinScope(S.league.slug);
    addSeason(S.season);
    wantedSeason = res.year === curYear(res.league) ? null : res.year;
    seedPins(S.table.map((r) => r.teamId));
    if (!S.full.matches.length) throw new Error(t('ESPN returned no matches for {league} {season} yet.', { league: S.league.name, season: S.season.label }));
    if (res.errors.length) showBanner(() => banner('warn', tn(res.errors.length, '{n} matchday failed to load', '{n} matchdays failed to load'), t('Standings may be incomplete until they load.'), { label: t('Retry'), run: () => loadData({ force: true }) }));
    else clearBanner();
    paintBrand();
    syncUrl();
    ensureScopebar().update();
    progress(1, 1);
    if (render && (!silent || signature() !== before || prevYear !== S.season.year)) await renderRoute({ force: true });
  } catch (err) {
    if (seq !== loadSeq) return;
    console.error(err);
    progress(1, 1);
    if (S.season) { wantedLeague = S.league.slug; wantedSeason = S.season.year === curYear(S.league.slug) ? null : S.season.year; } // stay on what we still have
    scopebar?.update();
    showBanner(() => banner('error', t('Couldn’t load {label}', { label }), `${err.message} ${useFixtures ? t('Check the .fixtures/ files.') : t('ESPN’s API may be unreachable or blocking this origin.')}`, { label: t('Try again'), run: () => loadData({ force: true }) }));
    if (!S.full.matches.length && parseHash().name !== 'home') view.replaceChildren(h('div', { class: 'page' }, pageHead({ title: t('No data yet'), sub: t('Once the data source responds, every match and team stat will appear here.') })));
  } finally {
    if (seq === loadSeq) { loadingNow = false; btn.classList.remove('spin'); view.classList.remove('view-loading'); }
  }
}

/** Switch season. A month/custom range rarely makes sense in another season, so those reset to the whole season. */
async function changeSeason(year) {
  if (year === S.season?.year) return;
  wantedSeason = year === curYear() ? null : year;
  if (!/^(all|\d+d)$/.test(S.range.id)) S.range = parseRange('all');
  await loadData();
}

/** Switch league: start on its current season, with a whole-season range, back on the overview. */
async function changeLeague(slug) {
  if (!LEAGUES[slug] || (slug === S.league.slug && S.full.matches.length)) return;
  const fromHome = parseHash().name === 'home';
  wantedLeague = slug;
  wantedSeason = null;
  wantedTournament = null;
  S.range = parseRange('all');
  S.seasons = []; // seasons belong to a league
  discoveryStarted = false;
  if (!fromHome) history.replaceState(null, '', `${location.pathname}${location.search}#/overview`); // a club/match id from the old league means nothing here
  await loadData({ render: !fromHome });
  if (fromHome) {
    if (S.league.slug !== slug || !S.full.matches.length) return; // it failed: stay on the landing page (the banner says why)
    await warnIfNoCharts(); // charts must be there before the first page that has any
    location.hash = '#/overview';
    await renderRoute(); // (so the card stays busy until the overview is on screen; the hashchange that follows finds it already drawn)
  }
  startDiscoverySoon();
}

/** A card on the landing page was chosen. The league that is already loaded needs no reload. */
async function pickLeague(slug) {
  if (slug !== S.league.slug || !S.full.matches.length) return changeLeague(slug);
  location.hash = '#/overview';
  await renderRoute();
}

/** Pick a tournament (Apertura / Clausura …) in the loaded season (instant: no network). */
function changeTournament(id) {
  wantedTournament = id;
  setTournament(id);
  paintBrand();
  syncUrl();
  scopebar?.update();
  return renderRoute({ force: true });
}

/** Change the date range of the loaded season (instant: no network). */
function changeRange(range) {
  applyScope(range);
  syncUrl();
  scopebar?.update();
  return renderRoute({ force: true });
}

/** Look for earlier seasons in the background and add them to the season menu as they turn up. */
function startDiscovery() {
  if (discoveryStarted) return;
  discoveryStarted = true;
  const league = S.league.slug;
  const stale = () => S.league.slug !== league; // the user switched league while we were searching
  setDiscovering(true);
  scopebar?.updateSeasons();
  discoverSeasons(league, { onFound: (r) => { if (!stale()) { addSeason(r); scopebar?.updateSeasons(); } } })
    .catch((e) => console.warn('[seasons]', e))
    .finally(() => { if (!stale()) { setDiscovering(false); scopebar?.updateSeasons(); } });
}
const startDiscoverySoon = () => setTimeout(startDiscovery, 1200);
const signature = () => S.matches.map((m) => `${m.id}:${m.state}:${m.home.score}-${m.away.score}`).join('|');

/* ───────── routing ───────── */
/** The landing page: every league as a logo card. Shows without any league data. */
async function renderHome() {
  const token = ++renderToken;
  disposeCharts();
  lastViewKey = null;
  document.body.setAttribute('data-page', 'home'); // CSS hides the section menu, the scope bar and Refresh here: they belong to a league
  $('#brand-season').textContent = t('Football dashboard');
  const mod = await ROUTES.home.load();
  if (token !== renderToken) return;
  view.replaceChildren(mod.default({ current: S.full.matches.length ? S.league.slug : null, pickLeague }));
  document.title = `${t('Leagues')} · Scoreline`;
  window.scrollTo({ top: 0 });
  syncDrawer(null, { force: true });
}

async function renderRoute({ force = false } = {}) {
  const r = parseHash();
  const route = ROUTES[r.name] ?? ROUTES.overview;
  const name = ROUTES[r.name] ? r.name : 'overview';
  const { m: matchId, ...viewQuery } = r.query;
  const key = `${r.path}?${new URLSearchParams(viewQuery)}`;
  markNav(name);

  if (name === 'home') return renderHome();
  document.body.removeAttribute('data-page');
  if (!S.full.matches.length) {
    view.replaceChildren(skeletonPage());
    if (!loadingNow) loadData().then(() => S.full.matches.length && startDiscoverySoon()); // e.g. #/overview typed in before any league was chosen
    return;
  }
  $('#brand-season').textContent = S.league.name; // (the landing page had put the tagline there)
  if (!S.matches.length) {
    disposeCharts();
    lastViewKey = null;
    // with the whole season selected there is no date range to blame: the tournament (or season) simply hasn't started
    if (!S.bounds.active) {
      view.replaceChildren(h('div', { class: 'page' }, pageHead({ eyebrow: seasonTitle(), title: t('No matches yet'), sub: S.tournaments.length > 1
        ? t('The {name} hasn’t started, so there is nothing to show yet. Pick another tournament.', { name: tournamentName() })
        : t('There are no matches in {season} yet.', { season: S.season.label }) })));
      syncDrawer(matchId ?? null, { force: true });
      return;
    }
    view.replaceChildren(h('div', { class: 'page' },
      pageHead({ eyebrow: seasonTitle(), title: t('No matches in this date range'), sub: S.tournaments.length > 1
        ? t('{range} doesn’t contain any league-phase matches in the {name}. Pick another range or tournament, or show the whole tournament.', { range: S.bounds.label, name: tournamentName() })
        : t('{range} doesn’t contain any matches in {season}. Pick another range, or show the whole season.', { range: S.bounds.label, season: S.season.label }) }),
      h('button', { class: 'btn primary', type: 'button', onClick: () => changeRange(parseRange('all')) }, t('Show the whole season'))));
    syncDrawer(matchId ?? null, { force: true });
    return;
  }
  if (force || key !== lastViewKey) {
    const token = ++renderToken;
    const pathChanged = lastViewKey?.split('?')[0] !== r.path;
    lastViewKey = key;
    try {
      const mod = await route.load();
      if (token !== renderToken) return;
      disposeCharts();
      const ctx = { route: { ...r, name, query: viewQuery }, query: viewQuery };
      const node = await mod.default(ctx);
      if (token !== renderToken) return;
      view.replaceChildren(node);
      document.title = `${node.dataset?.title ?? t(route.label)} · Scoreline`;
      if (pathChanged) window.scrollTo({ top: 0 });
    } catch (err) {
      console.error(err);
      view.replaceChildren(h('div', { class: 'page' }, pageHead({ title: t('Something went wrong rendering this page'), sub: err.message }), h('a', { class: 'btn', href: '#/overview' }, t('Back to overview'))));
    }
    syncDrawer(matchId ?? null, { force: true });
  } else {
    syncDrawer(matchId ?? null);
  }
}

/* ───────── command palette ───────── */
function setupPalette() {
  const root = $('#palette-root');
  const hint = $('#kbd-hint');
  if (!/Mac|iPhone|iPad/.test(navigator.platform)) hint.textContent = 'Ctrl K';
  let items = [], idx = 0, input, list;

  const build = () => {
    const out = !S.full.matches.length ? [] : Object.entries(ROUTES).filter(([, r]) => r.nav).map(([k, r]) => ({ kind: 'Page', text: t(r.label).toLowerCase(), label: t(r.label), icon: null, run: () => { location.hash = `#/${k}`; } }));
    for (const l of leagueList) if (l.slug !== S.league.slug || !S.full.matches.length) out.push({ kind: 'League', text: `${l.name} ${l.country} ${t('switch league')}`.toLowerCase(), label: t('Switch to {name}', { name: l.name }), icon: null, run: () => pickLeague(l.slug) });
    for (const tm of S.teams.values()) out.push({ kind: 'Team', text: `${tm.name} ${tm.short} ${tm.abbr}`.toLowerCase(), label: tm.name, icon: crest(tm, 's20'), run: () => { location.hash = `#/team/${tm.id}`; } });
    for (const m of finished().slice().reverse()) {
      const a = team(m.home.id), b = team(m.away.id);
      out.push({ kind: fmt.dateShort(m.ts), text: `${a.name} ${b.name} ${a.short} ${b.short} ${m.home.score}-${m.away.score} ${fmt.dateShort(m.ts)}`.toLowerCase(), label: `${a.short} ${m.home.score}–${m.away.score} ${b.short}`, icon: null, run: () => openMatch(m.id) });
    }
    return out;
  };
  let all = [];
  const filter = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    items = (words.length ? all.filter((i) => words.every((w) => i.text.includes(w))) : all.filter((i) => i.kind === 'Page' || i.kind === 'Team' || i.kind === 'League')).slice(0, 40);
    idx = 0; paint();
  };
  const paint = () => {
    list.replaceChildren(...(items.length ? items.map((it, i) => h('li', { role: 'option', 'aria-selected': String(i === idx), onMouseenter: () => { idx = i; mark(); }, onClick: () => choose(i) }, it.icon, h('span', { class: 'lbl' }, it.label), h('span', { class: 'kind' }, ['Page', 'Team', 'League'].includes(it.kind) ? t(it.kind) : it.kind))) : [h('div', { class: 'none' }, t('No results'))]));
  };
  const mark = () => [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === idx)));
  const choose = (i) => { const it = items[i]; close(); it?.run(); };
  const close = () => { root.replaceChildren(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(idx + 1, items.length - 1); mark(); list.children[idx]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(idx - 1, 0); mark(); list.children[idx]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(idx); }
  };
  const open = () => {
    if (root.firstChild || (!S.matches.length && parseHash().name !== 'home')) return;
    all = build();
    input = h('input', { type: 'text', placeholder: t('Search teams, matches, pages…'), 'aria-label': t('Search'), autocomplete: 'off', spellcheck: 'false', onInput: filter });
    list = h('ul', { role: 'listbox' });
    root.replaceChildren(h('div', { class: 'scrim', style: { zIndex: 79 }, onClick: close }), h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Search') }, input, list));
    document.addEventListener('keydown', onKey, true);
    filter(); input.focus();
  };
  $('#open-palette').addEventListener('click', open);
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); root.firstChild ? close() : open(); }
    else if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName ?? '')) { e.preventDefault(); open(); }
  });
}

/* ───────── language ───────── */
function setupLang() {
  const group = $('#lang-toggle');
  const paintToggle = () => group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === getLang())));
  group.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setLang(b.getAttribute('data-lang'))));
  paintToggle();
  onLang(async () => {
    paintToggle();
    buildNav();
    markNav(ROUTES[parseHash().name] ? parseHash().name : 'overview');
    $('#palette-root').replaceChildren(); // an open command palette is in the old language
    if (S.full.matches.length) {
      applyScope(S.range); // recompute labels that were built in the old language (date range, table bands…)
      paintBrand();
      scopebar?.update();
    }
    lastBanner?.(); // (setLang has already re-translated the static HTML in index.html)
    await renderRoute({ force: true });
  });
}

/* ───────── boot ───────── */
async function init() {
  await initLang();
  buildNav();
  trackTopbarHeight();
  setupLang();
  setupTheme();
  setupPalette();
  const scope = readScope(location.search);
  wantedLeague = scope.league;
  wantedSeason = scope.season === curYear(scope.league) ? null : scope.season;
  wantedTournament = scope.tournament;
  usePinScope(wantedLeague);
  S.range = scope.range;
  $('#refresh').addEventListener('click', () => loadData({ force: true }));
  window.addEventListener('hashchange', () => renderRoute());

  // Keep scores fresh while matches are in play (current season only).
  setInterval(() => {
    if (document.visibilityState === 'visible' && !useFixtures && isCurrentSeason() && S.full.matches.some((m) => m.live)) loadData({ silent: true });
  }, 60 * 1000);

  // …?league=ger.1 with no route is a deep link into that league. With nothing at all, the landing page asks which league, and loads nothing until it is chosen.
  if (!location.hash && new URLSearchParams(location.search).has('league')) history.replaceState(null, '', `${location.pathname}${location.search}#/overview`);
  if (parseHash().name === 'home') {
    ensureChartsOnce(); // start fetching ECharts while the visitor chooses
    await renderRoute({ force: true });
    return;
  }

  view.replaceChildren(skeletonPage());
  await Promise.all([ensureChartsOnce(), loadData({ render: false })]);
  ensureScopebar().update();
  await warnIfNoCharts();
  if (!S.full.matches.length) return;
  await renderRoute({ force: true });
  startDiscoverySoon();
}

init();
