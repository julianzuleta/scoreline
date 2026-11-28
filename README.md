# Scoreline — Premier League 2026-27 dashboard

A single-page dashboard of every Premier League match and team this season: standings, points race, position history, attack-vs-defence, scoreline heatmap, per-team deep dives, a match explorer with a detail drawer, player leaderboards, a 20×20 results grid, head-to-head comparison, and season records.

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

## What the data does and doesn't contain

The scoreboard gives, per team per match: possession, shots, shots on target, corners, fouls, assists and shot assists; per match: timed goals (scorer, penalty, own goal, header) and cards, attendance, venue and a recap headline. Stats not in the feed (xG, shot locations, per-player minutes) are deliberately not invented. Attendance `0` is treated as "not reported". Own goals are credited to the team that benefits and charged to the other team's player.

"Matchweek" is derived as each side's n-th game (postponed fixtures can shift it).

## Development

```sh
npm test                                   # unit tests (model + stats, incl. real-payload checks)
node tools/make-demo-season.mjs .fixtures/scoreboard.json .fixtures/demo   # synthetic 13-week season
npm run smoke                              # render every view in Node (fake DOM + chart stub)
npm run smoke:charts                       # same, but through the real ECharts (SSR) — needs .fixtures/echarts.min.js
tools/render-charts.sh                     # macOS: rasterise every chart to PNG (dark card colour) to eyeball them
```

`.fixtures/` is git-ignored. Open the app with `?fixtures=1` to use your saved ESPN payload(s) from `.fixtures/`, or `?fixtures=demo` for the **synthetic** demo season. Demo data is random and exists only to exercise the UI offline. A copy of ECharts at `.fixtures/echarts.min.js` is used as a local fallback when the CDN is unreachable.

The Node smoke tests check that views build without errors, that charts render without ECharts warnings (`smoke:charts`) and that table twins render. They do **not** check page layout or CSS; for that, open the app in a browser.

Unofficial API: ESPN can change field names or block browser access at any time. Not affiliated with the Premier League or ESPN; club crests belong to their owners.
