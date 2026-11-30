// i18n core and dictionary integrity. DOM-free: the language is switched with initLang()/setLang() (no document present).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { COVERAGE, RANGE_PRESETS } from '../js/scope.js';
import { STREAKS, RADAR_METRICS } from '../js/stats.js';
import { LEAGUES } from '../js/leagues.js';
import es from '../js/i18n/es/index.js';
import { t, tn, ordinal, fmtNum, locale, detectLang, initLang, setLang, onLang, getLang, stageLabel, groupLabel, positionLabel, missing, LANGS } from '../js/i18n.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('English is the identity: the key is the text, placeholders are filled', async () => {
  await initLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(t('Matchweek {n}', { n: 7 }), 'Matchweek 7');
  assert.equal(t('No placeholders here'), 'No placeholders here');
  assert.equal(t('{a} and {b}', { a: 1 }), '1 and {b}', 'a missing param leaves the placeholder visible instead of printing "undefined"');
  assert.equal(t('{n} pts', { n: 0 }), '0 pts', '0 is a value, not a missing param');
  assert.equal(tn(1, '{n} match', '{n} matches'), '1 match');
  assert.equal(tn(0, '{n} match', '{n} matches'), '0 matches');
  assert.equal(tn(2, '{n} match', '{n} matches'), '2 matches');
  assert.equal(missing.size, 0, 'English never records missing keys');
});

test('ordinals follow the language', async () => {
  await initLang('en');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
  await initLang('es');
  assert.deepEqual([1, 2, 11, 20].map(ordinal), ['1.º', '2.º', '11.º', '20.º']);
  await initLang('en');
});

test('numbers use the active locale (decimal comma in Spanish)', async () => {
  await initLang('en');
  assert.equal(locale(), 'en-GB');
  assert.equal(fmtNum(2.5, 1), '2.5');
  assert.equal(fmtNum(2, 2), '2.00');
  await initLang('es');
  assert.equal(locale(), 'es');
  assert.equal(fmtNum(2.5, 1), '2,5');
  assert.equal(fmtNum(0.333, 2), '0,33');
  await initLang('en');
});

test('Spanish: translated, placeholders filled, and unknown keys fall back to English and are recorded', async () => {
  await initLang('es');
  missing.clear();
  assert.equal(t('Show more'), 'Ver más');
  assert.equal(t('Showing {shown} of {total}', { shown: 20, total: 91 }), 'Mostrando 20 de 91');
  assert.equal(tn(1, '{n} match', '{n} matches'), '1 partido');
  assert.equal(tn(3, '{n} match', '{n} matches'), '3 partidos');
  assert.equal(missing.size, 0);
  assert.equal(t('A sentence nobody has translated {n}', { n: 3 }), 'A sentence nobody has translated 3');
  assert.deepEqual([...missing], ['A sentence nobody has translated {n}']);
  missing.clear();
  await initLang('en');
});

test('stage and group names that ESPN supplies in English are translated by pattern', async () => {
  await initLang('en');
  assert.equal(stageLabel('Clausura - Round of 16'), 'Clausura - Round of 16');
  assert.equal(groupLabel('Group A', 'arg.1'), 'Group A');
  await initLang('es');
  assert.equal(stageLabel('Clausura - Round of 16'), 'Clausura - Octavos de final');
  assert.equal(stageLabel('Torneo Apertura - Quarterfinals'), 'Torneo Apertura - Cuartos de final');
  assert.equal(stageLabel('Clausura - Semifinals'), 'Clausura - Semifinales');
  assert.equal(stageLabel('Clausura - Final'), 'Clausura - Final');
  assert.equal(stageLabel('Playoffs'), 'Fase final');
  assert.equal(stageLabel(undefined), '');
  assert.equal(groupLabel('Group A', 'arg.1'), 'Zona A', 'Argentina calls them zonas');
  assert.equal(groupLabel('Group B', 'eng.1'), 'Grupo B');
  assert.equal(groupLabel('Zona 3', 'arg.1'), 'Zona 3', 'only the English word is replaced');
  assert.equal(groupLabel('Eastern Conference', 'usa.1'), 'Conferencia Este');
  assert.equal(groupLabel('Western Conference', 'usa.1'), 'Conferencia Oeste');
  assert.equal(stageLabel('Conference Semifinals'), 'Semifinales de conferencia', 'the long phrase wins over the plain "Semifinals" rule');
  assert.equal(stageLabel('Conference Finals'), 'Finales de conferencia');
  assert.equal(stageLabel('MLS Cup'), 'Copa MLS');
  assert.equal(stageLabel('Wild Card'), 'Comodín');
  assert.equal(stageLabel('Round One'), 'Primera ronda');
  assert.equal(stageLabel('Apertura - Play-in'), 'Apertura - Repechaje');
  assert.equal(stageLabel('Finalización - Quarterfinals'), 'Finalización - Cuartos de final');
  assert.equal(stageLabel('Regular Season'), 'Temporada regular');
  await initLang('en');
});

test('setLang notifies subscribers once, ignores unknown or unchanged languages, and loads the dictionary on demand', async () => {
  await initLang('en');
  const seen = [];
  const off = onLang((l) => seen.push(l));
  await setLang('es', { persist: false });
  assert.equal(getLang(), 'es');
  await setLang('es', { persist: false });
  await setLang('fr', { persist: false });
  assert.equal(getLang(), 'es');
  await setLang('en', { persist: false });
  assert.deepEqual(seen, ['es', 'en']);
  off();
  await setLang('es', { persist: false });
  assert.deepEqual(seen, ['es', 'en'], 'an unsubscribed listener is not called');
  await initLang('en');
});

test('detectLang: ?lang= beats the saved choice, which beats the browser language', () => {
  assert.equal(detectLang('?lang=es', 'en', ['en-US']), 'es');
  assert.equal(detectLang('?lang=en', 'es', ['es-AR']), 'en');
  assert.equal(detectLang('', 'es', ['en-US']), 'es');
  assert.equal(detectLang('', null, ['es-AR', 'en']), 'es');
  assert.equal(detectLang('', null, ['pt-BR', 'es-MX']), 'es', 'the first supported language in the browser list wins');
  assert.equal(detectLang('', null, ['en-GB']), 'en');
  assert.equal(detectLang('', null, ['fr-FR']), 'en', 'unsupported languages fall back to English');
  assert.equal(detectLang('?lang=xx', 'zz', []), 'en', 'garbage is ignored');
  assert.equal(detectLang('?league=arg.1&lang=es&season=2025', null, []), 'es', 'works next to the other scope params');
  assert.equal(detectLang('', null, undefined), 'en');
});

test('LANGS lists English and Spanish, each with a locale', () => {
  assert.deepEqual(LANGS.map((l) => l.code), ['en', 'es']);
  assert.ok(LANGS.every((l) => l.name && l.short && l.locale));
});

test('the Spanish dictionary is complete and consistent with the code (tools/i18n-check.mjs)', () => {
  const r = spawnSync(process.execPath, [join(root, 'tools/i18n-check.mjs'), '--all'], { encoding: 'utf8' });
  assert.equal(r.status, 0, `i18n-check failed:\n${r.stdout}\n${r.stderr}`);
});

test('index.html has a two-language toggle wired to the same codes as LANGS', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const group = html.match(/<div[^>]*id="lang-toggle"[\s\S]*?<\/div>/)?.[0] ?? '';
  assert.ok(group, 'no #lang-toggle in index.html');
  assert.deepEqual([...group.matchAll(/data-lang="(\w+)"/g)].map((m) => m[1]), LANGS.map((l) => l.code));
  assert.match(group, /aria-label="Language"/);
  assert.match(html, /<html lang="en"/);
});

test('labels held in data tables (looked up at runtime, so the static check can’t see them) all have a Spanish translation', () => {
  const labels = [
    ...Object.values(COVERAGE).flatMap((c) => [c.label, c.hint]),
    ...RANGE_PRESETS.map((p) => p.label),
    ...Object.values(STREAKS).map((d) => d.label),
    ...RADAR_METRICS.map((m) => m.label),
    ...Object.values(LEAGUES).flatMap((l) => Object.values(l.zoneLabels ?? {})),
    ...Object.values(LEAGUES).map((l) => l.country), // the landing page shows t(country)
    'Overview', 'Teams', 'Team', 'Matches', 'Compare', 'Players', 'Results grid', 'Records', // main.js ROUTES
    'Page', 'Team', 'League', // command-palette kinds
  ];
  const absent = [...new Set(labels)].filter((k) => !(k in es));
  assert.deepEqual(absent, []);
});

test('a language whose dictionary fails to load leaves the app usable in the current language', async () => {
  await initLang('en');
  // an unsupported code is rejected up front …
  assert.equal(await setLang('fr', { persist: false }), 'en');
  // … and initLang never throws, whatever it is given (a bad code falls back to English)
  assert.equal(await initLang('fr'), 'en');
  assert.equal(t('Show more'), 'Show more');
});

test('lineup positions: ESPN codes become Spanish abbreviations, sides included, unknown codes pass through', async () => {
  await initLang('en');
  assert.equal(positionLabel('CD-L'), 'CD-L', 'English shows ESPN’s code untouched');
  assert.equal(positionLabel(undefined), '');
  await initLang('es');
  missing.clear();
  const want = { G: 'ARQ', RB: 'LD', LB: 'LI', 'CD-R': 'DFC-D', 'CD-L': 'DFC-I', CD: 'DFC', DM: 'MCD', CM: 'MC', 'CM-L': 'MC-I', 'CM-R': 'MC-D', AM: 'MO', 'AM-R': 'MO-D', LM: 'MI', RM: 'MD', LW: 'EI', RW: 'ED', CF: 'DC', 'CF-L': 'DC-I', F: 'DEL', SW: 'LIB', LWB: 'CAI', RWB: 'CAD', SUB: 'SUP' };
  for (const [code, es] of Object.entries(want)) assert.equal(positionLabel(code), es, code);
  assert.equal(positionLabel('XYZ'), 'XYZ', 'a code we have no entry for is shown as ESPN sent it');
  assert.equal(positionLabel('CD-X'), 'CD-X', 'an unknown side suffix keeps the whole code rather than half-translating it');
  assert.equal(positionLabel(undefined), '');
  assert.equal(positionLabel(''), '');
  assert.equal(missing.size, 0, 'position codes are data: unknown ones are not recorded as missing UI strings');
  await initLang('en');
});
