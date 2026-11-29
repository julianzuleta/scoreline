// Season overview: hero + KPI tiles, league table (scope filter), pin-aware race charts,
// attack/defence scatter, distributions, discipline, latest results and next fixtures.
import { h, fmt, crest, teamLink, formPills, pageHead, tile, segmented, segBar, empty } from '../ui.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tip, tipHtml, barStyle, lineStyle } from '../charts.js';
import { dataTable } from '../components/table.js';
import { pinBar } from '../components/pinbar.js';
import { S, memo, team, finished, upcoming, seasonTitle, period } from '../state.js';
import { zoneBands, ZONE_COLOR } from '../leagues.js';
import {
  standings, positionHistory, cumulative, scorelineMatrix, goalsPerMatchHistogram,
  leagueGoalBuckets, matchweekTrend, byMatchweek, BUCKETS,
} from '../stats.js';
import { openMatch, href, setQuery } from '../router.js';
import { getPins } from '../pins.js';

/* ───────── small helpers ───────── */
const sum = (a, f = (x) => x) => a.reduce((s, x) => s + (f(x) ?? 0), 0);
const one = (ps) => [].concat(ps)[0];
const ratio = (a, b) => (b ? a / b : null);
const SHADOW = { type: 'shadow', shadowStyle: { color: 'rgba(137,135,129,.10)' } };
/** [key, label, align?, cell?] → table columns for the table-view twins */
const cols = (...specs) => specs.map(([key, label, align = 'r', cell]) => ({ key, label, align, cell }));
const livePins = () => getPins().filter((p) => S.games.has(p.id));
const muted = { fontSize: '12.5px', fontWeight: 500 };

/* ───────── memoised derived data ───────── */
const maxGames = () => memo('ov:maxGames', () => Math.max(0, ...[...S.games.values()].map((g) => g.length)));
const cumPts = () => memo('ov:cumPts', () => [...S.games].map(([id, games]) => ({ id, name: team(id).short, data: cumulative(games, (g) => g.pts) })));
const posHist = () => memo('ov:pos', () => positionHistory(S.games, S.teams));
const posEntries = () => memo('ov:posEntries', () => [...posHist().byTeam].map(([id, v]) => ({ id, name: team(id).short, data: v.rank, points: v.points })));
const teamsHeight = () => Math.max(380, S.games.size * 28 + 70);

/* ───────── pin-aware line charts (points race, position) ───────── */

/** Grey context lines for everyone + coloured lines for pinned teams (colour = pin slot). */
function pinnedLines(t, entries, pins, endLabels, showSymbols, span = 1) {
  const pinIds = new Set(pins.map((p) => p.id));
  const byId = new Map(entries.map((e) => [e.id, e]));
  // End labels are dropped for any pinned team whose last value sits too close to another pinned team's
  // (labels would overprint, and nudging them apart detaches them from their lines). Legend + tooltip cover them.
  const lastOf = (e) => { for (let i = e.data.length - 1; i >= 0; i--) if (e.data[i] != null) return e.data[i]; return null; };
  const pinnedEntries = pins.map((p) => byId.get(p.id)).filter(Boolean);
  const collides = (e) => pinnedEntries.some((o) => o.id !== e.id && lastOf(o) != null && lastOf(e) != null && Math.abs(lastOf(o) - lastOf(e)) < span * 0.06);
  const context = entries.filter((e) => !pinIds.has(e.id)).map((e) => ({
    id: e.id, name: e.name, type: 'line', data: e.data, symbol: 'none', silent: true, z: 1,
    lineStyle: { width: 1.5, color: t.text3, opacity: 0.32 }, itemStyle: { color: t.text3 }, emphasis: { disabled: true },
  }));
  const pinned = pins.map((p) => {
    const e = byId.get(p.id);
    if (!e) return null;
    const color = t.series[p.slot % t.series.length];
    return {
      id: e.id, name: e.name, type: 'line', data: e.data, z: 3, ...lineStyle(t, color),
      showSymbol: showSymbols, emphasis: { focus: 'series' },
      endLabel: endLabels && !collides(e) ? { show: true, formatter: '{a}', color: t.text2, fontSize: 12, distance: 6 } : undefined,
    };
  }).filter(Boolean);
  return [...context, ...pinned];
}

/** Twin table: one row per team, one column per game number. */
const lineTable = (entries, N) => () => ({
  columns: [
    { key: 'team', label: 'Team', align: 'l', sort: (r) => team(r.id).name, cell: (r) => teamLink(team(r.id), { size: 's16' }) },
    ...Array.from({ length: N }, (_, i) => ({ key: `g${i + 1}`, label: String(i + 1), title: `After game ${i + 1}`, align: 'r', sort: (r) => r.data[i] ?? null, cell: (r) => r.data[i] ?? '–' })),
  ],
  rows: entries,
});

function raceCard(N) {
  const entries = cumPts();
  const ordered = entries.slice().sort((a, b) => (b.data.at(-1) ?? 0) - (a.data.at(-1) ?? 0));
  const leaderAt = (i) => {
    let best = null;
    for (const e of entries) if (e.data[i] != null && (!best || e.data[i] > best.v)) best = { v: e.data[i], name: e.name };
    return best;
  };
  const avgAt = (i) => { const v = entries.map((e) => e.data[i]).filter((x) => x != null); return v.length ? sum(v) / v.length : null; };
  return chartCard({
    title: 'Points race', span: 'col-6', height: 400, pins: true,
    subtitle: 'Cumulative points after each team’s n-th game. Pinned teams are coloured; the rest stay grey.',
    option: (t) => {
      const pins = livePins();
      const endLabels = pins.length >= 1 && pins.length <= 4;
      const names = new Set(pins.map((p) => team(p.id).short));
      return baseOption(t, {
        grid: { left: 6, right: endLabels ? 72 : 16, top: pins.length >= 2 ? 38 : 20, bottom: 6, containLabel: true },
        legend: pins.length >= 2 ? legendOpt(t, { data: pins.map((p) => team(p.id).short) }) : { show: false },
        tooltip: tip(t, {
          formatter: (ps) => {
            const arr = [].concat(ps);
            const i = arr[0]?.dataIndex ?? 0;
            const lead = leaderAt(i), avg = avgAt(i);
            const rows = arr.filter((p) => names.has(p.seriesName)).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
              .map((p) => ({ color: p.color, label: p.seriesName, value: `${p.value} pts` }));
            if (lead) rows.push({ label: `Leader · ${lead.name}`, value: `${lead.v} pts` });
            if (avg != null) rows.push({ label: 'Field average', value: `${avg.toFixed(1)} pts` });
            return tipHtml(t, `After game ${i + 1}`, rows);
          },
        }),
        xAxis: catAxis(t, Array.from({ length: N }, (_, i) => i + 1), { boundaryGap: false }),
        yAxis: valAxis(t, { min: 0 }),
        series: pinnedLines(t, entries, pins, endLabels, N < 4, Math.max(1, ...entries.map((e) => e.data.at(-1) ?? 0))),
      });
    },
    table: lineTable(ordered, N),
    foot: 'Hover for the leader and field average. Pin up to 8 teams above the chart; colours stay with a team while it is pinned.',
  });
}

function positionCard(N) {
  const entries = posEntries();
  const nTeams = S.games.size;
  const ordered = entries.slice().sort((a, b) => (a.data.at(-1) ?? 99) - (b.data.at(-1) ?? 99));
  return chartCard({
    title: 'Position by games played', span: 'col-6', height: 400, pins: true,
    subtitle: 'League position after each team’s n-th game (1st at the top).',
    option: (t) => {
      const pins = livePins();
      const endLabels = pins.length >= 1 && pins.length <= 4;
      const byName = new Map(pins.map((p) => [team(p.id).short, p.id]));
      const pointsOf = new Map(entries.map((e) => [e.id, e.points]));
      return baseOption(t, {
        grid: { left: 6, right: endLabels ? 72 : 16, top: pins.length >= 2 ? 38 : 20, bottom: 6, containLabel: true },
        legend: pins.length >= 2 ? legendOpt(t, { data: pins.map((p) => team(p.id).short) }) : { show: false },
        tooltip: tip(t, {
          formatter: (ps) => {
            const arr = [].concat(ps);
            const i = arr[0]?.dataIndex ?? 0;
            const rows = arr.filter((p) => byName.has(p.seriesName)).sort((a, b) => (a.value ?? 99) - (b.value ?? 99))
              .map((p) => ({ color: p.color, label: p.seriesName, value: `#${p.value} · ${pointsOf.get(byName.get(p.seriesName))?.[i] ?? '–'} pts` }));
            return tipHtml(t, `After game ${i + 1}`, rows.length ? rows : [{ label: 'Pin a team to see its position', value: '' }]);
          },
        }),
        xAxis: catAxis(t, Array.from({ length: N }, (_, i) => i + 1), { boundaryGap: false, position: 'bottom', axisLine: { onZero: false, lineStyle: { color: t.axis } } }),
        yAxis: valAxis(t, { inverse: true, min: 1, max: nTeams, interval: 1, axisLabel: { color: t.text3, fontSize: 11, formatter: (v) => String(v) } }),
        series: pinnedLines(t, entries, pins, endLabels, N < 4, nTeams),
      });
    },
    table: lineTable(ordered, N),
    foot: 'Positions are re-ranked after each team’s n-th game, so postponed games can shift the order slightly.',
  });
}

/* ───────── scoped (filter row) cards ───────── */

function scatterCard(rows, scopeLabel) {
  const pts = rows.filter((r) => r.P > 0).map((r) => ({ tm: team(r.teamId), r, gf: r.GF / r.P, ga: r.GA / r.P }));
  const avgGf = pts.length ? sum(pts, (p) => p.gf) / pts.length : 0;
  const avgGa = pts.length ? sum(pts, (p) => p.ga) / pts.length : 0;
  return chartCard({
    title: 'Attack vs defence', span: 'col-6', height: teamsHeight(),
    subtitle: `Goals scored vs conceded per game · ${scopeLabel}. Higher up means a tighter defence; further right means more goals.`,
    option: (t) => baseOption(t, {
      grid: { left: 22, right: 22, top: 28, bottom: 34, containLabel: true },
      tooltip: tip(t, {
        trigger: 'item',
        formatter: (p) => {
          const d = p.data ?? {};
          return tipHtml(t, d.name ?? '', [
            { label: 'Scored per game', value: fmt.n2(d.value?.[0]) },
            { label: 'Conceded per game', value: fmt.n2(d.value?.[1]) },
            { label: 'Goal difference', value: fmt.signed(d.gd) },
            { label: 'Points · played', value: `${fmt.int(d.pts)} · ${fmt.int(d.played)}` },
          ]);
        },
      }),
      xAxis: valAxis(t, { scale: true, name: 'Goals scored per game', nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: t.text3, fontSize: 12 } }),
      yAxis: valAxis(t, { scale: true, inverse: true, name: 'Goals conceded per game', nameLocation: 'middle', nameGap: 38, nameTextStyle: { color: t.text3, fontSize: 12 } }),
      graphic: [
        { type: 'text', silent: true, right: 24, top: 6, style: { text: 'Scores freely · concedes little', fill: t.text3, fontSize: 11.5, fontWeight: 500 } },
        { type: 'text', silent: true, left: 60, top: 6, style: { text: 'Tight · low scoring', fill: t.text3, fontSize: 11.5, fontWeight: 500 } },
        { type: 'text', silent: true, right: 24, bottom: 48, style: { text: 'Goals at both ends', fill: t.text3, fontSize: 11.5, fontWeight: 500 } },
        { type: 'text', silent: true, left: 60, bottom: 48, style: { text: 'Struggling at both ends', fill: t.text3, fontSize: 11.5, fontWeight: 500 } },
      ],
      series: [{
        // fallback marks: if a crest image fails to load its point would vanish, so every team also gets a small dot
        type: 'scatter', name: 'Team dots', silent: true, symbolSize: 8, z: 2,
        data: pts.map((p) => ({ value: [+p.gf.toFixed(3), +p.ga.toFixed(3)], itemStyle: { color: p.tm.color ?? t.series[0], borderColor: t.surface, borderWidth: 2 } })),
      }, {
        type: 'scatter', name: 'Teams', symbolSize: 28, z: 3,
        data: pts.map((p) => ({
          name: p.tm.short, value: [+p.gf.toFixed(3), +p.ga.toFixed(3)], pts: p.r.Pts, played: p.r.P, gd: p.r.GD,
          symbol: p.tm.logo ? `image://${p.tm.logo}` : 'circle',
          itemStyle: { color: p.tm.color ?? t.series[0], borderColor: t.surface, borderWidth: 2 },
        })),
        markLine: {
          silent: true, symbol: 'none', label: { show: false },
          lineStyle: { color: t.axis, width: 1, type: 'solid' },
          data: [{ xAxis: +avgGf.toFixed(3) }, { yAxis: +avgGa.toFixed(3) }],
        },
      }],
    }),
    table: () => ({
      columns: cols(
        ['team', 'Team', 'l', (r) => teamLink(r.tm, { size: 's16' })], ['P', 'P', 'r', (r) => r.r.P],
        ['gf', 'Scored / game', 'r', (r) => fmt.n2(r.gf)], ['ga', 'Conceded / game', 'r', (r) => fmt.n2(r.ga)],
        ['gd', 'GD', 'r', (r) => fmt.signed(r.r.GD)], ['pts', 'Pts', 'r', (r) => r.r.Pts],
      ).map((c) => ({ ...c, sort: { team: (r) => r.tm.name, P: (r) => r.r.P, gf: (r) => r.gf, ga: (r) => r.ga, gd: (r) => r.r.GD, pts: (r) => r.r.Pts }[c.key] })),
      rows: pts,
    }),
    foot: 'Hairlines mark the average of the teams shown.',
  });
}

function homeAwayCard() {
  const rows = memo('ov:homeAway', () => [...S.games].map(([id, g]) => {
    const home = g.filter((x) => x.venue === 'H'), away = g.filter((x) => x.venue === 'A');
    return { id, name: team(id).short, hp: home.length, ap: away.length, home: ratio(sum(home, (x) => x.gf), home.length), away: ratio(sum(away, (x) => x.gf), away.length) };
  }).sort((a, b) => ((b.home ?? 0) + (b.away ?? 0)) - ((a.home ?? 0) + (a.away ?? 0))));
  const asc = rows.slice().reverse(); // a horizontal category axis draws its first item at the bottom
  const r2 = (v) => (v == null ? null : +v.toFixed(2));
  return chartCard({
    title: 'Goals scored: home vs away', span: 'col-6', height: teamsHeight(),
    subtitle: 'Goals per game at home and away, teams ordered by combined output.',
    option: (t) => baseOption(t, {
      grid: { left: 6, right: 22, top: 34, bottom: 6, containLabel: true },
      legend: legendOpt(t),
      tooltip: tip(t, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const arr = [].concat(ps);
          const r = asc[arr[0]?.dataIndex ?? 0] ?? {};
          return tipHtml(t, r.name ?? '', [
            { color: t.series[0], label: `Home (${r.hp ?? 0} games)`, value: `${fmt.n2(r.home)} / game` },
            { color: t.series[1], label: `Away (${r.ap ?? 0} games)`, value: `${fmt.n2(r.away)} / game` },
          ]);
        },
      }),
      yAxis: catAxis(t, asc.map((r) => r.name), { axisLine: { show: false }, axisLabel: { color: t.text2, fontSize: 12 } }),
      xAxis: valAxis(t, { min: 0 }),
      series: [
        { name: 'Home', type: 'bar', data: asc.map((r) => r2(r.home)), ...barStyle(t.series[0], true), barMaxWidth: 11, barGap: '12%' },
        { name: 'Away', type: 'bar', data: asc.map((r) => r2(r.away)), ...barStyle(t.series[1], true), barMaxWidth: 11 },
      ],
    }),
    table: () => ({
      columns: cols(['team', 'Team', 'l', (r) => teamLink(team(r.id), { size: 's16' })], ['hp', 'Home games'], ['home', 'Home goals / game', 'r', (r) => fmt.n2(r.home)], ['ap', 'Away games'], ['away', 'Away goals / game', 'r', (r) => fmt.n2(r.away)])
        .map((c) => ({ ...c, sort: c.key === 'team' ? (r) => team(r.id).name : undefined })),
      rows,
    }),
  });
}

/* ───────── distributions ───────── */

function heatmapCard() {
  const counts = memo('ov:scoreline', () => scorelineMatrix(finished(), 5));
  const labels = ['0', '1', '2', '3', '4', '5+'];
  const total = sum(counts.flat());
  const max = Math.max(1, ...counts.flat());
  return chartCard({
    title: 'Scoreline frequency', span: 'col-6', height: 380,
    subtitle: 'How often each home–away scoreline has happened. Darker or lighter cells mean more matches.',
    option: (t) => {
      const data = [];
      counts.forEach((row, hg) => row.forEach((c, ag) => {
        const frac = c / max;
        // dark-on-light / light-on-dark label contrast follows the ramp orientation
        const darkText = t.dark ? frac > 0.62 : frac < 0.38;
        data.push({
          value: [ag, hg, c],
          itemStyle: { borderColor: t.surface, borderWidth: 2, borderRadius: 4 },
          label: { show: c > 0, color: darkText ? '#0b0b0b' : '#ffffff', fontSize: 12, fontWeight: 600 },
        });
      }));
      return baseOption(t, {
        grid: { left: 22, right: 14, top: 12, bottom: 64, containLabel: true },
        tooltip: tip(t, {
          trigger: 'item',
          formatter: (p) => {
            const v = p.data?.value ?? p.value ?? [0, 0, 0];
            return tipHtml(t, `Home ${labels[v[1]]} – ${labels[v[0]]} Away`, [{ label: 'Matches', value: `${v[2]} · ${fmt.pct(ratio(v[2], total))}` }]);
          },
        }),
        xAxis: catAxis(t, labels, { name: 'Away goals', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: t.text3, fontSize: 12 }, splitArea: { show: false } }),
        yAxis: catAxis(t, labels, { name: 'Home goals', nameLocation: 'middle', nameGap: 30, nameTextStyle: { color: t.text3, fontSize: 12 }, axisLine: { show: false }, splitArea: { show: false } }),
        visualMap: { min: 0, max, orient: 'horizontal', left: 'center', bottom: 4, itemWidth: 12, itemHeight: 160, calculable: false, text: ['More', 'Fewer'], textStyle: { color: t.text3, fontSize: 11.5 }, inRange: { color: t.seq } },
        series: [{ type: 'heatmap', name: 'Matches', data, label: { show: true } }],
      });
    },
    table: () => ({
      columns: [{ key: 'h', label: 'Home \\ Away', align: 'l', sort: false }, ...labels.map((l, i) => ({ key: `a${i}`, label: l, align: 'r', sort: false }))],
      rows: counts.map((row, i) => ({ h: `Home ${labels[i]}`, ...Object.fromEntries(row.map((c, j) => [`a${j}`, c])) })),
    }),
    foot: '5+ groups every score of five or more.',
  });
}

function histCard() {
  const hist = memo('ov:hist', () => goalsPerMatchHistogram(finished(), 7));
  const labels = hist.map((_, i) => (i === hist.length - 1 ? `${i}+` : String(i)));
  const total = sum(hist);
  return chartCard({
    title: 'Goals per match', span: 'col-6', height: 300,
    subtitle: 'Matches by the total number of goals scored by both teams.',
    option: (t) => baseOption(t, {
      grid: { left: 6, right: 14, top: 26, bottom: 6, containLabel: true },
      tooltip: tip(t, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const i = one(ps)?.dataIndex ?? 0;
          return tipHtml(t, `${labels[i]} goals`, [{ color: t.series[0], label: 'Matches', value: `${hist[i]} · ${fmt.pct(ratio(hist[i], total))}` }]);
        },
      }),
      xAxis: catAxis(t, labels),
      yAxis: valAxis(t, { minInterval: 1 }),
      series: [{ type: 'bar', name: 'Matches', data: hist, ...barStyle(t.series[0]), label: { show: true, position: 'top', color: t.text2, fontSize: 11.5, formatter: (p) => (p.value ? String(p.value) : '') } }],
    }),
    table: () => ({ columns: cols(['goals', 'Total goals', 'l'], ['n', 'Matches'], ['share', 'Share']), rows: hist.map((n, i) => ({ goals: labels[i], n, share: fmt.pct(ratio(n, total), 1) })) }),
  });
}

function bucketCard() {
  const b = memo('ov:buckets', () => leagueGoalBuckets(finished()));
  return chartCard({
    title: 'When goals are scored', span: 'col-6', height: 380,
    subtitle: 'Goals by 15-minute window, home vs away. Stoppage time counts in the closing window of each half.',
    option: (t) => baseOption(t, {
      grid: { left: 6, right: 14, top: 38, bottom: 6, containLabel: true },
      legend: legendOpt(t),
      tooltip: tip(t, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const i = one(ps)?.dataIndex ?? 0;
          return tipHtml(t, `${BUCKETS[i]} min`, [
            { color: t.series[0], label: 'Home goals', value: String(b.home[i]) },
            { color: t.series[1], label: 'Away goals', value: String(b.away[i]) },
            { label: 'Total', value: String(b.home[i] + b.away[i]) },
          ]);
        },
      }),
      xAxis: catAxis(t, BUCKETS),
      yAxis: valAxis(t, { minInterval: 1 }),
      series: [
        { name: 'Home', type: 'bar', data: b.home, ...barStyle(t.series[0]), barGap: '10%' },
        { name: 'Away', type: 'bar', data: b.away, ...barStyle(t.series[1]) },
      ],
    }),
    table: () => ({ columns: cols(['w', 'Minutes', 'l'], ['home', 'Home goals'], ['away', 'Away goals'], ['all', 'Total']), rows: BUCKETS.map((w, i) => ({ w, home: b.home[i], away: b.away[i], all: b.home[i] + b.away[i] })) }),
  });
}

function trendCard() {
  const trend = memo('ov:trend', () => matchweekTrend(finished()));
  const avg = S.summary.goalsPg;
  return chartCard({
    title: 'Goals per game by matchweek', span: 'col-6', height: 300,
    subtitle: 'Average goals per match in each matchweek, against the season average.',
    option: (t) => baseOption(t, {
      grid: { left: 6, right: 20, top: 26, bottom: 6, containLabel: true },
      tooltip: tip(t, {
        formatter: (ps) => {
          const x = trend[one(ps)?.dataIndex ?? 0] ?? { mw: '–', matches: 0, goalsPg: 0 };
          return tipHtml(t, `Matchweek ${x.mw}`, [
            { color: t.series[0], label: 'Goals per game', value: fmt.n2(x.goalsPg) },
            { label: 'Matches', value: String(x.matches) },
            { label: 'Season average', value: fmt.n2(avg) },
          ]);
        },
      }),
      xAxis: catAxis(t, trend.map((x) => x.mw), { boundaryGap: false }),
      yAxis: valAxis(t, { min: 0 }),
      series: [{
        name: 'Goals per game', type: 'line', data: trend.map((x) => +x.goalsPg.toFixed(2)), ...lineStyle(t, t.series[0]), showSymbol: trend.length <= 16,
        markLine: { silent: true, symbol: 'none', label: { show: true, formatter: 'season avg', color: t.text3, position: 'insideEndTop', fontSize: 11 }, lineStyle: { color: t.axis, width: 1, type: 'solid' }, data: [{ yAxis: +avg.toFixed(2) }] },
      }],
    }),
    table: () => ({ columns: cols(['mw', 'Matchweek', 'l'], ['matches', 'Matches'], ['gpg', 'Goals / game', 'r', (r) => fmt.n2(r.goalsPg)], ['cards', 'Cards']), rows: trend.map((x) => ({ ...x, mw: x.mw, gpg: x.goalsPg })) }),
  });
}

function disciplineCard() {
  const rows = memo('ov:discipline', () => [...S.games].map(([id, g]) => {
    const y = sum(g, (x) => x.yellow), r = sum(g, (x) => x.red);
    return { id, name: team(id).short, y, r, n: g.length, fouls: sum(g, (x) => x.stats.fouls) };
  }).sort((a, b) => (b.y + b.r) - (a.y + a.r) || b.r - a.r || a.name.localeCompare(b.name)));
  const asc = rows.slice().reverse();
  return chartCard({
    title: 'Discipline', span: 'col-12', height: teamsHeight(),
    subtitle: 'Yellow and red cards by team, most booked at the top.',
    option: (t) => baseOption(t, {
      grid: { left: 6, right: 24, top: 34, bottom: 6, containLabel: true },
      legend: legendOpt(t),
      tooltip: tip(t, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const r = asc[one(ps)?.dataIndex ?? 0] ?? { name: '', y: 0, r: 0, n: 0 };
          return tipHtml(t, r.name, [
            { color: t.warning, label: 'Yellow cards', value: String(r.y) },
            { color: t.critical, label: 'Red cards', value: String(r.r) },
            { label: 'Cards per game', value: fmt.n2(ratio(r.y + r.r, r.n)) },
            { label: 'Fouls per game', value: fmt.n1(ratio(r.fouls, r.n)) },
          ]);
        },
      }),
      yAxis: catAxis(t, asc.map((r) => r.name), { axisLine: { show: false }, axisLabel: { color: t.text2, fontSize: 12 } }),
      xAxis: valAxis(t, { minInterval: 1 }),
      series: [
        { name: 'Yellow cards', type: 'bar', stack: 'cards', barMaxWidth: 18, itemStyle: { color: t.warning }, data: asc.map((r) => ({ value: r.y || null, itemStyle: { color: t.warning, borderColor: t.surface, borderWidth: 1, borderRadius: r.r ? 0 : [0, 4, 4, 0] } })) },
        { name: 'Red cards', type: 'bar', stack: 'cards', barMaxWidth: 18, itemStyle: { color: t.critical }, data: asc.map((r) => ({ value: r.r || null, itemStyle: { color: t.critical, borderColor: t.surface, borderWidth: 1, borderRadius: [0, 4, 4, 0] } })) },
      ],
    }),
    table: () => ({
      columns: cols(['team', 'Team', 'l', (r) => teamLink(team(r.id), { size: 's16' })], ['y', 'Yellow'], ['r', 'Red'], ['all', 'Total', 'r', (r) => r.y + r.r], ['cpg', 'Cards / game', 'r', (r) => fmt.n2(ratio(r.y + r.r, r.n))], ['fpg', 'Fouls / game', 'r', (r) => fmt.n1(ratio(r.fouls, r.n))])
        .map((c) => ({ ...c, sort: { team: (r) => team(r.id).name, all: (r) => r.y + r.r, cpg: (r) => ratio(r.y + r.r, r.n), fpg: (r) => ratio(r.fouls, r.n) }[c.key] })),
      rows,
    }),
  });
}

/* ───────── results + fixtures ───────── */

function matchCard(m) {
  const H = team(m.home.id), A = team(m.away.id);
  const played = m.completed || m.live;
  const hl = played && m.home.score < m.away.score, al = played && m.away.score < m.home.score;
  return h('button', { class: 'match-card', type: 'button', onClick: () => openMatch(m.id), 'aria-label': `${H.name} ${played ? `${m.home.score} to ${m.away.score}` : 'versus'} ${A.name}` },
    h('div', { class: 't' }, crest(H, 's32'), h('span', null, H.short)),
    h('div', { class: 'score' }, played
      ? [h('span', { class: hl ? 'lose' : '' }, m.home.score), h('span', { class: 'dash' }, '–'), h('span', { class: al ? 'lose' : '' }, m.away.score)]
      : h('span', { style: { fontSize: '18px' } }, fmt.time(m.ts))),
    h('div', { class: 't' }, crest(A, 's32'), h('span', null, A.short)),
    h('div', { class: 'foot' }, m.live ? h('span', { class: 'badge live' }, `LIVE ${m.clock ?? ''}`) : h('span', null, fmt.date(m.ts)), h('span', null, m.venue ?? '')));
}

function resultsSection() {
  const byMw = memo('ov:byMw', () => byMatchweek(finished()));
  const mws = [...byMw.keys()];
  if (!mws.length) return null;
  const mw = mws.at(-1);
  const ms = byMw.get(mw);
  return h('section', { class: 'col-12' },
    h('div', { class: 'section-title' }, h('h2', null, `Matchweek ${mw} results`), h('span', null, `${ms.length} match${ms.length === 1 ? '' : 'es'} · ${fmt.dateShort(ms[0].ts)}`),
      h('a', { class: 'btn ghost', href: '#/matches', style: { marginLeft: 'auto', height: '30px' } }, 'All matches')),
    h('div', { class: 'match-cards' }, ms.map(matchCard)));
}

function fixturesSection() {
  const next = upcoming().slice(0, 6);
  if (!next.length) return null;
  return h('section', { class: 'col-12' },
    h('div', { class: 'section-title' }, h('h2', null, 'Next fixtures'), h('span', null, `From ${fmt.date(next[0].ts)}`)),
    h('div', { class: 'match-cards' }, next.map(matchCard)));
}

/* ───────── page ───────── */

export default async function render(ctx) {
  const sm = S.summary;
  const root = h('div', { class: 'page', dataset: { title: 'Overview' } });
  root.append(pageHead({
    eyebrow: seasonTitle(), title: 'Season overview',
    sub: sm.played ? `Everything from ${fmt.int(sm.played)} matches played: standings, form, goals, discipline and results.` : 'Waiting for the first matches of the season.',
  }));
  if (!sm.played) { root.append(h('div', { class: 'card' }, empty('No finished matches yet. Check back after the first round.'))); return root; }

  /* hero + KPI tiles */
  const hero = h('section', { class: 'card hero col-5' },
    h('div', null,
      h('div', { class: 'label' }, `Goals in ${period()}`),
      h('div', { class: 'value' }, fmt.int(sm.goals)),
      h('div', { class: 'sub' }, `${fmt.n2(sm.goalsPg)} per game across ${fmt.int(sm.played)} matches in ${sm.matchweeks} matchweek${sm.matchweeks === 1 ? '' : 's'}.`)),
    segBar([
      { label: 'Home wins', value: sm.homeWins, color: 'var(--s1)' },
      { label: 'Draws', value: sm.draws, color: 'var(--surface-3)', ink: 'var(--text-1)' },
      { label: 'Away wins', value: sm.awayWins, color: 'var(--s2)' },
    ]),
    h('div', { class: 'sub', style: { color: 'var(--text-3)', fontSize: '12.5px' } }, `${sm.penalties} penalties · ${sm.ownGoals} own goals · ${sm.headers} headers · ${sm.nilNil} goalless draws`));
  const tiles = [
    tile({ label: 'Matches played', value: fmt.int(sm.played), sub: `Through matchweek ${sm.matchweeks}` }),
    tile({ label: 'Goals per game', value: fmt.n2(sm.goalsPg), sub: `${fmt.n2(sm.homeGoals / sm.played)} home · ${fmt.n2(sm.awayGoals / sm.played)} away` }),
    tile({ label: 'Home wins', value: fmt.pct(sm.homeWins / sm.played), sub: `${sm.draws} draws · ${sm.awayWins} away wins` }),
    tile({ label: 'Clean sheets', value: fmt.int(sm.cleanSheets), sub: `${fmt.pct(sm.cleanSheets / (sm.played * 2))} of team performances` }),
    tile({ label: 'Both teams scored', value: fmt.pct(sm.btts / sm.played), sub: `${sm.btts} of ${sm.played} matches` }),
    tile({ label: 'Over 2.5 goals', value: fmt.pct(sm.o25 / sm.played), sub: `${sm.o25} of ${sm.played} matches` }),
    tile({ label: 'Cards shown', value: fmt.int(sm.yellow + sm.red), sub: `${sm.yellow} yellow · ${sm.red} red` }),
    tile({ label: 'Average attendance', value: sm.attendanceAvg ? fmt.int(sm.attendanceAvg) : '–', sub: sm.attendanceKnown ? `Based on ${sm.attendanceKnown} of ${sm.played} matches with a reported crowd` : 'No crowd figures reported yet' }),
  ];

  /* scope filter (table + attack/defence chart) */
  const q = ctx?.query ?? {};
  const scope = { venue: ['H', 'A'].includes(q.venue) ? q.venue : 'all', last: q.last === '5' ? 5 : null };
  const scoped = () => memo(`ov:st:${scope.venue}:${scope.last}`, () => standings(S.games, S.teams, { venue: scope.venue, last: scope.last, zones: S.league.zones }));
  const scopeText = () => `${{ all: 'Overall', H: 'Home games only', A: 'Away games only' }[scope.venue]} · ${scope.last ? `last ${scope.last} ${scope.venue === 'all' ? '' : scope.venue === 'H' ? 'home ' : 'away '}games` : 'all games'}`;
  const isOverall = () => scope.venue === 'all' && !scope.last;

  const columns = [
    { key: 'rank', label: '#', align: 'c', width: '48px', defaultDir: 'asc', cell: (r) => r.rank },
    { key: 'team', label: 'Team', defaultDir: 'asc', sort: (r) => team(r.teamId).name, cell: (r) => teamLink(team(r.teamId), { size: 's20' }) },
    { key: 'P', label: 'P', title: 'Played', align: 'r' },
    { key: 'W', label: 'W', title: 'Won', align: 'r' },
    { key: 'D', label: 'D', title: 'Drawn', align: 'r', hideMobile: true },
    { key: 'L', label: 'L', title: 'Lost', align: 'r' },
    { key: 'GF', label: 'GF', title: 'Goals for', align: 'r', hideMobile: true },
    { key: 'GA', label: 'GA', title: 'Goals against', align: 'r', hideMobile: true },
    { key: 'GD', label: 'GD', title: 'Goal difference', align: 'r', cell: (r) => fmt.signed(r.GD) },
    { key: 'Pts', label: 'Pts', title: 'Points', align: 'r', strong: true },
    { key: 'PPG', label: 'PPG', title: 'Points per game', align: 'r', hideMobile: true, cell: (r) => fmt.n2(r.PPG) },
    { key: 'CS', label: 'CS', title: 'Clean sheets', align: 'r', hideMobile: true },
    { key: 'BTTS', label: 'BTTS', title: 'Both teams scored', align: 'r', hideMobile: true },
    { key: 'O25', label: 'O2.5', title: 'Matches with over 2.5 goals', align: 'r', hideMobile: true },
    { key: 'form', label: 'Form', title: 'Last 5 results, oldest to newest', sort: false, cell: (r) => formPills(r.form) },
  ];
  const zoneLegend = h('div', { class: 'tbl-foot' },
    h('span', { class: 'zone-legend' }, zoneBands(S.league.zones, S.table.length).map((b) => h('span', null, h('i', { style: { background: ZONE_COLOR[b.key] } }), b.label))),
    h('span', null, 'Zones are indicative and shown for the overall table. Ties: goal difference, then goals scored.'));
  const subEl = h('p', null, scopeText());
  const tbl = dataTable({
    columns, rows: scoped(), sort: 'rank', dir: 'asc', foot: zoneLegend,
    onRowClick: (r) => { location.hash = href.team(r.teamId); },
    rowAttrs: (r) => (isOverall() && r.zone ? { 'data-zone': r.zone } : {}),
  });
  const tableCard = h('section', { class: 'card col-12' }, h('div', { class: 'card-head' }, h('div', null, h('h3', null, 'League table'), subEl)), tbl);

  let scatterEl = scatterCard(scoped(), scopeText());
  const update = () => {
    tbl.setRows(scoped());
    subEl.textContent = scopeText();
    const next = scatterCard(scoped(), scopeText());
    scatterEl.replaceWith(next);
    scatterEl = next;
  };
  const filters = h('div', { class: 'filters', style: { marginBottom: 0 } },
    h('span', { class: 'muted', style: muted }, 'Scope'),
    segmented([{ value: 'all', label: 'Overall' }, { value: 'H', label: 'Home' }, { value: 'A', label: 'Away' }], scope.venue, (v) => { scope.venue = v; setQuery({ venue: v === 'all' ? null : v }); update(); }, { label: 'Venue' }),
    segmented([{ value: '0', label: 'All games' }, { value: '5', label: 'Last 5' }], String(scope.last ?? 0), (v) => { scope.last = v === '5' ? 5 : null; setQuery({ last: scope.last ? '5' : null }); update(); }, { label: 'Window' }),
    h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Applies to the league table and the attack vs defence chart.'));

  const N = maxGames();
  const grid = h('div', { class: 'grid' },
    hero,
    h('div', { class: 'col-7' }, h('div', { class: 'grid' }, tiles)),
    h('div', { class: 'col-12' }, filters),
    tableCard,
    scatterEl,
    homeAwayCard(),
    h('div', { class: 'col-12' }, pinBar()),
    raceCard(N),
    positionCard(N),
    heatmapCard(),
    bucketCard(),
    histCard(),
    trendCard(),
    disciplineCard(),
    resultsSection(),
    fixturesSection());
  root.append(grid);
  return root;
}
