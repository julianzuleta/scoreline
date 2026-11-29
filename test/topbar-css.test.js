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

test('there is no status pill any more', () => {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
  const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'js/main.js'), 'utf8');
  assert.doesNotMatch(css, /status-pill/, 'css still styles .status-pill');
  assert.doesNotMatch(html, /status-pill|id="status"/, 'index.html still has the pill');
  assert.doesNotMatch(main, /setStatus|statusReady|#status/, 'main.js still writes to it');
});

test('the top bar holds the brand (a link to the landing page), the menu and the four buttons', () => {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
  const bar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>'));
  assert.match(bar, /<a class="brand" href="#\/home"/, 'the brand is the home button and goes to the landing page');
  assert.doesNotMatch(bar, /league-select|<select/, 'no league dropdown in the top bar');
  const actions = bar.slice(bar.indexOf('class="topbar-actions"'));
  for (const id of ['open-palette', 'refresh', 'lang-toggle', 'theme']) assert.ok(actions.includes(`id="${id}"`), `${id} is missing from the buttons`);
});

test('when the menu moves to its own row it gets 10px of space above it', () => {
  const m = /@media \(max-width: 1359px\) \{[^@]*?\.nav \{([^}]*)\}/.exec(css);
  assert.ok(m, 'no .nav rule inside the (max-width: 1359px) media query');
  assert.match(m[1], /padding:\s*10px\b/, 'top padding of 10px');
});

test('the landing page hides what belongs to one league: the section menu, the scope bar and Refresh', () => {
  const m = /body\[data-page="home"\] \.nav, body\[data-page="home"\] \.scopebar, body\[data-page="home"\] #refresh \{\s*display:\s*none/.exec(css);
  assert.ok(m, 'no rule hiding .nav, .scopebar and #refresh on the landing page');
});
