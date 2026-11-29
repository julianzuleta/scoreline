// DEV TOOL — render app views in Node against the demo seasons (or the real 7-match fixture) using a
// fake DOM + a chart stub (or the real ECharts via SSR). Verifies: views build without throwing, no stray
// "NaN"/"undefined" text, charts build valid option objects, table twins render, sorting works, the match
// drawer builds, and the scope bar (season + date range) behaves.
// It does NOT check layout or visuals.
//
//   node tools/node-smoke.mjs                         # every route, demo season 2026, whole season
//   node tools/node-smoke.mjs /overview /team/363     # specific routes (a bare "/team" picks the leader)
//   node tools/node-smoke.mjs --league=ger.1          # another demo league: eng.1 (default) · esp.1 · ger.1 · ita.1 · fra.1
//   node tools/node-smoke.mjs --season=2023           # another demo season (eng.1: 2026 full · 2025 full · 2024 partial · 2023 scores-only)
//   node tools/node-smoke.mjs --range=m:2026-10       # apply a date range (all | 7d | 30d | m:YYYY-MM | c:from_to)
//   node tools/node-smoke.mjs --real-fixture          # the real single-day payload
//   node tools/node-smoke.mjs --verbose               # list every chart that was built
//   node tools/node-smoke.mjs --real-charts [--svg-dir=/tmp/charts]
//                                                     # use the REAL ECharts (.fixtures/echarts.min.js) via SSR,
//                                                     # optionally writing every chart as an SVG file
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
const { setDataset, addSeason, S } = await imp('js/state.js');
const { seedPins } = await imp('js/pins.js');
const { parseHash } = await imp('js/router.js');
const { disposeCharts } = await imp('js/charts.js');
const { parseRange } = await imp('js/scope.js');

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
S.range = parseRange(opt('range', 'all'));
setDataset(names.map((n) => read(dir + n)), { source: 'fixtures', year, league });
seedPins(S.table.map((r) => r.teamId));
log(`dataset: ${real ? 'REAL single-day payload' : `DEMO ${S.league.name} ${S.season.label}`} · coverage=${S.season.coverage} · range="${S.bounds.label}" · ${S.teams.size} teams · ${S.matches.length} of ${S.full.matches.length} matches in scope (${S.matches.filter((m) => m.completed).length} finished)`);

const tick = () => new Promise((r) => setTimeout(r, 30));
let failures = 0;
// the table's bands must follow the league's config
{
  const z = {}; for (const r of S.table) z[r.zone ?? 'none'] = (z[r.zone ?? 'none'] ?? 0) + 1;
  const want = S.league.zones;
  log(`  table bands (${S.table.length} clubs): ${JSON.stringify(z)}`);
  if (S.table.length >= 10 && ((z.top ?? 0) !== want.top || (z.rel ?? 0) !== want.rel || (z.playoff ?? 0) !== want.playoff || (z.europe ?? 0) !== want.europe)) { failures++; console.log(`  ✗ [zones] expected ${JSON.stringify(want)}, got ${JSON.stringify(z)}`); }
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
  if (!wanted.length) wanted = ['/overview', '/teams', `/team/${leader}`, ...(idle ? [`/team/${idle}`] : []), '/matches', `/compare/${leader}/${second}`, '/compare', '/players', '/grid', '/records'];
  wanted = wanted.map((r) => (r === '/team' ? `/team/${leader}` : r));

  for (const route of wanted) {
    log(`\n▸ ${route}${idle && route === `/team/${idle}` ? '  (club with no games in range)' : ''}`);
    window.__charts.length = 0; window.__chartIssues.length = 0;
    disposeCharts();
    location.hash = `#${route}`;
    const r = parseHash();
    const ctx = { route: { ...r, query: r.query }, query: r.query };
    let node;
    try {
      const mod = await imp(`js/views/${r.name}.js`);
      node = await mod.default(ctx);
      await tick();
    } catch (e) { fail(route, `render threw: ${short(e, 4)}`); continue; }
    if (!node || typeof node.querySelectorAll !== 'function') { fail(route, 'view did not return an element'); continue; }
    dom.body.append(node);
    await tick();

    try { node.querySelectorAll('button[data-m=table]').forEach((b) => b.click()); } catch (e) { fail(route, `table twin threw: ${short(e)}`); }
    await tick();
    try { node.querySelectorAll('th').filter((th) => (th.className || '').includes('sortable')).forEach((th) => th.dispatch('click')); } catch (e) { fail(route, `sorting threw: ${short(e)}`); }
    try { node.querySelectorAll('tr').filter((tr) => (tr.className || '').includes('clickable')).slice(0, 2).forEach((tr) => tr.click()); } catch (e) { fail(route, `row click threw: ${short(e)}`); }

    const count = (sel) => node.querySelectorAll(sel).length;
    log(`  title="${node.dataset?.title ?? '(none)'}" · cards=${count('.card')} · chart cards=${count('.chart')} · tables=${count('table')} · table rows=${node.querySelectorAll('tbody tr').length} · charts built=${window.__charts.length}`);
    if (verbose) for (const c of window.__charts) log(`    · ${c.title.split('.')[0]} — ${c.series.map((s) => `${s.type}${s.n != null ? `(${s.n})` : ''}`).join(', ')}`);
    for (const i of window.__chartIssues) fail(route, `chart "${i.title.split('.')[0]}": ${i.issues.join('; ')}`);
    const text = node.textContent;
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
    await tick();
    const drawer = dom.document.getElementById('drawer-root');
    log(`  drawer children=${drawer.childNodes.length} · cards=${drawer.querySelectorAll('.card').length} · statbars=${drawer.querySelectorAll('.statbar').length} · timeline rows=${drawer.querySelectorAll('.tl-row').length}`);
    for (const i of window.__chartIssues) fail('drawer', `chart "${i.title.split('.')[0]}": ${i.issues.join('; ')}`);
    const bad = drawer.textContent.match(/\b(NaN|undefined|Infinity)\b|\bnull\b|\[object Object\]/g);
    if (bad) fail('drawer', `stray text: ${[...new Set(bad)].join(', ')}`);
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
    const rootEl = dom.document.getElementById('scope-root');
    const calls = [];
    const bar = mountScopebar(rootEl, { onLeague: (l) => calls.push(['league', l]), onSeason: (y) => calls.push(['season', y]), onRange: (r) => calls.push(['range', r.id]) });
    const lsel = rootEl.querySelector('#league-select');
    log(`  league options: ${lsel.querySelectorAll('option').length} · selected: ${S.league.name}`);
    if (lsel.querySelectorAll('option').length !== 5) fail('scopebar', 'expected 5 leagues in the picker');
    lsel.value = 'ger.1'; lsel.dispatch('change');
    if (!calls.some((c) => c[0] === 'league' && c[1] === 'ger.1')) fail('scopebar', 'league change did not call onLeague');
    const sel = rootEl.querySelector('#season-select');
    log(`  season options: ${sel.querySelectorAll('option').length} · range button: "${rootEl.querySelector('.range-btn').textContent.trim()}" · count: "${rootEl.querySelector('.scope-count').textContent.trim()}"`);
    log(`  coverage badge: "${rootEl.querySelector('.badge.cov')?.textContent.trim() ?? '(none)'}" · tooltip: ${JSON.stringify(rootEl.querySelector('.badge.cov')?.getAttribute('title') ?? '')}`);
    if (sel.querySelectorAll('option').length < 1) fail('scopebar', 'no season options');
    if (S.matches.length) {
      rootEl.querySelector('.range-btn').click();
      const presets = rootEl.querySelectorAll('.preset');
      log(`  popover: ${presets.length} presets · ${rootEl.querySelectorAll('.month').length} months · custom form: ${rootEl.querySelectorAll('form').length}`);
      if (presets.length !== 5) fail('scopebar', `expected 5 presets, got ${presets.length}`);
      presets.find((b) => b.textContent.includes('Last 30')).click();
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

console.log(failures ? `✗ ${failures} problem(s)` : `✓ all clean${real ? ' (real fixture)' : ` (${S.league.name} ${S.season.label}, ${S.bounds.label})`}`);
process.exit(failures ? 1 : 0);
