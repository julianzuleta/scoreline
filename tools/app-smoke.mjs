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
const { S, seasonTitle } = await imp('js/state.js');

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
check('scope bar mounted with all six leagues', $('#league-select')?.querySelectorAll('option').length === 6);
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

console.log('\n▸ Argentina: tournaments, zones and playoffs');
{
  const sel = $('#league-select'); sel.value = 'arg.1'; sel.dispatch('change');
  check('Liga Profesional loads', await until(() => S.league.slug === 'arg.1' && settled(), 8000, 'arg'), S.league.slug);
  check('seasons are named by calendar year', await until(() => S.seasons.length === 3, 6000, 'arg seasons') && S.seasons.map((x) => x.label).join() === '2026,2025,2024', S.seasons.map((x) => x.label).join());
  check('it opens on the current tournament (the Clausura)', S.tournament === '6' && /Clausura/.test($('#brand-season').textContent), $('#brand-season').textContent);
  check('a tournament picker with Apertura and Clausura', $('#tournament-select')?.querySelectorAll('option').length === 2);
  check('two zone tables of 15 clubs', $('#view').querySelectorAll('.tbl-group').length === 2 && /Zone tables/.test(view()) && /Group A/.test(view()) && /Group B/.test(view()));
  check('the top-8 band covers 16 clubs across both zones', S.table.filter((r) => r.zone === 'top').length === 16);
  check('knockouts are shown as Playoffs, not in the table', /Playoffs/.test(view()) && S.playoffs.length > 0 && S.matches.every((m) => !m.knockout), `${S.playoffs.length} playoff matches`);
  check('the scope count mentions the playoffs separately', /playoff/.test($('.scope-count').textContent), $('.scope-count').textContent);
  check('matchweeks restart in each tournament', Math.max(...S.matches.map((m) => m.matchweek ?? 0)) <= 17, String(Math.max(...S.matches.map((m) => m.matchweek ?? 0))));

  const t = $('#tournament-select'); t.value = '1'; t.dispatch('change');
  check('switching to the Apertura swaps the data', await until(() => S.tournament === '1' && /Apertura/.test($('#brand-season').textContent), 3000, 'tournament'), String(S.tournament));
  check('…and puts the choice in the URL', q().get('tournament') === '1', location.search);
  check('…while the zones follow the tournament', S.groups.length === 2 && $('#view').querySelectorAll('.tbl-group').length === 2);

  { const s2 = $('#season-select'); s2.value = '2024'; s2.dispatch('change'); }
  check('2024 (a single tournament) loads', await until(() => S.season?.year === 2024 && settled(), 8000, '2024'), String(S.season?.year));
  check('…with no tournament picker and a single combined table', !$('#tournament-select') && $('#view').querySelectorAll('.tbl-group').length === 0 && !q().has('tournament'), location.search);
  check('…and no playoffs section', !/Playoffs/.test(view()) && S.playoffs.length === 0);

  { const s2 = $('#season-select'); s2.value = '2025'; s2.dispatch('change'); }
  check('back to a two-tournament season: the picker returns', await until(() => S.season?.year === 2025 && S.tournaments.length === 2 && settled(), 8000, '2025'));
}

console.log('\n▸ language toggle (English ⇄ Spanish)');
{
  const html = dom.document.documentElement;
  const btn = (c) => $(`#lang-toggle button[data-lang="${c}"]`);
  const nav = () => $('#nav').querySelectorAll('a').map((a) => a.textContent).join(' | ');
  const pressed = (c) => btn(c)?.getAttribute('aria-pressed') === 'true';
  check('starts in English with EN pressed', html.lang === 'en' && pressed('en') && !pressed('es'), `${html.lang} en=${pressed('en')} es=${pressed('es')}`);
  check('English nav', /^Overview \| Teams/.test(nav()), nav());
  const seasonBefore = S.season.year, leagueBefore = S.league.slug, tournamentBefore = S.tournament;

  btn('es').click();
  check('switches to Spanish', await until(() => html.lang === 'es' && /^Resumen \| Equipos/.test(nav()), 4000, 'spanish nav'), `${html.lang} ${nav()}`);
  check('the toggle shows ES pressed', pressed('es') && !pressed('en'));
  check('the URL carries lang=es next to the scope', q().get('lang') === 'es' && q().get('league') === leagueBefore, location.search);
  check('the choice is remembered', localStorage.getItem('scoreline:lang') === 'es');
  check('static text follows (search button, nav and toggle labels, footer)', dom.document.querySelectorAll('[data-i18n="Search"]').every((e) => e.textContent === 'Buscar') && $('#nav').getAttribute('aria-label') === 'Secciones' && $('#lang-toggle').getAttribute('aria-label') === 'Idioma' && $('#refresh').getAttribute('title') === 'Actualizar datos' && /Datos: API pública/.test(dom.document.body.textContent), `nav="${$('#nav').getAttribute('aria-label')}" lang="${$('#lang-toggle').getAttribute('aria-label')}" refresh="${$('#refresh').getAttribute('title')}"`);
  check('the scope bar is re-translated', /Toda la temporada|Últimos|\d{1,2} \w+/.test($('.range-btn').textContent) && /partidos/.test($('.scope-count').textContent), $('.scope-count').textContent);
  check('the brand line still names the league and season (not reset to the static tagline)', $('#brand-season').textContent === seasonTitle() && /Liga Profesional/.test($('#brand-season').textContent), $('#brand-season').textContent);
  check('the status line is re-translated', /partidos|en vivo|temporada|actualizado/.test($('#status').textContent), $('#status').textContent);
  check('the page re-rendered in Spanish (no stale English headings)', await until(() => !/Season overview|Zone tables|Top scorers/.test(view()) && view().length > 200, 3000, 're-render'), view().slice(0, 120));
  check('the scope did not change', S.league.slug === leagueBefore && S.season.year === seasonBefore && S.tournament === tournamentBefore);
  check('the document title is localised', /Scoreline/.test(dom.document.title) && !/Overview ·/.test(dom.document.title), dom.document.title);

  // other controls keep working in Spanish, and keep the language in the URL
  { const s2 = $('#season-select'); s2.value = '2026'; s2.dispatch('change'); }
  check('changing season in Spanish keeps lang=es in the URL', await until(() => S.season?.year === 2026 && settled(), 8000, 'season in es') && q().get('lang') === 'es', location.search);
  { $('.range-btn').click(); const p = $('.popover').querySelectorAll('.preset').find((b) => /Últimos 30 días/.test(b.textContent)); p?.click(); }
  check('the date range presets are in Spanish and apply', await until(() => S.range.id === '30d', 3000, 'range in es'), S.range.id);
  { $('.range-btn').click(); const [from, to] = $('.popover').querySelectorAll('.date-in'); from.value = '2000-01-01'; to.value = '2000-01-02'; $('.popover').querySelector('form').dispatch('submit'); }
  check('the empty-range page is Spanish', await until(() => /No hay partidos en este rango de fechas/.test(view()), 3000, 'empty page in es'), view().slice(0, 100));
  { const b = $('#view').querySelectorAll('button').find((x) => /Mostrar toda la temporada/.test(x.textContent)); b?.click(); }
  check('…and its button recovers', await until(() => !S.bounds.active, 3000, 'recover in es'));

  btn('en').click();
  check('switches back to English', await until(() => html.lang === 'en' && /^Overview \| Teams/.test(nav()), 4000, 'english nav'), `${html.lang} ${nav()}`);
  check('…URL and storage follow', q().get('lang') === 'en' && localStorage.getItem('scoreline:lang') === 'en', location.search);
  check('…and the page is English again', await until(() => !/Resumen|Equipos|partidos/.test(view()), 3000, 'english page'), view().slice(0, 100));
}

console.log(failures ? `\n✗ ${failures} check(s) failed` : '\n✓ app-level flows all pass');
process.exit(failures ? 1 : 0);
