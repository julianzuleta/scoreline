import test from 'node:test';
import assert from 'node:assert/strict';
import { fitLegend, isNarrow } from '../js/chartfit.js';

const opt = (names, grid = { top: 38 }, legend = {}) => ({ legend: { data: names, ...legend }, grid, series: [] });

test('a legend that fits on one line leaves the plot where it was', () => {
  const o = fitLegend(opt(['Chelsea', 'Arsenal']), 600);
  assert.equal(o.grid.top, 38);
});

test('a legend that wraps onto more lines pushes the plot down by the extra rows, so the two never overlap', () => {
  const four = opt(['Manchester City', 'Nottingham Forest', 'Newcastle United', 'Crystal Palace']);
  assert.ok(fitLegend(structuredClone(four), 340).grid.top > 38, 'wraps on a phone');
  assert.equal(fitLegend(structuredClone(four), 1000).grid.top, 38, 'but not on a desktop');
  // narrower → never fewer rows
  const a = fitLegend(structuredClone(four), 360).grid.top, b = fitLegend(structuredClone(four), 240).grid.top;
  assert.ok(b >= a);
});

test('without explicit legend data the named series are the legend entries', () => {
  const o = { legend: {}, grid: { top: 30 }, series: [{ name: 'Home goals per game' }, { name: 'Away goals per game' }, { name: 'Total' }] };
  assert.ok(fitLegend(o, 280).grid.top > 30);
});

test('scroll and vertical legends, hidden legends and charts without a grid are left alone', () => {
  assert.equal(fitLegend(opt(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbb', 'ccccccccccccccccc'], { top: 40 }, { type: 'scroll' }), 200).grid.top, 40);
  assert.equal(fitLegend(opt(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbb'], { top: 40 }, { orient: 'vertical' }), 200).grid.top, 40);
  assert.equal(fitLegend(opt(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbb'], { top: 40 }, { show: false }), 200).grid.top, 40);
  const radar = { legend: { data: ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbb', 'cccccccccccccccc'] }, radar: {}, series: [] };
  assert.doesNotThrow(() => fitLegend(radar, 200));
  assert.doesNotThrow(() => fitLegend({}, 200));
  assert.doesNotThrow(() => fitLegend({ legend: { data: ['a', 'b'] }, grid: { top: 'middle' } }, 50), 'a non-numeric top is not touched');
});

test('every grid of a multi-grid chart moves down', () => {
  const o = fitLegend({ legend: { data: ['Manchester City', 'Nottingham Forest', 'Newcastle United'] }, grid: [{ top: 40 }, { top: 200 }], series: [] }, 260);
  assert.ok(o.grid[0].top > 40 && o.grid[1].top > 200);
});

test('isNarrow reads the chart width, and treats an unknown width as wide', () => {
  assert.equal(isNarrow({ getWidth: () => 320 }, 520), true);
  assert.equal(isNarrow({ getWidth: () => 800 }, 520), false);
  assert.equal(isNarrow(null), false);
  assert.equal(isNarrow({}), false);
});
