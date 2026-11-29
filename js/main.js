// App shell: data loading, routing, theme, command palette, status + errors.
import { loadSeason, discoverSeasons, useFixtures } from './api.js';
import { LEAGUES, DEFAULT_LEAGUE, leagueList } from './leagues.js';
import { S, setDataset, applyScope, addSeason, team, finished, isCurrentSeason, seasonTitle } from './state.js';
import { readScope, writeScope, currentSeasonYear, seasonLabel, parseRange } from './scope.js';
import { mountScopebar, setDiscovering } from './components/scopebar.js';
import { parseHash, openMatch } from './router.js';
import { seedPins, usePinScope } from './pins.js';
import { disposeCharts } from './charts.js';
import { syncDrawer } from './components/drawer.js';
import { h, crest, fmt, skeletonPage, pageHead } from './ui.js';

const ECHARTS_CDN = 'https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js';
const ECHARTS_LOCAL = '.fixtures/echarts.min.js'; // dev fallback (git-ignored)

const ROUTES = {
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
let scopebar = null;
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

/* ───────── nav + status + banners ───────── */
function buildNav() {
  $('#nav').replaceChildren(...Object.entries(ROUTES).filter(([, r]) => r.nav).map(([k, r]) => h('a', { href: `#/${k}`, 'data-route': k }, r.label)));
}
function markNav(name) {
  const active = ROUTES[name]?.parent ?? name;
  document.querySelectorAll('#nav a').forEach((a) => (a.getAttribute('data-route') === active ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}
function setStatus(html) { $('#status').replaceChildren(...(typeof html === 'string' ? [document.createTextNode(html)] : html)); }
function statusReady() {
  const live = S.matches.filter((m) => m.live).length;
  const n = finished().length;
  const total = S.full.matches.filter((m) => m.completed).length;
  setStatus([
    h('span', { class: `dot${live ? ' live' : ''}` }),
    h('b', null, `${n}${S.bounds.active ? ` of ${total}` : ''} matches`),
    ` · ${useFixtures ? 'fixture data' : live ? `${live} live` : isCurrentSeason() ? `updated ${fmt.ago(S.updatedAt)}` : `${S.season.label} season`}`,
  ]);
}
function paintBrand() {
  $('#brand-season').textContent = seasonTitle();
  document.title = `${S.league.name} · Scoreline`;
}
/** Keep ?season= and ?range= in the address bar (shareable) without touching the hash route. */
function syncUrl() {
  const search = writeScope(location.search, { league: S.league.slug, season: S.season?.year ?? wantedSeason, range: S.range, currentYear: currentSeasonYear() });
  if (search !== location.search) history.replaceState(null, '', `${location.pathname}${search}${location.hash}`);
}
function progress(done, total) {
  const bar = $('#progress');
  bar.classList.toggle('on', done < total);
  bar.firstElementChild.style.width = `${total ? (done / total) * 100 : 0}%`;
}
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
  const btn = $('#refresh');
  btn.classList.add('spin');
  const label = `${LEAGUES[wantedLeague].name} ${seasonLabel(wantedSeason ?? currentSeasonYear())}`;
  if (!silent) {
    setStatus(`Loading ${label}…`);
    view.classList.toggle('view-loading', S.matches.length > 0); // keep the previous page visible, just dimmed
  }
  try {
    const res = await loadSeason({
      league: wantedLeague, season: wantedSeason, force,
      onProgress: (d, t) => { if (seq !== loadSeq) return; progress(d, t); if (!silent) setStatus(`Loading ${label} · ${d}/${t}`); },
    });
    if (seq !== loadSeq) return; // superseded by a newer request
    const before = signature();
    const prevYear = S.season?.year;
    setDataset(res.payloads, { source: res.source, errors: res.errors, calendar: res.calendar, year: res.year, league: res.league });
    usePinScope(S.league.slug);
    addSeason(S.season);
    wantedSeason = res.year === currentSeasonYear() ? null : res.year;
    seedPins(S.table.map((r) => r.teamId));
    if (!S.full.matches.length) throw new Error(`ESPN returned no matches for ${S.league.name} ${S.season.label} yet.`);
    if (res.errors.length) banner('warn', `${res.errors.length} matchday${res.errors.length > 1 ? 's' : ''} failed to load`, 'Standings may be incomplete until they load.', { label: 'Retry', run: () => loadData({ force: true }) });
    else banner(null);
    paintBrand();
    syncUrl();
    scopebar?.update();
    statusReady();
    progress(1, 1);
    if (render && (!silent || signature() !== before || prevYear !== S.season.year)) await renderRoute({ force: true });
  } catch (err) {
    if (seq !== loadSeq) return;
    console.error(err);
    progress(1, 1);
    setStatus(S.full.matches.length ? 'Load failed' : 'Offline');
    if (S.season) { wantedLeague = S.league.slug; wantedSeason = S.season.year === currentSeasonYear() ? null : S.season.year; } // stay on what we still have
    scopebar?.update();
    banner('error', `Couldn’t load ${label}`, `${err.message}${useFixtures ? ' Check the .fixtures/ files.' : ' ESPN’s API may be unreachable or blocking this origin.'}`, { label: 'Try again', run: () => loadData({ force: true }) });
    if (!S.full.matches.length) view.replaceChildren(h('div', { class: 'page' }, pageHead({ title: 'No data yet', sub: 'Once the data source responds, every match and team stat will appear here.' })));
  } finally {
    if (seq === loadSeq) { btn.classList.remove('spin'); view.classList.remove('view-loading'); }
  }
}

/** Switch season. A month/custom range rarely makes sense in another season, so those reset to the whole season. */
async function changeSeason(year) {
  if (year === S.season?.year) return;
  wantedSeason = year === currentSeasonYear() ? null : year;
  if (!/^(all|\d+d)$/.test(S.range.id)) S.range = parseRange('all');
  await loadData();
}

/** Switch league: start on its current season, with a whole-season range, back on the overview. */
async function changeLeague(slug) {
  if (slug === S.league.slug || !LEAGUES[slug]) return;
  wantedLeague = slug;
  wantedSeason = null;
  S.range = parseRange('all');
  S.seasons = []; // seasons belong to a league
  discoveryStarted = false;
  history.replaceState(null, '', `${location.pathname}${location.search}#/overview`); // a club/match id from the old league means nothing here
  await loadData();
  startDiscoverySoon();
}

/** Change the date range of the loaded season (instant: no network). */
function changeRange(range) {
  applyScope(range);
  syncUrl();
  scopebar?.update();
  statusReady();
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
async function renderRoute({ force = false } = {}) {
  const r = parseHash();
  const route = ROUTES[r.name] ?? ROUTES.overview;
  const name = ROUTES[r.name] ? r.name : 'overview';
  const { m: matchId, ...viewQuery } = r.query;
  const key = `${r.path}?${new URLSearchParams(viewQuery)}`;
  markNav(name);

  if (!S.full.matches.length) { view.replaceChildren(skeletonPage()); return; }
  if (!S.matches.length) {
    disposeCharts();
    lastViewKey = null;
    view.replaceChildren(h('div', { class: 'page' },
      pageHead({ eyebrow: seasonTitle(), title: 'No matches in this date range', sub: `${S.bounds.label} doesn’t contain any matches in ${S.season.label}. Pick another range, or show the whole season.` }),
      h('button', { class: 'btn primary', type: 'button', onClick: () => changeRange(parseRange('all')) }, 'Show the whole season')));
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
      document.title = `${node.dataset?.title ?? route.label} · Scoreline`;
      if (pathChanged) window.scrollTo({ top: 0 });
    } catch (err) {
      console.error(err);
      view.replaceChildren(h('div', { class: 'page' }, pageHead({ title: 'Something went wrong rendering this page', sub: err.message }), h('a', { class: 'btn', href: '#/overview' }, 'Back to overview')));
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
    const out = Object.entries(ROUTES).filter(([, r]) => r.nav).map(([k, r]) => ({ kind: 'Page', text: r.label.toLowerCase(), label: r.label, icon: null, run: () => { location.hash = `#/${k}`; } }));
    for (const l of leagueList) if (l.slug !== S.league.slug) out.push({ kind: 'League', text: `${l.name} ${l.country} switch league`.toLowerCase(), label: `Switch to ${l.name}`, icon: null, run: () => changeLeague(l.slug) });
    for (const t of S.teams.values()) out.push({ kind: 'Team', text: `${t.name} ${t.short} ${t.abbr}`.toLowerCase(), label: t.name, icon: crest(t, 's20'), run: () => { location.hash = `#/team/${t.id}`; } });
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
    list.replaceChildren(...(items.length ? items.map((it, i) => h('li', { role: 'option', 'aria-selected': String(i === idx), onMouseenter: () => { idx = i; mark(); }, onClick: () => choose(i) }, it.icon, h('span', null, it.label), h('span', { class: 'kind' }, it.kind))) : [h('div', { class: 'none' }, 'No results')]));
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
    if (root.firstChild || !S.matches.length) return;
    all = build();
    input = h('input', { type: 'text', placeholder: 'Search teams, matches, pages…', 'aria-label': 'Search', autocomplete: 'off', spellcheck: 'false', onInput: filter });
    list = h('ul', { role: 'listbox' });
    root.replaceChildren(h('div', { class: 'scrim', style: { zIndex: 79 }, onClick: close }), h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search' }, input, list));
    document.addEventListener('keydown', onKey, true);
    filter(); input.focus();
  };
  $('#open-palette').addEventListener('click', open);
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); root.firstChild ? close() : open(); }
    else if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName ?? '')) { e.preventDefault(); open(); }
  });
}

/* ───────── boot ───────── */
async function init() {
  buildNav();
  setupTheme();
  setupPalette();
  view.replaceChildren(skeletonPage());
  const scope = readScope(location.search);
  wantedLeague = scope.league;
  wantedSeason = scope.season === currentSeasonYear() ? null : scope.season;
  usePinScope(wantedLeague);
  S.range = scope.range;
  $('#refresh').addEventListener('click', () => loadData({ force: true }));
  window.addEventListener('hashchange', () => renderRoute());

  const [hasCharts] = await Promise.all([ensureECharts(), loadData({ render: false })]);
  scopebar = mountScopebar($('#scope-root'), { onLeague: changeLeague, onSeason: changeSeason, onRange: changeRange });
  if (!hasCharts) banner('warn', 'Charts couldn’t load', 'ECharts didn’t load from the CDN, so every chart shows its table view instead.', { label: 'Reload', run: () => location.reload() });
  if (!S.full.matches.length) return;
  await renderRoute({ force: true });
  startDiscoverySoon();

  // Keep scores fresh while matches are in play (current season only).
  setInterval(() => {
    if (document.visibilityState === 'visible' && !useFixtures && isCurrentSeason() && S.full.matches.some((m) => m.live)) loadData({ silent: true });
    else if (S.full.matches.length) statusReady();
  }, 60 * 1000);
}

init();
