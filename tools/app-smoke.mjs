// DEV TOOL — boots the REAL js/main.js in the fake DOM against the demo leagues and drives it like a user:
// switch league, switch season, change the date range, hit an empty range, recover from a load failure.
// Checks the orchestration in main.js (state, URL, brand, banners, re-rendering) that the per-view smoke
// test (node-smoke.mjs) can't see. It does NOT check layout or visuals.
//
//   node tools/app-smoke.mjs

import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { installFakeDom } from './fake-dom.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dom = installFakeDom({ search: '?fixtures=demo', hash: '#/overview' });
const imp = (p) => import(pathToFileURL(join(root, p)).href);

// A fetch that serves .fixtures/ from disk and can be told to fail for one league.
const failing = new Set();
globalThis.fetch = async (url) => {
  const u = String(url);
  if (![...failing].every((f) => !u.includes(f))) throw new Error(`network down (${u})`);
  if (!u.startsWith('.fixtures/')) throw new Error(`unexpected network request: ${u}`);
  try { const body = JSON.parse(readFileSync(join(root, u), 'utf8')); return { ok: true, status: 200, statusText: 'OK', json: async () => body }; }
  catch { return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) }; }
};

await imp('tools/echarts-stub.js'); // main.js sees window.echarts and skips the CDN
const { S } = await imp('js/state.js');

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) { failures++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); } else console.log(`  ✓ ${name}`); };
const until = async (cond, ms = 6000, label = 'condition') => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (cond()) return true; await new Promise((r) => setTimeout(r, 15)); }
  console.log(`  … timed out waiting for ${label}`);
  return false;
};
const $ = (sel) => dom.document.querySelector(sel);
const view = () => $('#view').textContent;
const settled = () => !$('#refresh').classList.contains('spin');
const q = () => new URLSearchParams(location.search);

console.log('▸ boot');
await imp('js/main.js');
check('first load renders the overview', await until(() => S.full.matches.length > 0 && $('#view').querySelector('.page'), 8000, 'first render'));
check('brand names the league and season', $('#brand-season').textContent === 'Premier League 2026-27', $('#brand-season').textContent);
check('URL has no league/season params for the defaults', !q().has('league') && !q().has('season'), location.search);
check('scope bar mounted with five leagues', $('#league-select')?.querySelectorAll('option').length === 5);
check('season menu fills in as earlier seasons are found', await until(() => S.seasons.length >= 4, 6000, 'season discovery'), `found ${S.seasons.map((s) => s.label).join(', ')}`);
const pinsEng = JSON.stringify(S.table.slice(0, 3).map((r) => r.teamId));

console.log('\n▸ switch league → Bundesliga (18 clubs)');
location.hash = '#/team/363'; await until(() => true, 60); // sit on a Premier League club page
{ const sel = $('#league-select'); sel.value = 'ger.1'; sel.dispatch('change'); }
check('league changes', await until(() => S.league.slug === 'ger.1' && settled(), 6000, 'league switch'), S.league.slug);
check('brand follows', $('#brand-season').textContent === 'Bundesliga 2026-27', $('#brand-season').textContent);
check('URL carries the league', q().get('league') === 'ger.1', location.search);
check('lands on the overview (a Premier League club id means nothing here)', location.hash === '#/overview', location.hash);
check('the page shows the Bundesliga', /Bundesliga/.test(view()), view().slice(0, 80));
check('18 clubs, with a play-off band in the table', S.table.length === 18 && S.table.some((r) => r.zone === 'playoff'));
check('league picker reflects the new league', $('#league-select').querySelectorAll('option').find((o) => o.getAttribute('selected') !== null || o.hasAttribute('selected'))?.getAttribute('value') === 'ger.1');
check('season menu is rebuilt for this league', await until(() => S.seasons.length === 2 && S.seasons.every((s) => s.label), 6000, 'bundesliga seasons'), S.seasons.map((s) => s.label).join(','));
check('pins are seeded for this league (top clubs of the Bundesliga)', JSON.stringify(S.table.slice(0, 3).map((r) => r.teamId)) !== pinsEng);

console.log('\n▸ switch season → 2025-26 (partial stats)');
{ const sel = $('#season-select'); sel.value = '2025'; sel.dispatch('change'); }
check('season changes', await until(() => S.season?.year === 2025 && settled(), 6000, 'season switch'), String(S.season?.year));
check('URL carries league and season', q().get('league') === 'ger.1' && q().get('season') === '2025', location.search);
check('coverage badge says what is missing', /Partial stats/.test($('.badge.cov')?.textContent ?? ''), $('.badge.cov')?.textContent);
check('page re-rendered for the new season', /2025-26/.test($('#brand-season').textContent));

console.log('\n▸ date range');
{ $('.range-btn').click(); $('.popover').querySelectorAll('.preset').find((b) => /Last 30/.test(b.textContent)).click(); }
check('range applies instantly (no reload)', await until(() => S.bounds.active && S.range.id === '30d', 3000, 'range'), S.range.id);
check('range is in the URL', q().get('range') === '30d', location.search);
check('fewer matches in scope', S.matches.length < S.full.matches.length, `${S.matches.length} of ${S.full.matches.length}`);
check('scope count text updates', /of \d+ matches/.test($('.scope-count').textContent), $('.scope-count').textContent);

console.log('\n▸ a range with no matches');
{ $('.range-btn').click(); const [from, to] = $('.popover').querySelectorAll('.date-in'); from.value = '2000-01-01'; to.value = '2000-01-02'; $('.popover').querySelector('form').dispatch('submit'); }
check('shows the friendly empty page', await until(() => /No matches in this date range/.test(view()), 3000, 'empty page'), view().slice(0, 100));
{ const btn = $('#view').querySelectorAll('button').find((b) => /whole season/i.test(b.textContent)); btn.click(); }
check('"Show the whole season" recovers', await until(() => !S.bounds.active && /Season overview|overview/i.test(view()) && !/No matches in this date range/.test(view()), 3000, 'recovery'));
check('range removed from the URL', !q().has('range'), location.search);

console.log('\n▸ switching league resets a month/custom range and a past season');
{ $('.range-btn').click(); $('.popover').querySelectorAll('.month')[0].click(); }
await until(() => S.range.id.startsWith('m:'), 2000, 'month range');
{ const sel = $('#league-select'); sel.value = 'esp.1'; sel.dispatch('change'); }
check('La Liga loads on its current season with the whole-season range', await until(() => S.league.slug === 'esp.1' && settled(), 6000, 'esp'), S.league.slug);
check('…at its latest season, not the old one', S.season.year === 2026 && !S.bounds.active, `${S.season.year} ${S.range.id}`);
check('20 clubs', S.table.length === 20);

console.log('\n▸ a failed load keeps the previous league on screen');
failing.add('/ita.1/');
const before = S.league.slug;
{ const sel = $('#league-select'); sel.value = 'ita.1'; sel.dispatch('change'); }
check('error banner is shown', await until(() => /Couldn.t load/.test($('#banner-root').textContent), 6000, 'error banner'), $('#banner-root').textContent);
check('still on the previous league', S.league.slug === before, S.league.slug);
check('the league picker snaps back', await until(() => $('#league-select')?.querySelectorAll('option').find((o) => o.hasAttribute('selected'))?.getAttribute('value') === before, 2000, 'picker revert'));
check('the old page is still there', /La Liga/.test($('#brand-season').textContent) && !!$('#view').querySelector('.page'));
failing.delete('/ita.1/');
{ const sel = $('#league-select'); sel.value = 'ita.1'; sel.dispatch('change'); }
check('and it works once the network is back', await until(() => S.league.slug === 'ita.1' && settled() && !/Couldn.t load/.test($('#banner-root').textContent), 6000, 'retry'), S.league.slug);
check('Serie A: 20 clubs, scores-only previous season is offered', S.table.length === 20 && await until(() => S.seasons.some((s) => s.year === 2025), 6000, 'ita seasons'));

console.log(failures ? `\n✗ ${failures} check(s) failed` : '\n✓ app-level flows all pass');
process.exit(failures ? 1 : 0);
