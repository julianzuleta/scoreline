// Width-aware helpers for chart options. Pure (no DOM), so they can be unit-tested.

/** Is this chart's box narrower than `px`? (Option builders use it to drop or shrink decoration that would collide on a phone.) */
export const isNarrow = (chart, px = 520) => (chart?.getWidth?.() ?? Infinity) < px;

/**
 * A legend that wraps onto a second or third line on a narrow chart would sit on top of the plot, because the plot's `grid.top`
 * is a fixed number of pixels. Estimate how many rows the legend needs at this width and push the plot down by the extra rows.
 * (Scroll legends and vertical legends are left alone.)
 */
export function fitLegend(opt, width) {
  const lg = Array.isArray(opt?.legend) ? opt.legend[0] : opt?.legend;
  if (!lg || lg.show === false || lg.type === 'scroll' || lg.orient === 'vertical' || !(width > 0)) return opt;
  const listed = lg.data ?? (Array.isArray(opt.series) ? opt.series.map((x) => x?.name) : []); // no explicit data: ECharts lists the named series
  const names = listed.map((d) => (typeof d === 'string' ? d : d?.name ?? '')).filter(Boolean);
  if (names.length < 2) return opt;
  const gap = lg.itemGap ?? 16, icon = (lg.itemWidth ?? 9) + 6;
  const avail = Math.max(120, width - (typeof lg.left === 'number' ? lg.left : 0) - 14);
  let rows = 1, used = 0;
  for (const n of names) {
    const w = icon + String(n).length * 6.8 + gap;
    if (used && used + w > avail) { rows++; used = 0; }
    used += w;
  }
  if (rows < 2) return opt;
  const extra = (rows - 1) * 22;
  for (const g of Array.isArray(opt.grid) ? opt.grid : [opt.grid]) if (g && typeof g.top === 'number') g.top += extra;
  return opt;
}
