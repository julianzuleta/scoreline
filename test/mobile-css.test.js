// Mobile layout guards. There is no browser in CI, so these pin the CSS decisions that keep content inside its container and stop floating
// menus running past the screen edge. They read the stylesheet text; they can't tell you how the page looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['css/styles.css', ...readdirSync(join(root, 'css/views')).map((f) => `css/views/${f}`)];
const sources = Object.fromEntries(files.map((f) => [f, readFileSync(join(root, f), 'utf8')]));
const css = sources['css/styles.css'];

/** Flat list of {media, selector, body} for every style rule (one level of @media nesting). */
function rules(src) {
  const text = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  let i = 0;
  const readBlock = (media) => {
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) { i = text.length; return; }
      const head = text.slice(i, open).trim();
      // find the matching close brace
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const inner = text.slice(open + 1, j - 1);
      if (head.startsWith('@media')) out.push(...rules(inner).map((r) => ({ ...r, media: head.slice(6).trim() })));
      else if (!head.startsWith('@')) out.push({ media, selector: head, body: inner });
      i = j;
    }
  };
  readBlock(null);
  return out;
}
const all = Object.values(sources).flatMap((s) => rules(s));
/** declarations of rules whose selector list includes `sel` exactly, optionally restricted to a media condition (substring match; null = top level). */
const decl = (sel, media = null) => all.filter((r) => (media === null ? r.media === null : r.media?.includes(media)) && r.selector.split(',').map((x) => x.trim()).includes(sel)).map((r) => r.body).join(' ');

test('every grid track can shrink: a bare `1fr` (= minmax(auto, 1fr)) lets a wide child stretch the whole grid past its container', () => {
  const bad = [];
  for (const r of all) {
    for (const m of r.body.matchAll(/grid-template-columns:\s*([^;]+);/g)) {
      const v = m[1]
        .replace(/minmax\(0,\s*1fr\)/g, 'OK')
        .replace(/minmax\(min\(100%,\s*\d+px\),\s*1fr\)/g, 'OK')
        .replace(/minmax\((\d+)px,\s*1fr\)/g, (_, n) => (Number(n) <= 140 ? 'OK' : 'BAD'));
      if (/(^|[\s(,])\d*\.?\d*fr\b/.test(v) || v.includes('BAD')) bad.push(`${r.media ? `@media ${r.media} ` : ''}${r.selector} { grid-template-columns: ${m[1].trim()} }`);
    }
  }
  assert.deepEqual(bad, []);
});

test('containers whose children are tables, cards or long text are allowed to shrink', () => {
  for (const sel of ['.tbl-groups', '.drawer-body', '.scoreline', '.statbar', '.lineup', '.tl-row', '.match-card']) {
    assert.match(decl(sel), /grid-template-columns:[^;]*minmax\(0,/, `${sel} needs minmax(0, …) tracks`);
  }
  assert.match(decl('.match-cards'), /minmax\(min\(100%,\s*\d+px\),\s*1fr\)/, 'card grids must not demand more than the container');
  assert.match(decl('.tbl-root'), /min-width:\s*0/);
  assert.match(decl('.tbl-group'), /min-width:\s*0/);
  assert.match(decl('.drawer-body > *'), /min-width:\s*0/);
});

test('wide tables and the results matrix scroll inside their own box (with a visible edge hint), never widening the page', () => {
  for (const sel of ['.tbl-wrap', '.matrix-wrap']) {
    const d = decl(sel);
    assert.match(d, /overflow:\s*auto/, `${sel} must scroll`);
    assert.match(d, /max-width:\s*100%/, `${sel} must be capped at its container`);
    assert.match(d, /overscroll-behavior-x:\s*contain/, `${sel}: a sideways swipe must not turn into browser back/forward`);
    assert.match(d, /background:[\s\S]*local/, `${sel}: scroll-shadow gradient`);
  }
  assert.match(decl('.tbl-wrap', 'max-width: 640px'), /max-height:\s*none\s*!important/, 'no nested vertical scroll boxes on phones');
});

test('segmented controls wrap instead of running off the screen', () => {
  const d = decl('.seg');
  assert.match(d, /flex-wrap:\s*wrap/);
  assert.match(d, /max-width:\s*100%/);
});

test('floating menus cannot leave the viewport on a phone', () => {
  const pop = decl('.popover', 'max-width: 640px');
  assert.match(pop, /position:\s*fixed/, 'the date menu becomes a bottom sheet');
  assert.match(pop, /left:\s*8px/); assert.match(pop, /right:\s*8px/); assert.match(pop, /width:\s*auto/);
  assert.match(pop, /max-height:/);
  assert.match(decl('.popover'), /max-height:[^;]*dvh/, 'on any width it scrolls rather than growing past the screen');
  assert.match(decl('.palette'), /width:\s*min\(620px,\s*calc\(100vw - 24px\)\)/);
  assert.match(decl('.palette', 'max-width: 640px'), /width:\s*calc\(100vw - 16px\)/);
  assert.match(decl('.drawer'), /width:\s*min\(680px,\s*100%\)/);
  assert.match(decl('.drawer'), /overflow:\s*auto/);
});

test('phones: the header scrolls away, inputs are 16px (no iOS zoom), the scope bar is two columns, the landing page two cards wide', () => {
  assert.match(decl('.topbar', 'max-width: 640px'), /position:\s*static/);
  assert.match(decl('.search', 'max-width: 640px') + decl('select.select', 'max-width: 640px') + decl('.date-in', 'max-width: 640px'), /font-size:\s*16px/);
  assert.match(decl('.scopebar-in', 'max-width: 640px'), /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(decl('.league-grid', 'max-width: 640px'), /repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(decl('.team-card.col-3', 'max-width: 560px'), /grid-column:\s*span 12/);
  assert.match(decl('.lineup', 'max-width: 560px'), /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test('page gutters respect the notch and the home-bar, and the page cannot be widened sideways', () => {
  assert.match(css, /--pad-l:\s*max\(var\(--gutter\),\s*env\(safe-area-inset-left\)\)/);
  assert.match(css, /--pad-r:\s*max\(var\(--gutter\),\s*env\(safe-area-inset-right\)\)/);
  for (const sel of ['.page', '.footer', '.banner', '.scopebar', '.topbar']) assert.match(decl(sel), /var\(--pad-[lr]\)/, `${sel} uses the safe gutters`);
  assert.match(decl('.footer'), /safe-area-inset-bottom/);
  assert.match(decl('body'), /overflow-x:\s*clip/);
  assert.match(decl('body'), /min-height:\s*100dvh/);
});

test('touch devices get 40px targets', () => {
  const d = ['.btn', '.range-btn', 'select.select', '.search', '.date-in'].map((x) => decl(x, '(pointer: coarse)')).join(' ');
  assert.match(d, /min-height:\s*40px/);
  assert.match(decl('.icon-btn', '(pointer: coarse)'), /width:\s*40px/);
});

test('club cards: the rank is a float, so the name row sits beside it rather than under it', () => {
  const d = decl('.team-card .rank');
  assert.match(d, /float:\s*right/);
  assert.doesNotMatch(d, /position:\s*absolute/);
});
