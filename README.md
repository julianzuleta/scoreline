# Scoreline — football league dashboard

A single-page dashboard of every match and team in the **Premier League, La Liga, Bundesliga, Serie A and Ligue 1**, season by season: standings, points race, position history, attack-vs-defence, scoreline heatmap, per-team deep dives, a match explorer with a detail drawer, player leaderboards, a results grid, head-to-head comparison, and season records.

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

## Pages

`#/overview` · `#/teams` · `#/team/<id>` · `#/matches` · `#/compare` · `#/players` · `#/grid` · `#/records`.
Press `⌘K` / `Ctrl K` (or `/`) to search teams and matches. Every chart has a **Table** twin. A match drawer opens on top of any page via `?m=<eventId>`.

## Leagues, seasons and date ranges

A scope bar under the header applies to every page:

- **League**: Premier League, La Liga, Bundesliga, Serie A or Ligue 1 (also reachable from the `⌘K` palette). Each league has its own seasons, pinned clubs and cache. League slugs (`eng.1`, `esp.1`, `ger.1`, `ita.1`, `fra.1`) are ESPN's; if one returns nothing the app says so in a banner. The table is banded per league (Champions League / Europe, relegation play-off where the league has one, relegation); the bands are *indicative* typical allocations, not official ones for the season.
- **Season**: the current season loads first. In the background the app probes ESPN backwards (one request per season, using Boxing Day as the sample matchday) and adds every earlier season it finds to the menu, stopping once ESPN has nothing. Finished seasons never change, so they are cached permanently after the first load. Each season shows how much detail ESPN holds for it:
  **Full stats** (scores, team stats, goal/card events), **Partial stats**, or **Scores only**. Pages degrade gracefully: charts that need missing data show an empty state rather than guessing.
- **Dates**: *Whole season*, *Last 7 / 30 / 60 / 90 days* (anchored on the latest finished match, so they also work for past seasons), a month picker, or a custom from/to. The standings, charts, players and records are recomputed for just those matches, so a range is a "mini-table" of that window. In a range, "game n" counts from the start of the range, while matchweek labels stay true to the season.

All three live in the address bar (`?league=esp.1&season=2024&range=m:2024-10`), so a view can be shared or bookmarked. Switching league resets the season and range.

## What the data does and doesn't contain

The table is **derived from results**, not read from an official table: ties are broken by goal difference then goals scored (La Liga and Serie A use head-to-head first), and points deductions or awarded results are not applied. Competitions that share a league's feed (e.g. a relegation play-off) would count as ordinary matches if ESPN includes them there.

The scoreboard gives, per team per match: possession, shots, shots on target, corners, fouls, assists and shot assists; per match: timed goals (scorer, penalty, own goal, header) and cards, attendance, venue and a recap headline. Stats not in the feed (xG, shot locations, per-player minutes) are deliberately not invented. Attendance `0` is treated as "not reported". Own goals are credited to the team that benefits and charged to the other team's player.

"Matchweek" is derived as each side's n-th game (postponed fixtures can shift it).

## Development

```sh
npm test                                   # unit tests (model + stats, incl. real-payload checks)
node tools/make-demo-season.mjs .fixtures/scoreboard.json .fixtures/demo   # synthetic seasons for all five leagues (mixed coverage)
npm run smoke                              # render every view in Node (fake DOM + chart stub)
npm run smoke:charts                       # same, but through the real ECharts (SSR) — needs .fixtures/echarts.min.js
npm run smoke:matrix                       # every demo league × season × several date ranges (add --real-charts for real ECharts)
npm run smoke:app                          # boots the real main.js and drives league/season/range switching, empty ranges and load failures
tools/render-charts.sh                     # macOS: rasterise every chart to PNG (dark card colour) to eyeball them
```

`.fixtures/` is git-ignored. Open the app with `?fixtures=1` to use your saved ESPN payload(s) from `.fixtures/`, or `?fixtures=demo` for the **synthetic** demo leagues and seasons (18- and 20-club tables, with full / partial / scores-only coverage; the league and season menus then list them). Demo data is random and exists only to exercise the UI offline. A copy of ECharts at `.fixtures/echarts.min.js` is used as a local fallback when the CDN is unreachable.

The Node smoke tests check that views build without errors, that charts render without ECharts warnings (`smoke:charts`) and that table twins render. They do **not** check page layout or CSS; for that, open the app in a browser.

Unofficial API: ESPN can change field names or block browser access at any time. Not affiliated with the Premier League or ESPN; club crests belong to their owners.
