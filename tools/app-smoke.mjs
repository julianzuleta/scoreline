// DEV TOOL — boots the REAL js/main.js in the fake DOM against the demo leagues and drives it like a user:
// switch league, switch season, change the date range, hit an empty range, recover from a load failure.
// Checks the orchestration in main.js (state, URL, brand, banners, re-rendering) that the per-view smoke
// test (node-smoke.mjs) can't see. It does NOT check layout or visuals.
//
//   node tools/app-smoke.mjs                    # opens #/overview directly and drives everything
//   node tools/app-smoke.mjs --boot=landing     # opens with no route: the landing page, nothing loads until a league is chosen
//   node tools/app-smoke.mjs --boot=deeplink    # …?league=ger.1 with no route opens that league's overview
//   node tools/app-smoke.mjs --boot=typed       # on the landing page, #/overview is typed in before any league was chosen

import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { installFakeDom } from './fake-dom.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const boot = (process.argv.find((a) => a.startsWith('--boot=')) ?? '--boot=app').slice(7);
const dom = installFakeDom({ search: boot === 'deeplink' ? '?fixtures=demo&league=ger.1' : '?fixtures=demo', hash: boot === 'app' ? '#/overview' : '' });
const imp = (p) => import(pathToFileURL(join(root, p)).href);

// A fetch that serves .fixtures/ from disk and can be told to fail for one league.
const failing = new Set();
const fetched = []; // every URL requested, to prove what did (not) load
globalThis.fetch = async (url) => {
  const u = String(url);
  fetched.push(u);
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
const body = dom.document.body;
const onLanding = () => body.getAttribute('data-page') === 'home' && !!$('#view').querySelector('.league-grid');
/** the league's overview is on screen (not the landing page) */
const landed = (slug) => S.league.slug === slug && location.hash === '#/overview' && !onLanding() && new RegExp(S.league.name).test($('#view').textContent) && settled();
const cardOf = (slug) => $(`#view a[data-league="${slug}"]`);
/** Pick a league the way a visitor does: open the landing page and click its card. */
const pickFromHome = async (slug) => { location.hash = '#/home'; await until(onLanding, 3000, 'landing page'); cardOf(slug).click(); };
/** …or through the command palette (Ctrl K): type a query and click the entry whose label contains `label`. */
const viaPalette = (query, label) => {
  $('#open-palette').click();
  const input = $('#palette-root input'); if (!input) return false;
  input.value = query; input.dispatch('input');
  const li = $('#palette-root').querySelectorAll('li').find((l) => l.textContent.includes(label));
  li?.click();
  return !!li;
};

if (boot !== 'app') {
  console.log(`▸ boot with no route (${boot})`);
  await imp('js/main.js');
  const finish = () => { console.log(failures ? `\n✗ ${failures} check(s) failed` : '\n✓ app-level flows all pass'); process.exit(failures ? 1 : 0); };

  if (boot === 'deeplink') {
    check('?league=ger.1 with no route opens that league’s overview', await until(() => S.league.slug === 'ger.1' && location.hash === '#/overview' && !onLanding() && /Bundesliga/.test(view()) && settled(), 8000, 'deep link'), `${S.league.slug} ${location.hash}`);
    check('the scope bar is there, and the brand line names the league', /Bundesliga/.test($('#brand-season').textContent) && !!$('#season-select'), $('#brand-season').textContent);
    check('and the landing page was never shown', !body.getAttribute('data-page'));
    finish();
  }

  if (boot === 'typed') {
    check('starts on the landing page', await until(onLanding, 3000, 'landing'));
    location.hash = '#/overview'; // typed in (or back/forward) before any league was chosen: there is nothing to show, so the default league loads
    check('…the default league loads instead of a skeleton that never ends', await until(() => S.league.slug === 'eng.1' && S.full.matches.length > 0 && !onLanding() && /Premier League/.test(view()) && settled(), 8000, 'typed overview'), `${S.league.slug} ${location.hash} ${view().slice(0, 60)}`);
    check('the scope bar is mounted, and the brand line names the league', !!$('#season-select') && /Premier League/.test($('#brand-season').textContent), $('#brand-season').textContent);
    finish();
  }

  // boot === 'landing': no route at all
  check('shows the landing page with all nine leagues', await until(() => onLanding() && $('#view').querySelectorAll('a.league-card').length === 9, 4000, 'landing'));
  await new Promise((r) => setTimeout(r, 300)); // give a stray load the chance to start
  check('nothing was requested: no league is loaded until one is chosen', fetched.length === 0 && S.full.matches.length === 0, `${fetched.length} requests, first: ${fetched[0]}`);
  check('the brand line is the tagline', $('#brand-season').textContent === 'Football dashboard', $('#brand-season').textContent);
  check('no scope bar yet', !$('#season-select'));
  check('no card claims to be current', !$('#view').querySelector('[aria-current="true"]'));
  check('the page title says Leagues', /^Leagues/.test(dom.document.title), dom.document.title);

  cardOf('eng.1').click(); // the default league must still load: nothing is loaded yet, even though it is the "current" one in the store
  check('the Premier League loads and opens its overview', await until(() => landed('eng.1'), 8000, 'eng.1'), `${S.league.slug} ${location.hash} ${fetched.length} requests`);
  check('the landing page flag is cleared and the scope bar appears', !body.getAttribute('data-page') && /Premier League/.test($('#brand-season').textContent) && !!$('#season-select'), $('#brand-season').textContent);
  check('the URL is just the route (default league, no params)', !q().has('league') && location.hash === '#/overview', location.search);
  check('the back button’s target — the landing page — still works, with this league marked', await (async () => { location.hash = '#/home'; return until(() => onLanding() && cardOf('eng.1').getAttribute('aria-current') === 'true', 3000, 'back home'); })());

  await pickFromHome('arg.1');
  check('another league loads from the landing page', await until(() => landed('arg.1'), 8000, 'arg.1'), `${S.league.slug} ${location.hash}`);
  check('?league= is written for it', q().get('league') === 'arg.1', location.search);
  finish();
}

console.log('▸ boot');
await imp('js/main.js');
check('first load renders the overview', await until(() => S.full.matches.length > 0 && $('#view').querySelector('.page'), 8000, 'first render'));
check('the brand line names just the league, with no season', $('#brand-season').textContent === 'Premier League', $('#brand-season').textContent);
check('URL has no league/season params for the defaults', !q().has('league') && !q().has('season'), location.search);
check('scope bar mounted with no league control (the home logo is how you change league); the brand line names the league', !!$('#season-select') && !$('#league-chip') && !$('#league-select') && !/League|Liga\b/.test($('#scope-root').textContent.replace(/Premier League|La Liga|Liga Profesional/g, '')) && /Premier League/.test($('#brand-season').textContent), $('#scope-root').textContent.slice(0, 80));
check('the landing page is not showing', !body.getAttribute('data-page'));
check('season menu fills in as earlier seasons are found', await until(() => S.seasons.length >= 4, 6000, 'season discovery'), `found ${S.seasons.map((s) => s.label).join(', ')}`);
const pinsEng = JSON.stringify(S.table.slice(0, 3).map((r) => r.teamId));

console.log('\n▸ switch league → Bundesliga (18 clubs)');
location.hash = '#/team/363'; await until(() => true, 60); // sit on a Premier League club page
await pickFromHome('ger.1');
check('league changes', await until(() => landed('ger.1'), 6000, 'league switch'), `${S.league.slug} ${location.hash}`);
check('brand follows', $('#brand-season').textContent === 'Bundesliga', $('#brand-season').textContent);
check('URL carries the league', q().get('league') === 'ger.1', location.search);
check('lands on the overview (a Premier League club id means nothing here)', location.hash === '#/overview', location.hash);
check('the page shows the Bundesliga', /Bundesliga/.test(view()), view().slice(0, 80));
check('18 clubs, with a play-off band in the table', S.table.length === 18 && S.table.some((r) => r.zone === 'playoff'));
check('the brand line names the new league', /Bundesliga/.test($('#brand-season').textContent), $('#brand-season').textContent);
check('the landing page is left behind (menu and scope bar are back)', !body.getAttribute('data-page') && !!$('#season-select'));
check('season menu is rebuilt for this league', await until(() => S.seasons.length === 2 && S.seasons.every((s) => s.label), 6000, 'bundesliga seasons'), S.seasons.map((s) => s.label).join(','));
check('pins are seeded for this league (top clubs of the Bundesliga)', JSON.stringify(S.table.slice(0, 3).map((r) => r.teamId)) !== pinsEng);

console.log('\n▸ the landing page (home button)');
location.hash = '#/home';
check('the home route shows nine leagues', await until(onLanding, 3000, 'landing'), view().slice(0, 80));
check('the loaded league is marked current, the others are not', cardOf('ger.1').getAttribute('aria-current') === 'true' && ['eng.1', 'esp.1', 'ita.1', 'fra.1', 'arg.1', 'usa.1', 'mex.1', 'col.1'].every((l) => cardOf(l).getAttribute('aria-current') !== 'true'));
check('the brand line is the tagline there, not a season', $('#brand-season').textContent === 'Football dashboard', $('#brand-season').textContent);
{ const n = fetched.length; cardOf('ger.1').click(); await until(() => location.hash === '#/overview', 3000, 'overview'); await new Promise((r) => setTimeout(r, 100));
  check('choosing the league that is already loaded just opens its overview (no reload)', location.hash === '#/overview' && fetched.length === n && !body.getAttribute('data-page') && /Bundesliga/.test($('#brand-season').textContent), `fetches +${fetched.length - n}, ${location.hash}`); }
check('the overview is back with its brand line', !!$('#view').querySelector('.page') && !onLanding());

console.log('\n▸ switch season → 2025-26 (partial stats)');
{ const sel = $('#season-select'); sel.value = '2025'; sel.dispatch('change'); }
check('season changes', await until(() => S.season?.year === 2025 && settled(), 6000, 'season switch'), String(S.season?.year));
check('URL carries league and season', q().get('league') === 'ger.1' && q().get('season') === '2025', location.search);
check('no coverage badge in the scope bar', !$('.badge.cov') && !$('.covdot'));
check('a season with gaps is still flagged, in the season menu', /2025-26 · partial stats/.test($('#season-select').querySelectorAll('option').map((o) => o.textContent.trim()).join('|')), $('#season-select').querySelectorAll('option').map((o) => o.textContent.trim()).join('|'));
check('page re-rendered for the new season (the brand line stays the league name)', /2025-26/.test(view()) && $('#brand-season').textContent === 'Bundesliga', `${$('#brand-season').textContent} | ${view().slice(0, 60)}`);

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
check('the command palette offers the other leagues', viaPalette('liga', 'Switch to La Liga'));
check('La Liga loads on its current season with the whole-season range', await until(() => S.league.slug === 'esp.1' && settled(), 6000, 'esp'), S.league.slug);
check('…at its latest season, not the old one', S.season.year === 2026 && !S.bounds.active, `${S.season.year} ${S.range.id}`);
check('20 clubs', S.table.length === 20);

console.log('\n▸ a failed load keeps the previous league on screen');
failing.add('/ita.1/');
const before = S.league.slug;
viaPalette('serie', 'Switch to Serie A');
check('error banner is shown', await until(() => /Couldn.t load/.test($('#banner-root').textContent), 6000, 'error banner'), $('#banner-root').textContent);
check('still on the previous league', S.league.slug === before, S.league.slug);
check('the old page is still there', /La Liga/.test($('#brand-season').textContent) && !!$('#view').querySelector('.page') && !onLanding());
await pickFromHome('ita.1');
check('from the landing page the failure keeps you on the landing page', await until(() => /Couldn.t load/.test($('#banner-root').textContent) && !cardOf('ita.1')?.classList.contains('loading') && location.hash === '#/home', 6000, 'failure on the landing page'), `${location.hash} ${$('#banner-root').textContent}`);
check('…with the league unchanged and all nine cards usable again', S.league.slug === before && onLanding() && !$('#view').querySelector('.busy'), S.league.slug);
failing.delete('/ita.1/');
cardOf('ita.1').click();
check('and it works once the network is back', await until(() => landed('ita.1') && !/Couldn.t load/.test($('#banner-root').textContent), 6000, 'retry'), `${S.league.slug} ${location.hash}`);
check('Serie A: 20 clubs, scores-only previous season is offered', S.table.length === 20 && await until(() => S.seasons.some((s) => s.year === 2025), 6000, 'ita seasons'));

console.log('\n▸ Argentina: tournaments, zones and playoffs');
{
  await pickFromHome('arg.1');
  check('Liga Profesional loads', await until(() => landed('arg.1'), 8000, 'arg'), `${S.league.slug} ${location.hash}`);
  check('seasons are named by calendar year', await until(() => S.seasons.length === 3, 6000, 'arg seasons') && S.seasons.map((x) => x.label).join() === '2026,2025,2024', S.seasons.map((x) => x.label).join());
  check('it opens on the current tournament (the Clausura)', S.tournament === '6' && /Clausura/.test(view()) && $('#brand-season').textContent === 'Liga Profesional', `${$('#brand-season').textContent} | ${view().slice(0, 60)}`);
  check('a tournament picker with Apertura and Clausura', $('#tournament-select')?.querySelectorAll('option').length === 2);
  check('two zone tables of 15 clubs', $('#view').querySelectorAll('.tbl-group').length === 2 && /Zone tables/.test(view()) && /Group A/.test(view()) && /Group B/.test(view()));
  check('the top-8 band covers 16 clubs across both zones', S.table.filter((r) => r.zone === 'top').length === 16);
  check('knockouts are shown as Playoffs, not in the table', /Playoffs/.test(view()) && S.playoffs.length > 0 && S.matches.every((m) => !m.knockout), `${S.playoffs.length} playoff matches`);
  check('the scope count mentions the playoffs separately', /playoff/.test($('.scope-count').textContent), $('.scope-count').textContent);
  check('matchweeks restart in each tournament', Math.max(...S.matches.map((m) => m.matchweek ?? 0)) <= 17, String(Math.max(...S.matches.map((m) => m.matchweek ?? 0))));

  const t = $('#tournament-select'); t.value = '1'; t.dispatch('change');
  check('switching to the Apertura swaps the data', await until(() => S.tournament === '1' && /Apertura/.test(view()) && $('#brand-season').textContent === 'Liga Profesional', 3000, 'tournament'), String(S.tournament));
  check('…and puts the choice in the URL', q().get('tournament') === '1', location.search);
  check('…while the zones follow the tournament', S.groups.length === 2 && $('#view').querySelectorAll('.tbl-group').length === 2);

  { const s2 = $('#season-select'); s2.value = '2024'; s2.dispatch('change'); }
  check('2024 (a single tournament) loads', await until(() => S.season?.year === 2024 && settled(), 8000, '2024'), String(S.season?.year));
  check('…with no tournament picker and a single combined table', !$('#tournament-select') && $('#view').querySelectorAll('.tbl-group').length === 0 && !q().has('tournament'), location.search);
  check('…and no playoffs section', !/Playoffs/.test(view()) && S.playoffs.length === 0);

  { const s2 = $('#season-select'); s2.value = '2025'; s2.dispatch('change'); }
  check('back to a two-tournament season: the picker returns', await until(() => S.season?.year === 2025 && S.tournaments.length === 2 && settled(), 8000, '2025'));
}

console.log('\n▸ MLS, Liga MX and Colombia');
{
  const zone = (z) => S.table.filter((r) => r.zone === z).length;
  const picker = () => $('#tournament-select');
  const choose = async (id) => { // pick a tournament and wait until the page for it is on screen (its name is in the page's heading)
    const t = picker(); t.value = id; t.dispatch('change');
    const name = S.tournaments.find((x) => x.id === id)?.name ?? id;
    return until(() => S.tournament === id && view().includes(name) && settled(), 3000, `tournament ${id}`);
  };

  await pickFromHome('usa.1');
  check('MLS loads, with calendar-year seasons', await until(() => landed('usa.1') && S.seasons.length === 2, 8000, 'usa') && S.seasons.map((x) => x.label).join() === '2026,2025', `${S.league.slug} ${S.seasons.map((x) => x.label).join()}`);
  check('MLS: two conference tables of 15 under a "Conference tables" heading', S.groups.length === 2 && S.groups.every((g) => g.teamIds.length === 15) && $('#view').querySelectorAll('.tbl-group').length === 2 && /Eastern Conference/.test(view()) && /Western Conference/.test(view()) && /Conference tables/.test(view()), S.groups.map((g) => `${g.name} ${g.teamIds.length}`).join(' / '));
  check('MLS: the nine best of each conference are in the playoff band', zone('top') === 18, String(zone('top')));
  check('MLS: one tournament, so no tournament picker', S.tournaments.length === 1 && !picker());
  check('MLS: the playoffs are kept out of the table and listed apart', S.playoffs.length > 0 && S.matches.every((m) => !m.knockout) && /Playoffs/.test(view()) && /Conference Semifinals/.test(view()), `${S.playoffs.length} playoff matches`);

  await pickFromHome('mex.1');
  check('Liga MX loads on its current season ("2026-27")', await until(() => landed('mex.1') && S.season?.label === '2026-27', 8000, 'mex'), `${S.league.slug} ${S.season?.label}`);
  check('Liga MX: Apertura and Clausura in the tournament picker', picker()?.querySelectorAll('option').map((o) => o.textContent).join() === 'Apertura,Clausura', picker()?.querySelectorAll('option').map((o) => o.textContent).join());
  await choose('1');
  check('Liga MX Apertura: one table of 18 (no zones) with a Liguilla band (top 6) and a Play-in band (7th–10th)', S.groups.length === 0 && S.table.length === 18 && zone('top') === 6 && zone('europe') === 4 && /Liguilla/.test(view()) && /Play-in/.test(view()), `top ${zone('top')} europe ${zone('europe')}`);
  check('Liga MX Apertura: liguilla matches are listed apart from the table', S.playoffs.length > 0 && /Playoffs/.test(view()) && S.matches.length === 17 * 9, `${S.playoffs.length} playoff matches, ${S.matches.length} league matches`);
  await choose('6');
  check('a tournament that has not started says so (and offers no useless "show the whole season" button)', await until(() => /No matches yet/.test(view()), 3000, 'not started') && !$('#view').querySelectorAll('button').some((b) => /whole season/i.test(b.textContent)), view().slice(0, 120));
  await choose('1');

  await pickFromHome('col.1');
  check('Primera A loads on its current tournament (Finalización) of a calendar-year season', await until(() => landed('col.1') && S.seasons.length === 2, 8000, 'col') && S.seasons.map((x) => x.label).join() === '2026,2025' && S.tournament === '5', `${S.seasons.map((x) => x.label).join()} tournament ${S.tournament}`);
  check('Primera A: Apertura and Finalización in the picker', picker()?.querySelectorAll('option').map((o) => o.textContent).join() === 'Apertura,Finalización', picker()?.querySelectorAll('option').map((o) => o.textContent).join());
  check('Primera A: one table of 20 with the top eight marked as playoff places', S.groups.length === 0 && S.table.length === 20 && zone('top') === 8 && /Playoff places/.test(view()), `top ${zone('top')}`);
  check('Primera A Finalización: no knockouts yet', S.playoffs.length === 0 && !/Playoffs/.test(view()));
  await choose('1');
  check('Primera A Apertura: finished, with its quarter-finals, semi-finals and final', S.playoffs.length > 0 && /Quarterfinals/.test(view()) && /Final/.test(view()), `${S.playoffs.length} playoff matches`);
  check('…and the season title names the tournament', /Primera A 2026 · Apertura/.test(view()), view().slice(0, 80));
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
  check('the brand line still names the league (not reset to the static tagline)', $('#brand-season').textContent === S.league.name, $('#brand-season').textContent);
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

  location.hash = '#/home';
  check('the landing page is in Spanish', await until(() => onLanding() && /Elige una liga/.test(view()) && /Inglaterra · 20 equipos/.test(view()), 3000, 'landing in es'), view().slice(0, 140));
  check('…with the brand line translated', $('#brand-season').textContent === 'Panel de fútbol', $('#brand-season').textContent);
  btn('en').click();
  check('switching language on the landing page re-renders it in place', await until(() => onLanding() && /Choose a league/.test(view()) && /England · 20 clubs/.test(view()), 3000, 'landing back in en'), view().slice(0, 140));
  btn('es').click();
  await until(() => /Elige una liga/.test(view()), 3000, 'landing es again');
  btn('en').click();
  await until(() => /Choose a league/.test(view()), 3000, 'landing en again');
  location.hash = '#/overview';
  await until(() => !onLanding() && !!$('#view').querySelector('.page'), 3000, 'overview again');
  btn('en').click();
  check('switches back to English', await until(() => html.lang === 'en' && /^Overview \| Teams/.test(nav()), 4000, 'english nav'), `${html.lang} ${nav()}`);
  check('…URL and storage follow', q().get('lang') === 'en' && localStorage.getItem('scoreline:lang') === 'en', location.search);
  check('…and the page is English again', await until(() => !/Resumen|Equipos|partidos/.test(view()), 3000, 'english page'), view().slice(0, 100));
}

console.log(failures ? `\n✗ ${failures} check(s) failed` : '\n✓ app-level flows all pass');
process.exit(failures ? 1 : 0);
