import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { overhang, overlapRatio } = createRequire(import.meta.url)('../tools/layout-audit.cjs');
const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });

test('overhang: how far a box sticks out of the screen sideways', () => {
  assert.equal(overhang(box(0, 0, 375, 50), 375), 0);
  assert.equal(overhang(box(10, 0, 400, 50), 375), 25);
  assert.equal(overhang(box(-30, 0, 100, 50), 375), 30);
  assert.equal(overhang(box(-30, 0, 410, 50), 375), 35, 'the larger side wins');
});

test('overlapRatio: share of the smaller box that is covered', () => {
  assert.equal(overlapRatio(box(0, 0, 10, 10), box(20, 0, 30, 10)), 0, 'apart');
  assert.equal(overlapRatio(box(0, 0, 10, 10), box(10, 0, 20, 10)), 0, 'touching is not overlapping');
  assert.equal(overlapRatio(box(0, 0, 10, 10), box(5, 0, 15, 10)), 0.5);
  assert.equal(overlapRatio(box(0, 0, 100, 100), box(10, 10, 20, 20)), 1, 'a box inside another covers all of the smaller one');
});
