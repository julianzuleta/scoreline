// Layout guard for the top bar. There is no browser in CI, so this only pins the CSS decisions that keep the #nav menu
// from being clipped; it does not render anything. See the comment above `.nav` in css/styles.css.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'css/styles.css'), 'utf8');
/** The declarations of the first top-level rule whose selector is exactly `sel` (outside @media), as a string. */
const rule = (sel, from = 0) => {
  const m = new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css.slice(from));
  return m?.[1] ?? null;
};

test('the menu is never clipped, scrolled or squeezed', () => {
  const nav = rule('.nav');
  assert.ok(nav, 'no .nav rule');
  assert.match(nav, /flex-wrap:\s*wrap/, 'links must wrap onto more lines rather than overflow');
  assert.match(nav, /flex:\s*none/, 'the menu keeps its natural width instead of shrinking to make room for the buttons');
  assert.doesNotMatch(nav, /overflow/, 'a scrolling/clipping menu is what hid it before');
  assert.doesNotMatch(nav, /min-width:\s*0/, 'min-width: 0 lets the menu collapse to nothing');
});

test('the top bar grows (min-height, wraps) instead of holding a fixed height', () => {
  const bar = rule('.topbar');
  assert.ok(bar);
  assert.match(bar, /flex-wrap:\s*wrap/);
  assert.match(bar, /min-height:/);
  assert.doesNotMatch(bar, /(?<![-\w])height:/, 'a fixed height would clip a wrapped menu');
});

test('on narrower screens the menu gets its own full-width row below the brand and buttons', () => {
  const m = /@media \(max-width: (\d+)px\) \{\s*\.topbar-actions \{([^}]*)\}\s*\.nav \{([^}]*)\}/.exec(css);
  assert.ok(m, 'no two-row media query for the top bar');
  assert.ok(Number(m[1]) >= 1200, `the switch to two rows must happen before the menu runs out of room (got ${m[1]}px)`);
  assert.match(m[3], /flex:\s*1 1 100%/);
  const order = (decl) => Number(/order:\s*(\d+)/.exec(decl)?.[1]);
  assert.ok(order(m[3]) > order(m[2]), 'the menu comes after the actions, i.e. on the second row');
});

test('the status text is never truncated, clipped or hidden', () => {
  const pill = rule('.status-pill');
  assert.ok(pill, 'no .status-pill rule');
  assert.doesNotMatch(pill, /white-space:\s*nowrap|overflow|text-overflow|display:\s*none/, 'an ellipsis / clip / nowrap cuts the status text off');
  assert.doesNotMatch(css, /\.status-pill\s*\{[^}]*display:\s*none/, 'no breakpoint may hide the status text');
  assert.doesNotMatch(css, /status-pill[^{]*\{[^}]*(?:text-overflow|overflow:\s*hidden)/, 'no variant of the rule may clip it either');
  const actions = rule('.topbar-actions');
  assert.match(actions, /flex-wrap:\s*wrap/, 'when the status and the buttons do not fit side by side, the status moves under the buttons');
  assert.match(actions, /flex-direction:\s*row-reverse/, 'markup order is buttons then status; row-reverse shows the status on the left of the buttons');
});

test('index.html puts the buttons before the status text (row-reverse then shows the status to their left)', () => {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
  const actions = html.slice(html.indexOf('class="topbar-actions"'), html.indexOf('</header>'));
  assert.ok(actions.indexOf('class="topbar-btns"') > -1 && actions.indexOf('id="status"') > actions.indexOf('class="topbar-btns"'));
  for (const id of ['open-palette', 'refresh', 'lang-toggle', 'theme']) assert.ok(actions.indexOf(`id="${id}"`) < actions.indexOf('id="status"'), `${id} should come before the status`);
});

test('when the menu moves to its own row it gets 10px of space above it', () => {
  const m = /@media \(max-width: 1359px\) \{[^@]*?\.nav \{([^}]*)\}/.exec(css);
  assert.ok(m, 'no .nav rule inside the (max-width: 1359px) media query');
  assert.match(m[1], /padding:\s*10px\b/, 'top padding of 10px');
});
