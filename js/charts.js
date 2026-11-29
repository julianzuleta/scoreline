// ECharts wrapper: theme tokens, option helpers, and the chart card (chart ⇄ table twin).
import { h, esc } from './ui.js';
import { dataTable } from './components/table.js';
import { onPins } from './pins.js';
import { t } from './i18n.js';
import { isNarrow, fitLegend } from './chartfit.js';
export { isNarrow, fitLegend };

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const hasECharts = () => typeof window.echarts !== 'undefined';

/** Read the live theme tokens (CSS custom properties) so charts match the page. */
export function tokens() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const dark = document.documentElement.dataset.theme !== 'light';
  return {
    dark,
    font: v('--font'),
    plane: v('--plane'), surface: v('--surface-1'), surface2: v('--surface-2'), surface3: v('--surface-3'),
    text1: v('--text-1'), text2: v('--text-2'), text3: v('--text-3'),
    grid: v('--grid'), axis: v('--axis'), border: v('--border'),
    series: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--s${i}`)),
    // sequential ramp, ordered LOW → HIGH. Light: light→dark. Dark: recedes into the dark surface, then lightens.
    seq: dark
      ? [v('--seq-700'), v('--seq-550'), v('--seq-400'), v('--seq-250'), v('--seq-100')]
      : [v('--seq-100'), v('--seq-250'), v('--seq-400'), v('--seq-550'), v('--seq-700')],
    divNeg: v('--div-neg'), divMid: v('--div-mid'), divPos: v('--div-pos'),
    good: v('--good'), warning: v('--warning'), critical: v('--critical'),
  };
}

export function deepMerge(a, b) {
  if (Array.isArray(b) || typeof b !== 'object' || b === null) return b;
  const out = { ...(a && typeof a === 'object' && !Array.isArray(a) ? a : {}) };
  for (const k of Object.keys(b)) out[k] = deepMerge(out[k], b[k]);
  return out;
}

export const tip = (t, o = {}) => deepMerge({
  trigger: 'axis',
  backgroundColor: t.surface2,
  borderColor: t.border,
  borderWidth: 1,
  padding: [10, 12],
  textStyle: { color: t.text1, fontSize: 12.5, fontFamily: t.font },
  extraCssText: 'border-radius:12px;box-shadow:0 14px 34px -10px rgba(0,0,0,.55);',
  confine: true,
  axisPointer: { type: 'line', lineStyle: { color: t.axis, width: 1 }, label: { show: false } },
}, o);

export const baseOption = (t, o = {}) => deepMerge({
  backgroundColor: 'transparent',
  textStyle: { fontFamily: t.font, color: t.text2 },
  animationDuration: reduceMotion ? 0 : 450,
  animationDurationUpdate: reduceMotion ? 0 : 250,
  grid: { left: 6, right: 14, top: 26, bottom: 6, containLabel: true },
  tooltip: tip(t),
}, o);

export const catAxis = (t, data, o = {}) => deepMerge({
  type: 'category', data,
  axisLine: { lineStyle: { color: t.axis } }, axisTick: { show: false },
  axisLabel: { color: t.text3, fontSize: 11.5 },
}, o);
export const valAxis = (t, o = {}) => deepMerge({
  type: 'value',
  axisLine: { show: false }, axisTick: { show: false },
  axisLabel: { color: t.text3, fontSize: 11.5 },
  splitLine: { lineStyle: { color: t.grid, width: 1, type: 'solid' } },
}, o);

export const legendOpt = (t, o = {}) => deepMerge({
  top: 0, left: 0, icon: 'circle', itemWidth: 9, itemHeight: 9, itemGap: 16,
  textStyle: { color: t.text2, fontSize: 12.5 }, inactiveColor: t.text3,
}, o);

/** HTML tooltip body: title + coloured-dot rows (text stays in text tokens). */
export function tipHtml(t, title, rows) {
  return `<div style="font-weight:650;margin-bottom:6px">${esc(title)}</div>` + rows.filter(Boolean).map((r) =>
    `<div style="display:flex;align-items:center;gap:8px;line-height:1.7">${r.color ? `<i style="width:8px;height:8px;border-radius:50%;background:${r.color};flex:none"></i>` : ''}` +
    `<span style="color:${t.text2}">${esc(r.label)}</span><b style="margin-left:auto;padding-left:18px;font-variant-numeric:tabular-nums">${esc(r.value)}</b></div>`).join('');
}

/** Thin bar spec: ≤24px, 4px rounded data end, square at the baseline. */
export const barStyle = (color, horizontal = false) => ({
  itemStyle: { color, borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] },
  barMaxWidth: 24,
});
/** 2px line + 8px marker with a 2px surface ring. */
export const lineStyle = (t, color) => ({
  lineStyle: { width: 2, color, cap: 'round', join: 'round' },
  itemStyle: { color, borderColor: t.surface, borderWidth: 2 },
  symbol: 'circle', symbolSize: 8,
});

/* ───────── live-chart registry (disposed on every route change) ───────── */
const live = new Set();
export function disposeCharts() {
  for (const c of live) c.dispose();
  live.clear();
}
window.addEventListener('themechange', () => live.forEach((c) => c.redraw()));
onPins(() => { live.forEach((c) => { if (c.usesPins) c.redraw(); }); });

/**
 * A card with an ECharts chart and a table-view twin.
 * @param {object} o
 * @param {string} o.title @param {string=} o.subtitle
 * @param {number=} o.height chart body height in px (include axis band)
 * @param {string=} o.span grid class, e.g. 'col-6'
 * @param {(t:ReturnType<typeof tokens>, chart:any)=>object} o.option  returns an ECharts option
 * @param {()=>{columns:any[], rows:any[]}=} o.table  data for the table twin
 * @param {boolean=} o.pins  redraw when pinned teams change
 * @param {(chart:any)=>void=} o.onReady  bind events after init
 * @param {any=} o.head extra header node (e.g. a control)
 * @param {any=} o.foot footnote node/string
 */
export function chartCard({ title, subtitle, height = 320, span = 'col-6', option, table, pins = false, onReady, head, foot }) {
  const chartEl = h('div', { class: 'chart', style: { height: `${height}px` }, role: 'img', 'aria-label': `${title}. ${subtitle ?? ''}` });
  const tableEl = h('div', { hidden: true });
  const body = h('div', { class: 'card-body' }, chartEl, tableEl);
  let mode = hasECharts() ? 'chart' : 'table';
  let chart = null;
  let tableBuilt = false;
  let drawnWidth = 0;

  const handle = {
    usesPins: pins,
    chart: () => chart,
    redraw() {
      if (!chart || mode !== 'chart') return;
      drawnWidth = chartEl.clientWidth;
      try { chart.setOption(fitLegend(option(tokens(), chart), drawnWidth), { notMerge: true }); } catch (e) { console.error(`[chart] ${title}`, e); }
    },
    dispose() { ro.disconnect(); chart?.dispose(); chart = null; },
  };

  const ro = new ResizeObserver(() => {
    if (mode !== 'chart' || !hasECharts()) return;
    const { clientWidth: w, clientHeight: ht } = chartEl;
    if (!w || !ht) return;
    if (!chart) {
      chart = window.echarts.init(chartEl, null, { renderer: 'canvas' });
      handle.redraw();
      onReady?.(chart);
    } else {
      chart.resize();
      if (Math.abs(w - drawnWidth) >= 40) handle.redraw(); // a rotation or a resize across a breakpoint: rebuild so width-dependent layout (legend rows, labels) is recomputed
    }
  });

  const showMode = (m) => {
    mode = m;
    chartEl.hidden = m !== 'chart';
    tableEl.hidden = m !== 'table';
    if (m === 'table' && !tableBuilt && table) {
      const { columns, rows } = table();
      tableEl.replaceChildren(dataTable({ columns, rows, maxHeight: height }));
      tableBuilt = true;
    }
    if (m === 'chart') requestAnimationFrame(() => { if (chart) { chart.resize(); handle.redraw(); } else ro.observe(chartEl); });
    toggle?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m)));
  };

  const toggle = table && hasECharts()
    ? h('div', { class: 'seg sm', role: 'group', 'aria-label': t('View') },
      ['chart', 'table'].map((m) => h('button', { type: 'button', 'data-m': m, 'aria-pressed': String(m === mode), onClick: () => showMode(m) }, m === 'chart' ? t('Chart') : t('Table'))))
    : null;

  const el = h('section', { class: `card ${span}` },
    h('div', { class: 'card-head' },
      h('div', null, h('h3', null, title), subtitle && h('p', null, subtitle)),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, head, toggle)),
    body,
    foot && h('div', { class: 'card-foot' }, foot));

  live.add(handle);
  if (!hasECharts()) {
    chartEl.hidden = true;
    if (table) showMode('table');
    else tableEl.replaceChildren(h('div', { class: 'empty' }, t('Charts need ECharts, which could not be loaded.')));
    tableEl.hidden = false;
  } else ro.observe(chartEl);
  return el;
}
