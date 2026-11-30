// DEV TOOL — render app views in Node against the demo seasons (or the real 7-match fixture) using a
// fake DOM + a chart stub (or the real ECharts via SSR). Verifies: views build without throwing, no stray
// "NaN"/"undefined" text, charts build valid option objects, table twins render, sorting works, the match
// drawer builds, and the scope bar (season + date range) behaves.
// It does NOT check layout or visuals.
//
//   node tools/node-smoke.mjs                         # every route, demo season 2026, whole season
//   node tools/node-smoke.mjs /overview /team/363     # specific routes (a bare "/team" picks the leader)
//   node tools/node-smoke.mjs --league=ger.1          # another demo league: eng.1 (default) · esp.1 · ger.1 · ita.1 · fra.1 · arg.1 · usa.1 · mex.1 · col.1
//   node tools/node-smoke.mjs --league=arg.1 --tournament=1   # a tournament (Apertura = 1, Clausura = 6; mex.1 the same; col.1: Apertura = 1, Finalización = 5)
//   node tools/node-smoke.mjs --season=2023           # another demo season (eng.1: 2026 full · 2025 full · 2024 partial · 2023 scores-only)
//   node tools/node-smoke.mjs --range=m:2026-10       # apply a date range (all | 7d | 30d | m:YYYY-MM | c:from_to)
//   node tools/node-smoke.mjs --real-fixture          # the real single-day payload
//   node tools/node-smoke.mjs --verbose               # list every chart that was built
//   node tools/node-smoke.mjs --real-charts [--svg-dir=/tmp/charts]
//                                                     # use the REAL ECharts (.fixtures/echarts.min.js) via SSR,
//                                                     # optionally writing every chart as an SVG file
//   node tools/node-smoke.mjs --lang=es               # render in Spanish: fails on keys missing from the dictionary and on English left on the page
//   node tools/node-smoke.mjs --dump                  # print every distinct string each page shows (to read a translation through)
//   node tools/node-smoke.mjs --quiet                 # only print problems and the final line

import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { installFakeDom } from './fake-dom.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d = null) => (args.find((a) => a.startsWith(`--${n}=`)) ?? '').split('=').slice(1).join('=') || d;
const real = flag('real-fixture');
const verbose = flag('verbose');
const quiet = flag('quiet');
const log = (...a) => { if (!quiet) console.log(...a); };
const dom = installFakeDom({ search: real ? '?fixtures=1' : '?fixtures=demo' });
const imp = (p) => import(pathToFileURL(join(root, p)).href);

if (flag('real-charts')) {
  const svgDir = opt('svg-dir');
  const { installRealEcharts } = await imp('tools/echarts-ssr.mjs');
  log(`charts: REAL ECharts ${installRealEcharts(join(root, '.fixtures/echarts.min.js'), { outDir: svgDir })} (SSR → SVG)${svgDir ? `, writing SVGs to ${svgDir}` : ''}`);
} else {
  await imp('tools/echarts-stub.js');
  log('charts: no-draw stub (builders only)');
}
const { setDataset, setTournament, addSeason, tableOptions, S } = await imp('js/state.js');
const { seedPins } = await imp('js/pins.js');
const { parseHash } = await imp('js/router.js');
const { disposeCharts } = await imp('js/charts.js');
const { parseRange } = await imp('js/scope.js');
const i18n = await imp('js/i18n.js');
const lang = opt('lang', 'en');
await i18n.initLang(lang);
i18n.missing.clear();

/** Words that only occur in our English UI text (kept conservative: nothing that is also a Spanish word, nor part of demo data). */
const EN_WORDS = new Set('the of and with for this that your you are is not from after before per all last click view show shown season table points home away won lost drawn played goals goal scored conceded matches match games game results result upcoming latest average longest biggest highest lowest shots possession corners fouls cards clean sheets form streak record records club clubs team teams round week matchweek overview top bottom conference eastern western wild'.split(' '));
const englishLeaks = (text) => {
  const seen = new Map();
  for (const m of text.matchAll(/[A-Za-z']+/g)) {
    const w = m[0].toLowerCase();
    if (EN_WORDS.has(w) && !seen.has(w)) seen.set(w, text.slice(Math.max(0, m.index - 28), m.index + w.length + 28).replace(/\s+/g, ' '));
  }
  return [...seen].slice(0, 6).map(([w, ctx]) => `"${w}" in …${ctx}…`);
};

/* ── load a season ── */
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const league = real ? 'eng.1' : opt('league', 'eng.1');
let year, dir, names;
if (real) { dir = '.fixtures/'; names = ['scoreboard.json']; }
else {
  const years = read(`.fixtures/demo/${league}/seasons.json`);
  year = Number(opt('season', years[0]));
  dir = `.fixtures/demo/${league}/${year}/`;
  names = read(`${dir}index.json`);
}
/** A made-up ESPN `summary` for one demo match: referee, capacity, a few team stats and two full lineups (positions as ESPN codes them). */
const LINEUP_CODES = ['G', 'RB', 'CD-R', 'CD-L', 'LB', 'DM', 'CM-R', 'CM-L', 'RW', 'CF', 'LW'];
const BENCH_CODES = ['SUB', 'SUB', 'SUB'];
function synthSummary(id) {
  const m = [...S.full.matches, ...(S.playoffs ?? [])].find((x) => String(x.id) === String(id));
  if (!m) return null;
  const H = S.teams.get(m.home.id) ?? m.home, A = S.teams.get(m.away.id) ?? m.away;
  const side = (tm, homeAway) => ({ homeAway, team: { id: tm.id } });
  const roster = (tm, homeAway) => ({
    ...side(tm, homeAway), formation: '4-3-3',
    roster: [...LINEUP_CODES, ...BENCH_CODES].map((code, i) => ({ athlete: { displayName: `${tm.abbr ?? 'T'} Player ${i + 1}` }, jersey: String(i + 1), position: { abbreviation: code }, starter: i < LINEUP_CODES.length, subbedOut: i === 9, subbedIn: i === 12 })),
  });
  const stats = (n) => [{ name: 'totalPasses', displayValue: String(400 + n), label: 'Passes' }, { name: 'saves', displayValue: String(n), label: 'Saves' }, { name: 'interceptions', displayValue: String(8 + n), label: 'Interceptions' }];
  return {
    gameInfo: { officials: [{ displayName: 'Test Referee' }], venue: { capacity: 40000 } },
    boxscore: { teams: [{ ...side(H, 'home'), statistics: stats(3) }, { ...side(A, 'away'), statistics: stats(5) }] },
    rosters: [roster(H, 'home'), roster(A, 'away')],
  };
}
S.range = parseRange(opt('range', 'all'));
if (real) setDataset(names.map((n) => read(dir + n)), { source: 'fixtures', year, league });
else {
  // load through the real loader (api.js), served from the fixture files, so tournaments and zones arrive exactly as in the app
  globalThis.fetch = async (url) => {
    try { const body = read(String(url)); return { ok: true, status: 200, statusText: 'OK', json: async () => body }; }
    catch {
      const sm = /summary-(\d+)\.json$/.exec(String(url)); // the demo seasons have no per-match summaries: serve a synthetic ESPN one so the drawer's lineups are exercised
      const body = sm && synthSummary(sm[1]);
      if (body) return { ok: true, status: 200, statusText: 'OK', json: async () => body };
      return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) };
    }
  };
  const { loadSeason } = await imp('js/api.js');
  const res = await loadSeason({ league, season: year });
  setDataset(res.payloads, { source: 'fixtures', year: res.year, league, seasonInfo: res.seasonInfo, groups: res.groups });
  if (opt('tournament')) setTournament(opt('tournament'));
}
seedPins(S.table.map((r) => r.teamId));
log(`dataset: ${real ? 'REAL single-day payload' : `DEMO ${S.league.name} ${S.season.label}${S.tournaments.length > 1 ? ` · ${S.tournaments.find((t) => t.id === S.tournament)?.name}` : ''}`} · coverage=${S.season.coverage} · range="${S.bounds.label}" · ${S.teams.size} teams · ${S.matches.length} of ${S.full.matches.length} matches in scope (${S.matches.filter((m) => m.completed).length} finished)`);

const tick = () => new Promise((r) => setTimeout(r, 30));
let failures = 0;
// the table's bands must follow the league's config
{
  const z = {}; for (const r of S.table) z[r.zone ?? 'none'] = (z[r.zone ?? 'none'] ?? 0) + 1;
  const want = tableOptions().zones, nz = S.groups.length > 1 ? S.groups.length : 1; // the bands apply per zone
  log(`  table bands (${S.table.length} clubs${S.groups.length ? `, ${S.groups.length} zones: ${S.groups.map((g) => `${g.name} ${g.teamIds.length}`).join(' / ')}` : ''}): ${JSON.stringify(z)}${S.playoffs.length ? ` · ${S.playoffs.length} playoff matches kept apart` : ''}`);
  if (S.table.length >= 10 && ((z.top ?? 0) !== want.top * nz || (z.rel ?? 0) !== want.rel * nz || (z.playoff ?? 0) !== want.playoff * nz || (z.europe ?? 0) !== want.europe * nz)) { failures++; console.log(`  ✗ [zones] expected ${JSON.stringify(want)} ×${nz}, got ${JSON.stringify(z)}`); }
}
const fail = (route, msg) => { failures++; console.log(`  ✗ [${route}] ${msg}`); };
const short = (e, n = 3) => e.stack?.split('\n').slice(0, n).join(' | ') ?? String(e);

if (!S.matches.length) {
  // main.js shows an empty-state page instead of rendering views when the range matches nothing
  log('  (scope contains no matches → the app shows its empty-range page; views are not rendered)');
} else {
  const leader = S.table[0].teamId, second = S.table[1].teamId;
  const idle = [...S.games].find(([, g]) => g.length === 0)?.[0]; // a club with no games in this range
  let wanted = args.filter((a) => !a.startsWith('--'));
  if (!wanted.length) wanted = ['/home', '/overview', '/teams', `/team/${leader}`, ...(idle ? [`/team/${idle}`] : []), '/matches', `/compare/${leader}/${second}`, '/compare', '/players', '/grid', '/records'];
  wanted = wanted.map((r) => (r === '/team' ? `/team/${leader}` : r));

  for (const route of wanted) {
    log(`\n▸ ${route}${idle && route === `/team/${idle}` ? '  (club with no games in range)' : ''}`);
    window.__charts.length = 0; window.__chartIssues.length = 0;
    disposeCharts();
    location.hash = `#${route}`;
    const r = parseHash();
    const picks = [];
    const ctx = { route: { ...r, query: r.query }, query: r.query, current: S.league.slug, pickLeague: async (slug) => { picks.push(slug); } }; // (the last two are for the landing page)
    let node;
    try {
      const mod = await imp(`js/views/${r.name}.js`);
      node = await mod.default(ctx);
      await tick();
    } catch (e) { fail(route, `render threw: ${short(e, 4)}`); continue; }
    if (!node || typeof node.querySelectorAll !== 'function') { fail(route, 'view did not return an element'); continue; }
    dom.body.append(node);
    await tick();

    if (r.name === 'home') { // the landing page: one logo card per league, the loaded one marked, a click picks it
      const cards = node.querySelectorAll('a.league-card');
      const { leagueList, leagueLogo } = await imp('js/leagues.js');
      log(`  ${cards.length} league cards: ${cards.map((c) => c.getAttribute('data-league')).join(' ')}`);
      if (cards.map((c) => c.getAttribute('data-league')).join() !== leagueList.map((l) => l.slug).join()) fail(route, 'one card per league, in the league order');
      for (const c of cards) {
        const l = leagueList.find((x) => x.slug === c.getAttribute('data-league'));
        const img = c.querySelector('img');
        if (leagueLogo(l) === null) { // no logo known at all: a monogram from the start, and no image to fail
          if (img || c.querySelector('.league-mono')?.textContent !== l.short) fail(route, `${l.slug}: a league without a logo id shows its monogram (${l.short}) and no image`);
        } else if (!img || img.getAttribute('src') !== leagueLogo(l) || !(l.logoUrl ? /^https:\/\/upload\.wikimedia\.org\/.+\.(svg|png)$/ : /^https:\/\/a\.espncdn\.com\/i\/leaguelogos\/soccer\/500\/\d+\.png$/).test(img.getAttribute('src'))) fail(route, `${l.slug}: no logo image (ESPN's by id, or the league's own logoUrl)`);
        if (!c.textContent.includes(l.name)) fail(route, `${l.slug}: the card should name the league`);
        if (!/^(\?[^#]*)?#\/overview$/.test(c.getAttribute('href').replace(/^\//, ''))) fail(route, `${l.slug}: href should open its overview, got ${c.getAttribute('href')}`);
        if ((l.slug !== 'eng.1') !== c.getAttribute('href').includes(`league=${l.slug}`)) fail(route, `${l.slug}: ?league= is only needed for non-default leagues (${c.getAttribute('href')})`);
        if ((c.getAttribute('aria-current') === 'true') !== (l.slug === S.league.slug)) fail(route, `${l.slug}: only the loaded league is marked current`);
        img?.dispatch('error'); // a logo that fails to load becomes a monogram
        if (c.querySelector('img') || !c.querySelector('.league-mono')?.textContent) fail(route, `${l.slug}: no monogram after the logo failed`);
      }
      cards[3].click(); await tick();
      if (picks.join() !== cards[3].getAttribute('data-league')) fail(route, `clicking a card should pick that league, got [${picks}]`);
      if (node.querySelector('.busy') || node.querySelector('.loading')) fail(route, 'the card is still marked busy after the pick finished');
    }
    try { node.querySelectorAll('button[data-m=table]').forEach((b) => b.click()); } catch (e) { fail(route, `table twin threw: ${short(e)}`); }
    await tick();
    try { node.querySelectorAll('th').filter((th) => (th.className || '').includes('sortable')).forEach((th) => th.dispatch('click')); } catch (e) { fail(route, `sorting threw: ${short(e)}`); }
    try { node.querySelectorAll('tr').filter((tr) => (tr.className || '').includes('clickable')).slice(0, 2).forEach((tr) => tr.click()); } catch (e) { fail(route, `row click threw: ${short(e)}`); }

    const count = (sel) => node.querySelectorAll(sel).length;
    log(`  title="${node.dataset?.title ?? '(none)'}" · cards=${count('.card')} · chart cards=${count('.chart')} · tables=${count('table')} · table rows=${node.querySelectorAll('tbody tr').length} · charts built=${window.__charts.length}`);
    if (verbose) for (const c of window.__charts) log(`    · ${c.title.split('.')[0]} — ${c.series.map((s) => `${s.type}${s.n != null ? `(${s.n})` : ''}`).join(', ')}`);
    for (const i of window.__chartIssues) fail(route, `chart "${i.title.split('.')[0]}": ${i.issues.join('; ')}`);
    if (flag('dump')) { // every distinct visible string (and aria-label / title / placeholder), digits collapsed — for reading a translation through
      const seen = new Map();
      (function walk(n) {
        for (const c of n.childNodes) {
          if (c.data !== undefined) { const v = c.data.trim(); if (v) seen.set(v.replace(/\d+([.,]\d+)?/g, '#'), v); }
          else { for (const k of ['aria-label', 'title', 'placeholder']) { const v = c.getAttribute?.(k); if (v) seen.set(`[${k}] ${v}`.replace(/\d+([.,]\d+)?/g, '#'), `[${k}] ${v}`); } walk(c); }
        }
      })(node);
      console.log(`--- strings on ${route} (${seen.size})\n${[...seen.values()].join('\n')}`);
    }
    const text = node.textContent;
    if (lang !== 'en') {
      const leaks = englishLeaks(text);
      if (leaks.length) fail(route, `English left on the ${lang} page: ${leaks.join(' | ')}`);
      const chartLeaks = englishLeaks((window.__chartStrings ?? []).filter((s) => /[A-Z ]/.test(s) && !s.startsWith('image://')).join(' · ')); // skip style enums (round, solid…), colours and image urls
      if (chartLeaks.length) fail(route, `English left in chart text: ${chartLeaks.join(' | ')}`);
      if (window.__chartStrings) window.__chartStrings.length = 0;
    }
    const bad = text.match(/\b(NaN|undefined|Infinity)\b|\bnull\b|\[object Object\]/g);
    if (bad) fail(route, `stray text in the rendered page: ${[...new Set(bad)].join(', ')}  …${text.slice(Math.max(0, text.search(/NaN|undefined|Infinity|\bnull\b|\[object Object\]/) - 40), text.search(/NaN|undefined|Infinity|\bnull\b|\[object Object\]/) + 40)}…`);
    if (!count('.card') && !(node.className || '').split(/\s+/).includes('page')) fail(route, 'view rendered nothing');
    node.remove();
  }

  /* ── the match drawer ── */
  const { syncDrawer } = await imp('js/components/drawer.js');
  log('\n▸ match drawer');
  try {
    window.__charts.length = 0; window.__chartIssues.length = 0;
    const done = S.matches.filter((x) => x.completed);
    const m = done.filter((x) => x.events.length).at(-1) ?? done.at(-1);
    syncDrawer(m.id);
    await tick(); await tick(); await tick(); // the lineups load lazily
    const drawer = dom.document.getElementById('drawer-root');
    log(`  drawer children=${drawer.childNodes.length} · cards=${drawer.querySelectorAll('.card').length} · statbars=${drawer.querySelectorAll('.statbar').length} · timeline rows=${drawer.querySelectorAll('.tl-row').length}`);
    for (const i of window.__chartIssues) fail('drawer', `chart "${i.title.split('.')[0]}": ${i.issues.join('; ')}`);
    const bad = drawer.textContent.match(/\b(NaN|undefined|Infinity)\b|\bnull\b|\[object Object\]/g);
    if (bad) fail('drawer', `stray text: ${[...new Set(bad)].join(', ')}`);
    // lineups: both sides, 11 starters + 3 subs each, with position codes in the active language
    const shown = drawer.querySelectorAll('.pos').map((e) => e.textContent);
    const codes = [...LINEUP_CODES, ...BENCH_CODES, ...LINEUP_CODES, ...BENCH_CODES];
    log(`  lineups: ${drawer.querySelectorAll('.lineup').length} · positions shown: ${shown.slice(0, 12).join(' ')}…`);
    if (shown.length !== codes.length) fail('drawer', `expected ${codes.length} lineup positions, got ${shown.length} (did the synthetic summary load?)`);
    else if (shown.some((p, i) => p !== i18n.positionLabel(codes[i]))) fail('drawer', `lineup positions differ from positionLabel(): ${shown.join(' ')}`);
    if (lang !== 'en' && shown.some((p, i) => p === codes[i])) fail('drawer', `position codes left in English on the ${lang} page: ${[...new Set(shown.filter((p, i) => p === codes[i]))].join(' ')}`);
    if (lang !== 'en') {
      const leaks = englishLeaks(drawer.querySelectorAll('.lineup, .statbars').map((e) => e.textContent).join(' · '));
      if (leaks.length) fail('drawer', `English left in the lineups / stats on the ${lang} page: ${leaks.join(' | ')}`);
    }
    syncDrawer(null);
    if (drawer.childNodes.length) fail('drawer', 'did not close');
  } catch (e) { fail('drawer', `threw: ${short(e, 4)}`); }
}

/* ── the scope bar (season select + date-range popover) ── */
if (!real) {
  log('\n▸ scope bar');
  try {
    const { mountScopebar } = await imp('js/components/scopebar.js');
    for (const y of read(`.fixtures/demo/${league}/seasons.json`)) addSeason({ year: y });
    addSeason(S.season); // as main.js does after a load: the loaded season carries its coverage
    const rootEl = dom.document.getElementById('scope-root');
    const calls = [];
    const bar = mountScopebar(rootEl, { onSeason: (y) => calls.push(['season', y]), onRange: (r) => calls.push(['range', r.id]) });
    const fields = rootEl.querySelectorAll('.scope-field');
    log(`  scope fields: ${fields.map((f) => f.querySelector('.scope-label')?.textContent.trim()).join(' · ')}`);
    if (rootEl.querySelector('#league-chip') || rootEl.querySelector('#league-select')) fail('scopebar', 'the scope bar has no league control: the home logo opens the landing page where leagues are chosen');
    if (fields.some((f) => f.querySelector('.scope-label')?.textContent.trim() === i18n.t('League'))) fail('scopebar', 'there should be no "League" field in the scope bar');
    if (!rootEl.querySelector('#season-select')) fail('scopebar', 'the season select should be the first control');
    if (S.tournaments.length > 1 && rootEl.querySelectorAll('#tournament-select option').length !== S.tournaments.length) fail('scopebar', 'a season with several tournaments needs a tournament picker');
    if (S.tournaments.length <= 1 && rootEl.querySelector('#tournament-select')) fail('scopebar', 'no tournament picker is needed for a single tournament');
    const sel = rootEl.querySelector('#season-select');
    log(`  season options: ${sel.querySelectorAll('option').length} · range button: "${rootEl.querySelector('.range-btn').textContent.trim()}" · count: "${rootEl.querySelector('.scope-count').textContent.trim()}"`);
    log(`  season menu: ${sel.querySelectorAll('option').map((o) => o.textContent.trim()).join(' | ')}`);
    if (rootEl.querySelector('.badge.cov') || rootEl.querySelector('.covdot')) fail('scopebar', 'the coverage badge is gone from the scope bar');
    if (S.season.coverage && S.season.coverage !== 'full' && S.season.coverage !== 'none') {  // a season with gaps is still flagged, in the season menu itself
      const here = sel.querySelectorAll('option').find((o) => Number(o.getAttribute('value')) === S.season.year);
      if (!here || !here.textContent.toLowerCase().includes(i18n.t(S.season.coverage === 'partial' ? 'Partial stats' : 'Scores only').toLowerCase())) fail('scopebar', `the ${S.season.coverage} season should be flagged in the season menu, got "${here?.textContent}"`);
    }
    if (sel.querySelectorAll('option').length < 1) fail('scopebar', 'no season options');
    if (S.matches.length) {
      rootEl.querySelector('.range-btn').click();
      const presets = rootEl.querySelectorAll('.preset');
      log(`  popover: ${presets.length} presets · ${rootEl.querySelectorAll('.month').length} months · custom form: ${rootEl.querySelectorAll('form').length}`);
      if (presets.length !== 5) fail('scopebar', `expected 5 presets, got ${presets.length}`);
      const p30 = presets.find((b) => b.textContent.includes(i18n.t('Last 30 days')));
      if (!p30) fail('scopebar', `no "${i18n.t('Last 30 days')}" preset; got ${presets.map((b) => b.textContent.trim()).join(' | ')}`); else p30.click();
      if (!calls.some((c) => c[0] === 'range' && c[1] === '30d')) fail('scopebar', 'preset click did not call onRange(30d)');
      if (rootEl.querySelector('.popover')) fail('scopebar', 'popover did not close after choosing a preset');
      bar.update();
      rootEl.querySelector('.range-btn').click();
      const m = rootEl.querySelectorAll('.month')[0];
      if (m) { m.click(); if (!calls.some((c) => c[0] === 'range' && c[1].startsWith('m:'))) fail('scopebar', 'month click did not call onRange(m:…)'); }
      bar.update();
      rootEl.querySelector('.range-btn').click();
      const [from, to] = rootEl.querySelectorAll('.date-in');
      from.value = '2026-09-01'; to.value = '2026-09-30';
      rootEl.querySelector('form').dispatch('submit');
      if (!calls.some((c) => c[0] === 'range' && c[1] === 'c:2026-09-01_2026-09-30')) fail('scopebar', 'custom range submit did not call onRange(c:…)');
      bar.update();
      rootEl.querySelector('.range-btn').click();
      const before = calls.length;
      rootEl.querySelector('form').dispatch('submit'); // empty custom range → should NOT apply
      if (calls.length !== before || !rootEl.querySelector('.popover')) fail('scopebar', 'an empty custom range should keep the popover open and not call onRange');
      bar.close();
    }
    sel.dispatch('change');
    bar.updateSeasons(); // must not throw
    const bad = rootEl.textContent.match(/\b(NaN|undefined|Infinity)\b|\bnull\b/g);
    if (bad) fail('scopebar', `stray text: ${bad.join(', ')}`);
  } catch (e) { fail('scopebar', `threw: ${short(e, 4)}`); }
}

if (lang !== 'en' && i18n.missing.size) { failures++; console.log(`  ✗ [i18n] ${i18n.missing.size} key(s) missing from the ${lang} dictionary: ${[...i18n.missing].slice(0, 25).map((k) => JSON.stringify(k)).join(', ')}${i18n.missing.size > 25 ? ', …' : ''}`); }
console.log(failures ? `✗ ${failures} problem(s)` : `✓ all clean${real ? ' (real fixture)' : ` (${S.league.name} ${S.season.label}, ${S.bounds.label}${lang !== 'en' ? `, ${lang}` : ''})`}`);
process.exit(failures ? 1 : 0);
