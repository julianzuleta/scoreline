// DEV TOOL — render app views in Node against the demo season (or the real 7-match fixture) using a
// fake DOM + the no-draw ECharts stub. Verifies: views build without throwing, charts build valid
// option objects (no NaN, series present, tooltip formatters run), table twins build, sorting works,
// and the match drawer builds. It does NOT check layout or visuals.
//
//   node tools/node-smoke.mjs                       # every route, demo season
//   node tools/node-smoke.mjs /overview /team/3     # specific routes (a bare "/team" picks the leader)
//   node tools/node-smoke.mjs --real-fixture        # the real single-day payload
//   node tools/node-smoke.mjs --verbose             # list every chart that was built
//   node tools/node-smoke.mjs --real-charts [--svg-dir=/tmp/charts]
//                                                   # use the REAL ECharts (.fixtures/echarts.min.js) via SSR and
//                                                   # optionally write every chart as an SVG file

import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { installFakeDom } from './fake-dom.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const real = flag('real-fixture');
const verbose = flag('verbose');
const dom = installFakeDom({ search: real ? '?fixtures=1' : '?fixtures=demo' });
const imp = (p) => import(pathToFileURL(join(root, p)).href);

if (flag('real-charts')) {
  const svgDir = (args.find((a) => a.startsWith('--svg-dir=')) ?? '').split('=')[1] || null;
  const { installRealEcharts } = await imp('tools/echarts-ssr.mjs');
  console.log(`charts: REAL ECharts ${installRealEcharts(join(root, '.fixtures/echarts.min.js'), { outDir: svgDir })} (SSR → SVG)${svgDir ? `, writing SVGs to ${svgDir}` : ''}`);
} else {
  await imp('tools/echarts-stub.js');
  console.log('charts: no-draw stub (builders only)');
}
const { setDataset, S } = await imp('js/state.js');
const { seedPins } = await imp('js/pins.js');
const { parseHash } = await imp('js/router.js');
const { disposeCharts } = await imp('js/charts.js');

const dir = join(root, real ? '.fixtures/' : '.fixtures/demo/');
let names = ['scoreboard.json'];
if (!real) names = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
setDataset(names.map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8'))), { source: 'fixtures' });
seedPins(S.table.map((r) => r.teamId));
console.log(`dataset: ${real ? 'REAL single-day payload' : 'DEMO synthetic season'} · ${S.teams.size} teams · ${S.matches.length} matches (${S.matches.filter((m) => m.completed).length} finished)`);

const leader = S.table[0].teamId, second = S.table[1].teamId;
let wanted = args.filter((a) => !a.startsWith('--'));
if (!wanted.length) wanted = ['/overview', '/teams', `/team/${leader}`, '/matches', `/compare/${leader}/${second}`, '/compare', '/players', '/grid', '/records'];
wanted = wanted.map((r) => (r === '/team' ? `/team/${leader}` : r));

const tick = () => new Promise((r) => setTimeout(r, 30));
let failures = 0;
const fail = (route, msg) => { failures++; console.log(`  ✗ ${msg}`); };

for (const route of wanted) {
  console.log(`\n▸ ${route}`);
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
  } catch (e) {
    fail(route, `render threw: ${e.stack?.split('\n').slice(0, 4).join('\n    ') ?? e}`);
    continue;
  }
  if (!node || typeof node.querySelectorAll !== 'function') { fail(route, 'view did not return an element'); continue; }
  dom.body.append(node); // so isConnected is true
  await tick();

  // chart ⇄ table twins: click every "Table" toggle, then check that tables rendered rows
  const toggles = node.querySelectorAll('button[data-m=table]');
  try { toggles.forEach((b) => b.click()); } catch (e) { fail(route, `table twin threw: ${e.stack?.split('\n').slice(0, 3).join(' | ')}`); }
  await tick();
  // exercise sorting on every sortable header
  try { node.querySelectorAll('th').filter((th) => (th.className || '').includes('sortable')).forEach((th) => th.dispatch('click')); }
  catch (e) { fail(route, `sorting threw: ${e.stack?.split('\n').slice(0, 3).join(' | ')}`); }
  // click a few rows / cards to exercise handlers (match drawer etc.)
  try { node.querySelectorAll('tr').filter((tr) => (tr.className || '').includes('clickable')).slice(0, 2).forEach((tr) => tr.click()); }
  catch (e) { fail(route, `row click threw: ${e.stack?.split('\n').slice(0, 3).join(' | ')}`); }

  const count = (sel) => node.querySelectorAll(sel).length;
  const rows = node.querySelectorAll('tbody tr').length;
  const empties = node.querySelectorAll('td').filter((td) => (td.className || '').includes('empty')).length;
  console.log(`  title="${node.dataset?.title ?? '(none)'}" · cards=${count('.card')} · chart cards=${count('.chart')} · tables=${count('table')} · table rows=${rows}${empties ? ` (${empties} empty-state)` : ''}`);
  console.log(`  charts built (setOption calls): ${window.__charts.length}`);
  if (verbose) for (const c of window.__charts) console.log(`    · ${c.title.split('.')[0]} — ${c.series.map((s) => `${s.type}${s.n != null ? `(${s.n})` : ''}`).join(', ')}`);
  for (const i of window.__chartIssues) fail(route, `chart "${i.title.split('.')[0]}": ${i.issues.join('; ')}`);
  const isPage = (node.className || '').split(/\s+/).includes('page');
  if (!count('.card') && !count('.page') && !isPage) fail(route, 'view rendered nothing');
  node.remove();
}

// the match drawer, on a finished match with events
const { syncDrawer } = await imp('js/components/drawer.js');
console.log('\n▸ match drawer');
try {
  window.__charts.length = 0; window.__chartIssues.length = 0;
  const m = S.matches.filter((x) => x.completed && x.events.length).at(-1);
  syncDrawer(m.id);
  await tick();
  const drawer = dom.document.getElementById('drawer-root');
  console.log(`  drawer children=${drawer.childNodes.length} · cards=${drawer.querySelectorAll('.card').length} · statbars=${drawer.querySelectorAll('.statbar').length} · timeline rows=${drawer.querySelectorAll('.tl-row').length}`);
  for (const i of window.__chartIssues) fail('drawer', `chart "${i.title.split('.')[0]}": ${i.issues.join('; ')}`);
  syncDrawer(null);
  if (drawer.childNodes.length) fail('drawer', 'did not close');
} catch (e) { fail('drawer', `threw: ${e.stack?.split('\n').slice(0, 4).join('\n    ')}`); }

console.log(failures ? `\n✗ ${failures} problem(s)` : '\n✓ all routes rendered cleanly');
process.exit(failures ? 1 : 0);
