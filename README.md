# Scoreline — football league dashboard

A single-page dashboard of every match and team in the **Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Argentina's Liga Profesional, MLS, Liga MX and Colombia's Primera A**, season by season: standings, points race, position history, attack-vs-defence, scoreline heatmap, per-team deep dives, a match explorer with a detail drawer, player leaderboards, a results grid, head-to-head comparison, and season records.

Nothing is hosted in this repo except code. Match data and team crests load **at runtime** from remote sources:

| What | Source |
| --- | --- |
| Fixtures, results, per-team stats, goal/card events | ESPN public scoreboard API (`site.api.espn.com`, unofficial, no key) |
| Lineups, referee, extra stats (match drawer, lazy) | ESPN `summary` endpoint |
| Team crests | ESPN CDN (`a.espncdn.com`) |
| Charts | Apache ECharts 5.6 from jsDelivr |
| Font | Inter from Google Fonts |

## Run it

No build step. ES modules don't load from `file://`, so serve the folder:

```sh
python3 -m http.server 8080      # or: npm start
# open http://localhost:8080
```

The first load fetches one scoreboard per played matchday. Finished matchdays are cached in IndexedDB (they never change), so later loads are near-instant. **Refresh** (top right) re-fetches; while any match is live the app re-polls every minute.

## On a phone

The layout is built to fit down to ~320px wide:

- **Nothing is wider than the screen.** Wide tables (the league table, match log, leaderboards) and the 20×20 results grid scroll sideways **inside their own card**, with a soft shadow on the edge that still has more to show. Cards, grids and the match drawer shrink instead of stretching past the viewport.
- **Controls wrap.** Segmented controls (Overall / Home / Away, sort options…) wrap onto a second line instead of running off-screen. The scope bar becomes two columns (season, dates), the date menu opens as a **bottom sheet**, and the ⌘K search fills the width.
- **Tighter on small screens:** denser table cells (less important columns hidden), one club card per row, two league logos per row on the landing page, a smaller scoreline in the match drawer, charts that drop decoration (corner captions, big radar rings) when they're narrow, and legends that make room for themselves instead of covering the plot.
- **Touch-friendly:** 40px tap targets on touch devices, 16px form fields (so iOS doesn't zoom in), notch/home-bar safe areas. The header scrolls away on phones (it can be three rows tall) instead of staying pinned.

There is no layout engine in the Node tests, so a few CSS rules are pinned by text-level tests (`test/mobile-css.test.js`), and for the real thing there is a **browser audit**: serve the app, switch your browser's devtools to a phone size, paste `tools/layout-audit.cjs` into the console and run `layoutAudit.runAll()`. It reports anything sticking out past the screen, content spilling out of its box and overlapping text, page by page.

## Language (English / Español)

The **EN | ES** switch in the top bar changes the whole interface: every label, chart title and tooltip, table header, banner and the match drawer, plus number and date formats (Spanish uses a decimal comma and "28 nov"). The page re-renders in place, so your league, season, date range, tournament and pinned clubs stay put.

- The first language comes from `?lang=es`, then your last choice (saved in the browser), then the browser's language list; anything else starts in English. The choice is also written to the URL, so a link keeps its language.
- It is a neutral Latin‑American Spanish (*Tabla de posiciones*, *Jornada*, *Zona*, *Fase final*). The word list is in [`js/i18n/es/GLOSSARY.md`](js/i18n/es/GLOSSARY.md); change a term there and in the dictionaries to localise it differently (e.g. Spain's *Clasificación* / *Jornada*).
- Text that comes straight from ESPN stays as ESPN publishes it (match recaps and headlines are English). Names of stages (*Round of 16*, *Quarterfinals*…) and groups are translated by pattern; team, club and player names are never translated.
- **How it works:** the English text is the key. `t('Matchweek {n}', { n })` returns it unchanged in English and looks the Spanish up in `js/i18n/es/*.js` (one file per area) otherwise. A string with no translation falls back to English instead of breaking the page. Static text in `index.html` is marked with `data-i18n`, `data-i18n-aria-label`, `data-i18n-title` or `data-i18n-content`. To add a language, add an entry to `LANGS` and `LOADERS` in `js/i18n.js` and a `js/i18n/<code>/` folder shaped like `es/`.
- **Keeping it complete:** `node tools/i18n-check.mjs` fails on any string in the code that has no Spanish entry, on `{placeholder}` mismatches, on conflicting duplicates and on empty entries (`--strict` also flags unused and untranslated ones). `node tools/node-smoke.mjs --lang=es` renders every page in Spanish and fails on missing keys and on English left on the page. `--dump` prints every string a page shows, for a native speaker to read through.

## Pages

`#/home` (the landing page) · `#/overview` · `#/teams` · `#/team/<id>` · `#/matches` · `#/compare` · `#/players` · `#/grid` · `#/records`.
Press `⌘K` / `Ctrl K` (or `/`) to search teams and matches. Every chart has a **Table** twin. A match drawer opens on top of any page via `?m=<eventId>`.

## Landing page

The **Scoreline** logo (top left) is the home button: it opens `#/home`, a page with one big logo card per league. Pick one to load it and open its overview. Opening the app with no route at all (`http://localhost:8080`) lands here and **loads nothing** until a league is chosen; `?league=ger.1` with no route is a deep link straight into that league's overview. While you're on the landing page, the section menu, scope bar and Refresh button are hidden, since they belong to one league. The league you were viewing is marked *Current*.

The logos are ESPN's own league images (`a.espncdn.com/i/leaguelogos/soccer/500/<id>.png`), loaded at runtime like the club crests, with a monogram if one doesn't load. The ids are in `js/leagues.js` (`logoId`): 23 (Premier League) and 1 (Liga Profesional) were read from saved ESPN payloads; 15, 10, 12, 9 (the other European leagues), 19 (MLS) and 22 (Liga MX) are from memory; Colombia's Primera A has no ESPN id, so it uses an explicit `logoUrl` (Wikimedia's BetPlay-Dimayor SVG). A wrong id shows the wrong logo, so check the landing page and fix `logoId` / `logoUrl` in `js/leagues.js`; a league with neither shows a text monogram.

## Leagues, seasons and date ranges

A scope bar under the header applies to every page:

- **League**: Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Liga Profesional, MLS, Liga MX or Primera A (Colombia), chosen on the **landing page** (see below; also reachable from the `⌘K` palette). There is no league dropdown or league control in the scope bar: the Scoreline logo (top left) takes you back to the landing page, and the current league is named under it (just the league: the season and tournament are in the scope bar and at the top of each page). Each league has its own seasons, pinned clubs and cache. League slugs (`eng.1`, `esp.1`, `ger.1`, `ita.1`, `fra.1`, `arg.1`, `usa.1`, `mex.1`, `col.1`) are ESPN's; if one returns nothing the app says so in a banner. The table is banded per league (Champions League / Europe, relegation play-off where the league has one, relegation); the bands are *indicative* typical allocations, not official ones for the season.
- **Season**: the current season loads first. In the background the app probes ESPN backwards (one request per season, using Boxing Day as the sample matchday) and adds every earlier season it finds to the menu, stopping once ESPN has nothing. Finished seasons never change, so they are cached permanently after the first load. Seasons where ESPN holds less than the full detail (scores, team stats, goal/card events) are flagged in the menu itself, e.g. *2024-25 · partial stats* or *· scores only*. Pages degrade gracefully: charts that need missing data show an empty state rather than guessing.
- **Tournament** (Argentina, Mexico, Colombia): these leagues play two tournaments a season (Argentina: Apertura and Clausura in two zones; Liga MX: Apertura and Clausura, one table, a play-in and the liguilla; Colombia: Apertura and Finalización, one table, then quarter-finals to the final). When a season has several, a Tournament picker appears and the page opens on the latest one that has started; a tournament that hasn't started says so. MLS is a single tournament (the regular season) followed by the MLS Cup Playoffs. See below.
- **Dates**: *Whole season*, *Last 7 / 30 / 60 / 90 days* (anchored on the latest finished match, so they also work for past seasons), a month picker, or a custom from/to. The standings, charts, players and records are recomputed for just those matches, so a range is a "mini-table" of that window. In a range, "game n" counts from the start of the range, while matchweek labels stay true to the season.

All three live in the address bar (`?league=esp.1&season=2024&range=m:2024-10`), so a view can be shared or bookmarked. Switching league resets the season and range.

## Argentina: tournaments, zones and playoffs

ESPN's data for `arg.1` was checked against real payloads (saved in `.fixtures/` for the tests). It lists every season since 2002 with its stages, and each match names its stage, so the app can separate the parts:

- **Seasons** are named by calendar year ("2026"), and the season list comes from one standings request instead of probing dates. Seasons differ a lot in format (2024 was a single tournament; 2013 and before had Inicial/Final with triangulars); the app follows ESPN's own list of stages.
- **League phase → tables and stats.** The matches of the selected tournament's league phase feed every table, chart, player and record on the site, and matchweeks restart in each tournament.
- **Zones.** When ESPN provides them, each zone is ranked on its own (two tables of 15) and the knockout band is the top 8 *per zone*. If it doesn't, all clubs are ranked together and the band widens to 16.
- **Playoffs** (Round of 16 → Final) are kept out of the tables but shown in a Playoffs section on the Overview and in the Matches list (filter: *Stage*).
- Not shown: relegation (decided on a multi-year average), and the official tie-break rules and points deductions (ESPN lists deductions; the table here is derived from results).

## MLS, Liga MX and Colombia

These three reuse the Argentina machinery (below): ESPN's standings payload lists each season's stages, a stage with a table is a tournament, and the knockout stages after it are its playoffs. **Unlike Argentina, none of this has been checked against real ESPN payloads** (no network in the dev sandbox), so the assumptions are listed here and the app degrades gracefully (if ESPN's stage list or zones aren't as expected, you get one combined table and the playoffs are counted in it).

| League | Slug | Model | Table bands (indicative) |
| --- | --- | --- | --- |
| MLS | `usa.1` | calendar-year seasons; one "Regular Season" stage in **two conferences of 15**, each ranked on its own; Wild Card → Round One → Conference Semifinals → Conference Finals → MLS Cup are the playoffs | top 9 of each conference (seeds 8–9 play a Wild Card game) |
| Liga MX | `mex.1` | seasons named "2026-27" (assumed: ESPN keeps Apertura and Clausura in one season); **one table of 18**; Play-in and liguilla after each | top 6 straight to the liguilla, 7th–10th play in; no relegation band (suspended) |
| Primera A | `col.1` | calendar-year seasons; two tournaments (Apertura, Finalización), **one table of 20**, then quarter-finals → final | top 8 reach the playoffs; no relegation band (three-year average) |

To check them against the real feed, run (from your own terminal) and compare with what the app shows:

```sh
for L in usa.1 mex.1 col.1; do curl -s "https://site.api.espn.com/apis/v2/sports/soccer/$L/standings" | python3 -c "import sys,json; d=json.load(sys.stdin); print('$L', [(s['year'], s.get('displayName'), [(t['name'], t.get('hasStandings')) for t in s.get('types', [])]) for s in d.get('seasons', [])[:2]], [c['name'] for c in d.get('children', [])])"; done
```

Things most likely to need adjusting in `js/leagues.js`: Liga MX's `yearModel` (add `yearModel: 'calendar'` if ESPN names each tournament's year separately), the season's stage names (the app only relies on the table/no-table flag and on each match naming its stage), the MLS tie-break (the table breaks ties on goal difference then goals scored; MLS counts wins first), and the logo ids. `tools/make-demo-season.mjs` builds synthetic versions of all three (`PLANS` in that file) for the smoke tests.

## What the data does and doesn't contain

The table is **derived from results**, not read from an official table: ties are broken by goal difference then goals scored (La Liga and Serie A use head-to-head first), and points deductions or awarded results are not applied. Competitions that share a league's feed (e.g. a relegation play-off) would count as ordinary matches if ESPN includes them there.

The scoreboard gives, per team per match: possession, shots, shots on target, corners, fouls, assists and shot assists; per match: timed goals (scorer, penalty, own goal, header) and cards, attendance, venue and a recap headline. Stats not in the feed (xG, shot locations, per-player minutes) are deliberately not invented. Attendance `0` is treated as "not reported". Own goals are credited to the team that benefits and charged to the other team's player.

"Matchweek" is derived as each side's n-th game (postponed fixtures can shift it).

## Development

```sh
npm test                                   # unit tests (model + stats, incl. real-payload checks)
node tools/make-demo-season.mjs .fixtures/scoreboard.json .fixtures/demo   # synthetic seasons for all nine leagues (mixed coverage; Argentina, MLS, Liga MX and Colombia with tournaments, zones/conferences and playoffs)
npm run smoke                              # render every view in Node (fake DOM + chart stub)
npm run smoke:charts                       # same, but through the real ECharts (SSR) — needs .fixtures/echarts.min.js
npm run smoke:matrix                       # every demo league × season × several date ranges (add --real-charts for real ECharts)
npm run smoke:app                          # boots the real main.js (4 ways: a route, no route, ?league= and a typed route) and drives the landing page, league/season/range switching, empty ranges, load failures and the EN ⇄ ES toggle
npm run i18n                               # checks the Spanish dictionary against the code and index.html
node tools/node-smoke.mjs --lang=es        # every page in Spanish (also: tools/smoke-matrix.sh --lang=es); add --dump to read every string
tools/render-charts.sh                     # macOS: rasterise every chart to PNG (dark card colour) to eyeball them
# tools/layout-audit.cjs                   # paste into a browser console at phone width: layoutAudit.run() / .runAll() (see "On a phone")
```

`.fixtures/` is git-ignored. Open the app with `?fixtures=1` to use your saved ESPN payload(s) from `.fixtures/`, or `?fixtures=demo` for the **synthetic** demo leagues and seasons (18- and 20-club tables, with full / partial / scores-only coverage; the league and season menus then list them). Demo data is random and exists only to exercise the UI offline. A copy of ECharts at `.fixtures/echarts.min.js` is used as a local fallback when the CDN is unreachable.

The Node smoke tests check that views build without errors, that charts render without ECharts warnings (`smoke:charts`) and that table twins render. They do **not** check page layout or CSS; for that, open the app in a browser.

Unofficial API: ESPN can change field names or block browser access at any time. Not affiliated with the Premier League or ESPN; club crests belong to their owners.
