// Season overview: hero + KPI tiles, league table (scope filter), pin-aware race charts,
// attack/defence scatter, distributions, discipline, latest results and next fixtures.
import { h, fmt, crest, teamLink, formPills, pageHead, tile, segmented, segBar, empty } from '../ui.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tip, tipHtml, barStyle, lineStyle, isNarrow } from '../charts.js';
import { dataTable } from '../components/table.js';
import { pinBar } from '../components/pinbar.js';
import { S, memo, team, finished, upcoming, seasonTitle, period, tableOptions } from '../state.js';
import { zoneBands, ZONE_COLOR } from '../leagues.js';
import {
  standings, splitByGroup, positionHistory, cumulative, scorelineMatrix, goalsPerMatchHistogram,
  leagueGoalBuckets, matchweekTrend, byMatchweek, BUCKETS,
} from '../stats.js';
import { openMatch, href, setQuery } from '../router.js';
import { getPins } from '../pins.js';
import { t, tn, stageLabel, groupLabel } from '../i18n.js';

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
const posHist = () => memo('ov:pos', () => positionHistory(S.games, S.teams, tableOptions()));
const posEntries = () => memo('ov:posEntries', () => [...posHist().byTeam].map(([id, v]) => ({ id, name: team(id).short, data: v.rank, points: v.points })));
const teamsHeight = () => Math.max(380, S.games.size * 28 + 70);

/* ───────── pin-aware line charts (points race, position) ───────── */

/** Grey context lines for everyone + coloured lines for pinned teams (colour = pin slot). */
function pinnedLines(th, entries, pins, endLabels, showSymbols, span = 1) {
  const pinIds = new Set(pins.map((p) => p.id));
  const byId = new Map(entries.map((e) => [e.id, e]));
  // End labels are dropped for any pinned team whose last value sits too close to another pinned team's
  // (labels would overprint, and nudging them apart detaches them from their lines). Legend + tooltip cover them.
  const lastOf = (e) => { for (let i = e.data.length - 1; i >= 0; i--) if (e.data[i] != null) return e.data[i]; return null; };
  const pinnedEntries = pins.map((p) => byId.get(p.id)).filter(Boolean);
  const collides = (e) => pinnedEntries.some((o) => o.id !== e.id && lastOf(o) != null && lastOf(e) != null && Math.abs(lastOf(o) - lastOf(e)) < span * 0.06);
  const context = entries.filter((e) => !pinIds.has(e.id)).map((e) => ({
    id: e.id, name: e.name, type: 'line', data: e.data, symbol: 'none', silent: true, z: 1,
    lineStyle: { width: 1.5, color: th.text3, opacity: 0.32 }, itemStyle: { color: th.text3 }, emphasis: { disabled: true },
  }));
  const pinned = pins.map((p) => {
    const e = byId.get(p.id);
    if (!e) return null;
    const color = th.series[p.slot % th.series.length];
    return {
      id: e.id, name: e.name, type: 'line', data: e.data, z: 3, ...lineStyle(th, color),
      showSymbol: showSymbols, emphasis: { focus: 'series' },
      endLabel: endLabels && !collides(e) ? { show: true, formatter: '{a}', color: th.text2, fontSize: 12, distance: 6 } : undefined,
    };
  }).filter(Boolean);
  return [...context, ...pinned];
}

/** Twin table: one row per team, one column per game number. */
const lineTable = (entries, N) => () => ({
  columns: [
    { key: 'team', label: t('Team'), align: 'l', sort: (r) => team(r.id).name, cell: (r) => teamLink(team(r.id), { size: 's16' }) },
    ...Array.from({ length: N }, (_, i) => ({ key: `g${i + 1}`, label: String(i + 1), title: t('After game {n}', { n: i + 1 }), align: 'r', sort: (r) => r.data[i] ?? null, cell: (r) => r.data[i] ?? '–' })),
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
    title: t('Points race'), span: 'col-6', height: 400, pins: true,
    subtitle: t('Cumulative points after each team’s n-th game. Pinned teams are coloured; the rest stay grey.'),
    option: (th) => {
      const pins = livePins();
      const endLabels = pins.length >= 1 && pins.length <= 4;
      const names = new Set(pins.map((p) => team(p.id).short));
      return baseOption(th, {
        grid: { left: 6, right: endLabels ? 72 : 16, top: pins.length >= 2 ? 38 : 20, bottom: 6, containLabel: true },
        legend: pins.length >= 2 ? legendOpt(th, { data: pins.map((p) => team(p.id).short) }) : { show: false },
        tooltip: tip(th, {
          formatter: (ps) => {
            const arr = [].concat(ps);
            const i = arr[0]?.dataIndex ?? 0;
            const lead = leaderAt(i), avg = avgAt(i);
            const rows = arr.filter((p) => names.has(p.seriesName)).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
              .map((p) => ({ color: p.color, label: p.seriesName, value: t('{n} pts', { n: p.value }) }));
            if (lead) rows.push({ label: t('Leader · {name}', { name: lead.name }), value: t('{n} pts', { n: lead.v }) });
            if (avg != null) rows.push({ label: t('Field average'), value: t('{n} pts', { n: fmt.num(avg, 1) }) });
            return tipHtml(th, t('After game {n}', { n: i + 1 }), rows);
          },
        }),
        xAxis: catAxis(th, Array.from({ length: N }, (_, i) => i + 1), { boundaryGap: false }),
        yAxis: valAxis(th, { min: 0 }),
        series: pinnedLines(th, entries, pins, endLabels, N < 4, Math.max(1, ...entries.map((e) => e.data.at(-1) ?? 0))),
      });
    },
    table: lineTable(ordered, N),
    foot: t('Hover for the leader and field average. Pin up to 8 teams above the chart; colours stay with a team while it is pinned.'),
  });
}

function positionCard(N) {
  const entries = posEntries();
  const nTeams = S.groups.length ? Math.max(...S.groups.map((g) => g.teamIds.length)) : S.games.size; // positions are within a zone when there are zones
  const ordered = entries.slice().sort((a, b) => (a.data.at(-1) ?? 99) - (b.data.at(-1) ?? 99));
  return chartCard({
    title: t('Position by games played'), span: 'col-6', height: 400, pins: true,
    subtitle: S.groups.length ? (S.league.groupNoun === 'conference' ? t('Position within its conference after each team’s n-th game (1st at the top).') : t('Position within its zone after each team’s n-th game (1st at the top).')) : t('League position after each team’s n-th game (1st at the top).'),
    option: (th) => {
      const pins = livePins();
      const endLabels = pins.length >= 1 && pins.length <= 4;
      const byName = new Map(pins.map((p) => [team(p.id).short, p.id]));
      const pointsOf = new Map(entries.map((e) => [e.id, e.points]));
      return baseOption(th, {
        grid: { left: 6, right: endLabels ? 72 : 16, top: pins.length >= 2 ? 38 : 20, bottom: 6, containLabel: true },
        legend: pins.length >= 2 ? legendOpt(th, { data: pins.map((p) => team(p.id).short) }) : { show: false },
        tooltip: tip(th, {
          formatter: (ps) => {
            const arr = [].concat(ps);
            const i = arr[0]?.dataIndex ?? 0;
            const rows = arr.filter((p) => byName.has(p.seriesName)).sort((a, b) => (a.value ?? 99) - (b.value ?? 99))
              .map((p) => ({ color: p.color, label: p.seriesName, value: t('#{rank} · {pts} pts', { rank: p.value, pts: pointsOf.get(byName.get(p.seriesName))?.[i] ?? '–' }) }));
            return tipHtml(th, t('After game {n}', { n: i + 1 }), rows.length ? rows : [{ label: t('Pin a team to see its position'), value: '' }]);
          },
        }),
        xAxis: catAxis(th, Array.from({ length: N }, (_, i) => i + 1), { boundaryGap: false, position: 'bottom', axisLine: { onZero: false, lineStyle: { color: th.axis } } }),
        yAxis: valAxis(th, { inverse: true, min: 1, max: nTeams, interval: 1, axisLabel: { color: th.text3, fontSize: 11, formatter: (v) => String(v) } }),
        series: pinnedLines(th, entries, pins, endLabels, N < 4, nTeams),
      });
    },
    table: lineTable(ordered, N),
    foot: t('Positions are re-ranked after each team’s n-th game, so postponed games can shift the order slightly.'),
  });
}

/* ───────── scoped (filter row) cards ───────── */

function scatterCard(rows, scopeLabel) {
  const pts = rows.filter((r) => r.P > 0).map((r) => ({ tm: team(r.teamId), r, gf: r.GF / r.P, ga: r.GA / r.P }));
  const avgGf = pts.length ? sum(pts, (p) => p.gf) / pts.length : 0;
  const avgGa = pts.length ? sum(pts, (p) => p.ga) / pts.length : 0;
  return chartCard({
    title: t('Attack vs defence'), span: 'col-6', height: teamsHeight(),
    subtitle: t('Goals scored vs conceded per game · {scope}. Higher up means a tighter defence; further right means more goals.', { scope: scopeLabel }),
    option: (th, chart) => baseOption(th, {
      grid: { left: 22, right: 22, top: 28, bottom: 34, containLabel: true },
      tooltip: tip(th, {
        trigger: 'item',
        formatter: (p) => {
          const d = p.data ?? {};
          return tipHtml(th, d.name ?? '', [
            { label: t('Scored per game'), value: fmt.n2(d.value?.[0]) },
            { label: t('Conceded per game'), value: fmt.n2(d.value?.[1]) },
            { label: t('Goal difference'), value: fmt.signed(d.gd) },
            { label: t('Points · played'), value: `${fmt.int(d.pts)} · ${fmt.int(d.played)}` },
          ]);
        },
      }),
      xAxis: valAxis(th, { scale: true, name: t('Goals scored per game'), nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: th.text3, fontSize: 12 } }),
      yAxis: valAxis(th, { scale: true, inverse: true, name: t('Goals conceded per game'), nameLocation: 'middle', nameGap: 38, nameTextStyle: { color: th.text3, fontSize: 12 } }),
      // the four corner captions would print over each other on a phone, so they only show when there is room
      graphic: isNarrow(chart, 560) ? [] : [
        { type: 'text', silent: true, right: 24, top: 6, style: { text: t('Scores freely · concedes little'), fill: th.text3, fontSize: 11.5, fontWeight: 500 } },
        { type: 'text', silent: true, left: 60, top: 6, style: { text: t('Tight · low scoring'), fill: th.text3, fontSize: 11.5, fontWeight: 500 } },
        { type: 'text', silent: true, right: 24, bottom: 48, style: { text: t('Goals at both ends'), fill: th.text3, fontSize: 11.5, fontWeight: 500 } },
        { type: 'text', silent: true, left: 60, bottom: 48, style: { text: t('Struggling at both ends'), fill: th.text3, fontSize: 11.5, fontWeight: 500 } },
      ],
      series: [{
        // fallback marks: if a crest image fails to load its point would vanish, so every team also gets a small dot
        type: 'scatter', name: t('Team dots'), silent: true, symbolSize: 8, z: 2,
        data: pts.map((p) => ({ value: [+p.gf.toFixed(3), +p.ga.toFixed(3)], itemStyle: { color: p.tm.color ?? th.series[0], borderColor: th.surface, borderWidth: 2 } })),
      }, {
        type: 'scatter', name: t('Teams'), symbolSize: isNarrow(chart, 560) ? 22 : 28, z: 3,
        data: pts.map((p) => ({
          name: p.tm.short, value: [+p.gf.toFixed(3), +p.ga.toFixed(3)], pts: p.r.Pts, played: p.r.P, gd: p.r.GD,
          symbol: p.tm.logo ? `image://${p.tm.logo}` : 'circle',
          itemStyle: { color: p.tm.color ?? th.series[0], borderColor: th.surface, borderWidth: 2 },
        })),
        markLine: {
          silent: true, symbol: 'none', label: { show: false },
          lineStyle: { color: th.axis, width: 1, type: 'solid' },
          data: [{ xAxis: +avgGf.toFixed(3) }, { yAxis: +avgGa.toFixed(3) }],
        },
      }],
    }),
    table: () => ({
      columns: cols(
        ['team', t('Team'), 'l', (r) => teamLink(r.tm, { size: 's16' })], ['P', t('P'), 'r', (r) => r.r.P],
        ['gf', t('Scored / game'), 'r', (r) => fmt.n2(r.gf)], ['ga', t('Conceded / game'), 'r', (r) => fmt.n2(r.ga)],
        ['gd', t('GD'), 'r', (r) => fmt.signed(r.r.GD)], ['pts', 'Pts', 'r', (r) => r.r.Pts],
      ).map((c) => ({ ...c, sort: { team: (r) => r.tm.name, P: (r) => r.r.P, gf: (r) => r.gf, ga: (r) => r.ga, gd: (r) => r.r.GD, pts: (r) => r.r.Pts }[c.key] })),
      rows: pts,
    }),
    foot: t('Hairlines mark the average of the teams shown.'),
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
    title: t('Goals scored: home vs away'), span: 'col-6', height: teamsHeight(),
    subtitle: t('Goals per game at home and away, teams ordered by combined output.'),
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 22, top: 34, bottom: 6, containLabel: true },
      legend: legendOpt(th),
      tooltip: tip(th, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const arr = [].concat(ps);
          const r = asc[arr[0]?.dataIndex ?? 0] ?? {};
          return tipHtml(th, r.name ?? '', [
            { color: th.series[0], label: tn(r.hp ?? 0, 'Home ({n} game)', 'Home ({n} games)'), value: t('{n} / game', { n: fmt.n2(r.home) }) },
            { color: th.series[1], label: tn(r.ap ?? 0, 'Away ({n} game)', 'Away ({n} games)'), value: t('{n} / game', { n: fmt.n2(r.away) }) },
          ]);
        },
      }),
      yAxis: catAxis(th, asc.map((r) => r.name), { axisLine: { show: false }, axisLabel: { color: th.text2, fontSize: 12 } }),
      xAxis: valAxis(th, { min: 0 }),
      series: [
        { name: t('Home'), type: 'bar', data: asc.map((r) => r2(r.home)), ...barStyle(th.series[0], true), barMaxWidth: 11, barGap: '12%' },
        { name: t('Away'), type: 'bar', data: asc.map((r) => r2(r.away)), ...barStyle(th.series[1], true), barMaxWidth: 11 },
      ],
    }),
    table: () => ({
      columns: cols(['team', t('Team'), 'l', (r) => teamLink(team(r.id), { size: 's16' })], ['hp', t('Home games')], ['home', t('Home goals / game'), 'r', (r) => fmt.n2(r.home)], ['ap', t('Away games')], ['away', t('Away goals / game'), 'r', (r) => fmt.n2(r.away)])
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
    title: t('Scoreline frequency'), span: 'col-6', height: 380,
    subtitle: t('How often each home–away scoreline has happened. Darker or lighter cells mean more matches.'),
    option: (th) => {
      const data = [];
      counts.forEach((row, hg) => row.forEach((c, ag) => {
        const frac = c / max;
        // dark-on-light / light-on-dark label contrast follows the ramp orientation
        const darkText = th.dark ? frac > 0.62 : frac < 0.38;
        data.push({
          value: [ag, hg, c],
          itemStyle: { borderColor: th.surface, borderWidth: 2, borderRadius: 4 },
          label: { show: c > 0, color: darkText ? '#0b0b0b' : '#ffffff', fontSize: 12, fontWeight: 600 },
        });
      }));
      return baseOption(th, {
        grid: { left: 22, right: 14, top: 12, bottom: 64, containLabel: true },
        tooltip: tip(th, {
          trigger: 'item',
          formatter: (p) => {
            const v = p.data?.value ?? p.value ?? [0, 0, 0];
            return tipHtml(th, t('Home {h} – {a} Away', { h: labels[v[1]], a: labels[v[0]] }), [{ label: t('Matches'), value: `${v[2]} · ${fmt.pct(ratio(v[2], total))}` }]);
          },
        }),
        xAxis: catAxis(th, labels, { name: t('Away goals'), nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: th.text3, fontSize: 12 }, splitArea: { show: false } }),
        yAxis: catAxis(th, labels, { name: t('Home goals'), nameLocation: 'middle', nameGap: 30, nameTextStyle: { color: th.text3, fontSize: 12 }, axisLine: { show: false }, splitArea: { show: false } }),
        visualMap: { min: 0, max, orient: 'horizontal', left: 'center', bottom: 4, itemWidth: 12, itemHeight: 160, calculable: false, text: [t('More'), t('Fewer')], textStyle: { color: th.text3, fontSize: 11.5 }, inRange: { color: th.seq } },
        series: [{ type: 'heatmap', name: t('Matches'), data, label: { show: true } }],
      });
    },
    table: () => ({
      columns: [{ key: 'h', label: t('Home \\ Away'), align: 'l', sort: false }, ...labels.map((l, i) => ({ key: `a${i}`, label: l, align: 'r', sort: false }))],
      rows: counts.map((row, i) => ({ h: t('Home {n}', { n: labels[i] }), ...Object.fromEntries(row.map((c, j) => [`a${j}`, c])) })),
    }),
    foot: t('5+ groups every score of five or more.'),
  });
}

function histCard() {
  const hist = memo('ov:hist', () => goalsPerMatchHistogram(finished(), 7));
  const labels = hist.map((_, i) => (i === hist.length - 1 ? `${i}+` : String(i)));
  const total = sum(hist);
  return chartCard({
    title: t('Goals per match'), span: 'col-6', height: 300,
    subtitle: t('Matches by the total number of goals scored by both teams.'),
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 14, top: 26, bottom: 6, containLabel: true },
      tooltip: tip(th, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const i = one(ps)?.dataIndex ?? 0;
          return tipHtml(th, t('{n} goals', { n: labels[i] }), [{ color: th.series[0], label: t('Matches'), value: `${hist[i]} · ${fmt.pct(ratio(hist[i], total))}` }]);
        },
      }),
      xAxis: catAxis(th, labels),
      yAxis: valAxis(th, { minInterval: 1 }),
      series: [{ type: 'bar', name: t('Matches'), data: hist, ...barStyle(th.series[0]), label: { show: true, position: 'top', color: th.text2, fontSize: 11.5, formatter: (p) => (p.value ? String(p.value) : '') } }],
    }),
    table: () => ({ columns: cols(['goals', t('Total goals'), 'l'], ['n', t('Matches')], ['share', t('Share')]), rows: hist.map((n, i) => ({ goals: labels[i], n, share: fmt.pct(ratio(n, total), 1) })) }),
  });
}

function bucketCard() {
  const b = memo('ov:buckets', () => leagueGoalBuckets(finished()));
  return chartCard({
    title: t('When goals are scored'), span: 'col-6', height: 380,
    subtitle: t('Goals by 15-minute window, home vs away. Stoppage time counts in the closing window of each half.'),
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 14, top: 38, bottom: 6, containLabel: true },
      legend: legendOpt(th),
      tooltip: tip(th, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const i = one(ps)?.dataIndex ?? 0;
          return tipHtml(th, t('{range} min', { range: BUCKETS[i] }), [
            { color: th.series[0], label: t('Home goals'), value: String(b.home[i]) },
            { color: th.series[1], label: t('Away goals'), value: String(b.away[i]) },
            { label: t('Total'), value: String(b.home[i] + b.away[i]) },
          ]);
        },
      }),
      xAxis: catAxis(th, BUCKETS),
      yAxis: valAxis(th, { minInterval: 1 }),
      series: [
        { name: t('Home'), type: 'bar', data: b.home, ...barStyle(th.series[0]), barGap: '10%' },
        { name: t('Away'), type: 'bar', data: b.away, ...barStyle(th.series[1]) },
      ],
    }),
    table: () => ({ columns: cols(['w', t('Minutes'), 'l'], ['home', t('Home goals')], ['away', t('Away goals')], ['all', t('Total')]), rows: BUCKETS.map((w, i) => ({ w, home: b.home[i], away: b.away[i], all: b.home[i] + b.away[i] })) }),
  });
}

function trendCard() {
  const trend = memo('ov:trend', () => matchweekTrend(finished()));
  const avg = S.summary.goalsPg;
  return chartCard({
    title: t('Goals per game by matchweek'), span: 'col-6', height: 300,
    subtitle: t('Average goals per match in each matchweek, against the season average.'),
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 20, top: 26, bottom: 6, containLabel: true },
      tooltip: tip(th, {
        formatter: (ps) => {
          const x = trend[one(ps)?.dataIndex ?? 0] ?? { mw: '–', matches: 0, goalsPg: 0 };
          return tipHtml(th, t('Matchweek {n}', { n: x.mw }), [
            { color: th.series[0], label: t('Goals per game'), value: fmt.n2(x.goalsPg) },
            { label: t('Matches'), value: String(x.matches) },
            { label: t('Season average'), value: fmt.n2(avg) },
          ]);
        },
      }),
      xAxis: catAxis(th, trend.map((x) => x.mw), { boundaryGap: false }),
      yAxis: valAxis(th, { min: 0 }),
      series: [{
        name: t('Goals per game'), type: 'line', data: trend.map((x) => +x.goalsPg.toFixed(2)), ...lineStyle(th, th.series[0]), showSymbol: trend.length <= 16,
        markLine: { silent: true, symbol: 'none', label: { show: true, formatter: t('season avg'), color: th.text3, position: 'insideEndTop', fontSize: 11 }, lineStyle: { color: th.axis, width: 1, type: 'solid' }, data: [{ yAxis: +avg.toFixed(2) }] },
      }],
    }),
    table: () => ({ columns: cols(['mw', t('Matchweek'), 'l'], ['matches', t('Matches')], ['gpg', t('Goals / game'), 'r', (r) => fmt.n2(r.goalsPg)], ['cards', t('Cards')]), rows: trend.map((x) => ({ ...x, mw: x.mw, gpg: x.goalsPg })) }),
  });
}

function disciplineCard() {
  const rows = memo('ov:discipline', () => [...S.games].map(([id, g]) => {
    const y = sum(g, (x) => x.yellow), r = sum(g, (x) => x.red);
    return { id, name: team(id).short, y, r, n: g.length, fouls: sum(g, (x) => x.stats.fouls) };
  }).sort((a, b) => (b.y + b.r) - (a.y + a.r) || b.r - a.r || a.name.localeCompare(b.name)));
  const asc = rows.slice().reverse();
  return chartCard({
    title: t('Discipline'), span: 'col-12', height: teamsHeight(),
    subtitle: t('Yellow and red cards by team, most booked at the top.'),
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 24, top: 34, bottom: 6, containLabel: true },
      legend: legendOpt(th),
      tooltip: tip(th, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const r = asc[one(ps)?.dataIndex ?? 0] ?? { name: '', y: 0, r: 0, n: 0 };
          return tipHtml(th, r.name, [
            { color: th.warning, label: t('Yellow cards'), value: String(r.y) },
            { color: th.critical, label: t('Red cards'), value: String(r.r) },
            { label: t('Cards per game'), value: fmt.n2(ratio(r.y + r.r, r.n)) },
            { label: t('Fouls per game'), value: fmt.n1(ratio(r.fouls, r.n)) },
          ]);
        },
      }),
      yAxis: catAxis(th, asc.map((r) => r.name), { axisLine: { show: false }, axisLabel: { color: th.text2, fontSize: 12 } }),
      xAxis: valAxis(th, { minInterval: 1 }),
      series: [
        { name: t('Yellow cards'), type: 'bar', stack: 'cards', barMaxWidth: 18, itemStyle: { color: th.warning }, data: asc.map((r) => ({ value: r.y || null, itemStyle: { color: th.warning, borderColor: th.surface, borderWidth: 1, borderRadius: r.r ? 0 : [0, 4, 4, 0] } })) },
        { name: t('Red cards'), type: 'bar', stack: 'cards', barMaxWidth: 18, itemStyle: { color: th.critical }, data: asc.map((r) => ({ value: r.r || null, itemStyle: { color: th.critical, borderColor: th.surface, borderWidth: 1, borderRadius: [0, 4, 4, 0] } })) },
      ],
    }),
    table: () => ({
      columns: cols(['team', t('Team'), 'l', (r) => teamLink(team(r.id), { size: 's16' })], ['y', t('Yellow')], ['r', t('Red')], ['all', t('Total'), 'r', (r) => r.y + r.r], ['cpg', t('Cards / game'), 'r', (r) => fmt.n2(ratio(r.y + r.r, r.n))], ['fpg', t('Fouls / game'), 'r', (r) => fmt.n1(ratio(r.fouls, r.n))])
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
  return h('button', { class: 'match-card', type: 'button', onClick: () => openMatch(m.id), 'aria-label': played ? t('{home} {hs} to {as} {away}', { home: H.name, hs: m.home.score, as: m.away.score, away: A.name }) : t('{home} versus {away}', { home: H.name, away: A.name }) },
    h('div', { class: 't' }, crest(H, 's32'), h('span', null, H.short)),
    h('div', { class: 'score' }, played
      ? [h('span', { class: hl ? 'lose' : '' }, m.home.score), h('span', { class: 'dash' }, '–'), h('span', { class: al ? 'lose' : '' }, m.away.score)]
      : h('span', { style: { fontSize: '18px' } }, fmt.time(m.ts))),
    h('div', { class: 't' }, crest(A, 's32'), h('span', null, A.short)),
    h('div', { class: 'foot' }, m.live ? h('span', { class: 'badge live' }, t('LIVE {clock}', { clock: m.clock ?? '' })) : h('span', null, fmt.date(m.ts)), h('span', null, m.venue ?? '')));
}

/** Knockout matches of the selected tournament (Argentina), by round. Kept apart from the league-phase table and stats. */
function playoffsSection() {
  if (!S.playoffs.length) return null;
  const order = new Map((S.stages?.stages ?? []).map((st, i) => [st.id, i]));
  const rounds = [...new Set(S.playoffs.map((m) => m.stageId))].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  return h('section', { class: 'col-12' },
    h('div', { class: 'section-title' }, h('h2', null, t('Playoffs')), h('span', null, t('Knockout rounds. They aren’t part of the table.')),
      h('a', { class: 'btn ghost', href: '#/matches', style: { marginLeft: 'auto', height: '30px' } }, t('All matches'))),
    ...rounds.map((id) => {
      const ms = S.playoffs.filter((m) => m.stageId === id).sort((a, b) => a.ts - b.ts);
      return h('div', { class: 'mw-block' }, h('div', { class: 'mw-head' }, h('h3', null, ms[0].stageName ? stageLabel(ms[0].stageName) : t('Knockout')), h('span', null, tn(ms.length, '{n} match', '{n} matches'))), h('div', { class: 'match-cards' }, ms.map(matchCard)));
    }));
}
function resultsSection() {
  const byMw = memo('ov:byMw', () => byMatchweek(finished()));
  const mws = [...byMw.keys()];
  if (!mws.length) return null;
  const mw = mws.at(-1);
  const ms = byMw.get(mw);
  return h('section', { class: 'col-12' },
    h('div', { class: 'section-title' }, h('h2', null, t('Matchweek {n} results', { n: mw })), h('span', null, `${tn(ms.length, '{n} match', '{n} matches')} · ${fmt.dateShort(ms[0].ts)}`),
      h('a', { class: 'btn ghost', href: '#/matches', style: { marginLeft: 'auto', height: '30px' } }, t('All matches'))),
    h('div', { class: 'match-cards' }, ms.map(matchCard)));
}

function fixturesSection() {
  const next = upcoming().slice(0, 6);
  if (!next.length) return null;
  return h('section', { class: 'col-12' },
    h('div', { class: 'section-title' }, h('h2', null, t('Next fixtures')), h('span', null, t('From {date}', { date: fmt.date(next[0].ts) }))),
    h('div', { class: 'match-cards' }, next.map(matchCard)));
}

/* ───────── page ───────── */

export default async function render(ctx) {
  const sm = S.summary;
  const root = h('div', { class: 'page', dataset: { title: t('Overview') } });
  root.append(pageHead({
    eyebrow: seasonTitle(), title: t('Season overview'),
    sub: sm.played ? t('Everything from {n} matches played: standings, form, goals, discipline and results.', { n: fmt.int(sm.played) }) : t('Waiting for the first matches of the season.'),
  }));
  if (!sm.played) { root.append(h('div', { class: 'card' }, empty(t('No finished matches yet. Check back after the first round.')))); return root; }

  /* hero + KPI tiles */
  const hero = h('section', { class: 'card hero col-5' },
    h('div', null,
      h('div', { class: 'label' }, t('Goals in {period}', { period: period() })),
      h('div', { class: 'value' }, fmt.int(sm.goals)),
      h('div', { class: 'sub' }, tn(sm.matchweeks, '{perGame} per game across {matches} matches in {n} matchweek.', '{perGame} per game across {matches} matches in {n} matchweeks.', { perGame: fmt.n2(sm.goalsPg), matches: fmt.int(sm.played) }))),
    segBar([
      { label: t('Home wins'), value: sm.homeWins, color: 'var(--s1)' },
      { label: t('Draws'), value: sm.draws, color: 'var(--surface-3)', ink: 'var(--text-1)' },
      { label: t('Away wins'), value: sm.awayWins, color: 'var(--s2)' },
    ]),
    h('div', { class: 'sub', style: { color: 'var(--text-3)', fontSize: '12.5px' } }, t('{pens} penalties · {og} own goals · {headers} headers · {nil} goalless draws', { pens: sm.penalties, og: sm.ownGoals, headers: sm.headers, nil: sm.nilNil })));
  const tiles = [
    tile({ label: t('Matches played'), value: fmt.int(sm.played), sub: t('Through matchweek {n}', { n: sm.matchweeks }) }),
    tile({ label: t('Goals per game'), value: fmt.n2(sm.goalsPg), sub: t('{home} home · {away} away', { home: fmt.n2(sm.homeGoals / sm.played), away: fmt.n2(sm.awayGoals / sm.played) }) }),
    tile({ label: t('Home wins'), value: fmt.pct(sm.homeWins / sm.played), sub: t('{draws} draws · {away} away wins', { draws: sm.draws, away: sm.awayWins }) }),
    tile({ label: t('Clean sheets'), value: fmt.int(sm.cleanSheets), sub: t('{pct} of team performances', { pct: fmt.pct(sm.cleanSheets / (sm.played * 2)) }) }),
    tile({ label: t('Both teams scored'), value: fmt.pct(sm.btts / sm.played), sub: t('{n} of {total} matches', { n: sm.btts, total: sm.played }) }),
    tile({ label: t('Over 2.5 goals'), value: fmt.pct(sm.o25 / sm.played), sub: t('{n} of {total} matches', { n: sm.o25, total: sm.played }) }),
    tile({ label: t('Cards shown'), value: fmt.int(sm.yellow + sm.red), sub: t('{y} yellow · {r} red', { y: sm.yellow, r: sm.red }) }),
    tile({ label: t('Average attendance'), value: sm.attendanceAvg ? fmt.int(sm.attendanceAvg) : '–', sub: sm.attendanceKnown ? t('Based on {n} of {total} matches with a reported crowd', { n: sm.attendanceKnown, total: sm.played }) : t('No crowd figures reported yet') }),
  ];

  /* scope filter (table + attack/defence chart) */
  const q = ctx?.query ?? {};
  const scope = { venue: ['H', 'A'].includes(q.venue) ? q.venue : 'all', last: q.last === '5' ? 5 : null };
  const scoped = () => memo(`ov:st:${scope.venue}:${scope.last}`, () => standings(S.games, S.teams, { venue: scope.venue, last: scope.last, ...tableOptions() }));
  const scopeText = () => `${{ all: t('Overall'), H: t('Home games only'), A: t('Away games only') }[scope.venue]} · ${scope.last ? { all: t('last {n} games', { n: scope.last }), H: t('last {n} home games', { n: scope.last }), A: t('last {n} away games', { n: scope.last }) }[scope.venue] : t('all games')}`;
  const isOverall = () => scope.venue === 'all' && !scope.last;

  const columns = [
    { key: 'rank', label: '#', align: 'c', width: '48px', defaultDir: 'asc', cell: (r) => r.rank },
    { key: 'team', label: t('Team'), defaultDir: 'asc', sort: (r) => team(r.teamId).name, cell: (r) => teamLink(team(r.teamId), { size: 's20' }) },
    { key: 'P', label: t('P'), title: t('Played'), align: 'r' },
    { key: 'W', label: t('W'), title: t('Won'), align: 'r' },
    { key: 'D', label: t('D'), title: t('Drawn'), align: 'r', hideMobile: true },
    { key: 'L', label: t('L'), title: t('Lost'), align: 'r' },
    { key: 'GF', label: 'GF', title: t('Goals for'), align: 'r', hideMobile: true },
    { key: 'GA', label: t('GA'), title: t('Goals against'), align: 'r', hideMobile: true },
    { key: 'GD', label: t('GD'), title: t('Goal difference'), align: 'r', cell: (r) => fmt.signed(r.GD) },
    { key: 'Pts', label: 'Pts', title: t('Points'), align: 'r', strong: true },
    { key: 'PPG', label: t('PPG'), title: t('Points per game'), align: 'r', hideMobile: true, cell: (r) => fmt.n2(r.PPG) },
    { key: 'CS', label: t('CS'), title: t('Clean sheets'), align: 'r', hideMobile: true },
    { key: 'BTTS', label: t('BTTS'), title: t('Both teams scored'), align: 'r', hideMobile: true },
    { key: 'O25', label: t('O2.5'), title: t('Matches with over 2.5 goals'), align: 'r', hideMobile: true },
    { key: 'form', label: t('Form'), title: t('Last 5 results, oldest to newest'), sort: false, cell: (r) => formPills(r.form) },
  ];
  const zoned = S.groups.length > 1;
  const conf = S.league.groupNoun === 'conference'; // MLS: the "zones" are conferences
  const bandSize = zoned ? S.groups[0].teamIds.length : S.table.length;
  const zoneLegend = h('div', { class: 'tbl-foot' },
    h('span', { class: 'zone-legend' }, zoneBands(tableOptions().zones, bandSize, S.league.zoneLabels).map((b) => h('span', null, h('i', { style: { background: ZONE_COLOR[b.key] } }), b.label))),
    h('span', null, zoned ? (conf ? t('Each conference is ranked on its own. Bands are indicative and shown for the overall table. Ties: goal difference, then goals scored (MLS counts wins first, so a tied pair can differ from the official table).') : t('Each zone is ranked on its own. Bands are indicative and shown for the overall table. Ties: goal difference, then goals scored.')) : S.league.format === 'tournaments' && S.league.groups > 1 ? (conf ? t('Conference tables aren’t available for this season, so all clubs are ranked together. Bands are indicative. Ties: goal difference, then goals scored.') : t('Zone tables aren’t available for this tournament, so all clubs are ranked together. Bands are indicative. Ties: goal difference, then goals scored.')) : t('Zones are indicative and shown for the overall table. Ties: goal difference, then goals scored.')));
  const subEl = h('p', null, scopeText());
  // one table per zone (Argentina), otherwise a single table
  const tablesHost = h('div', { class: 'tbl-groups' });
  const buildTables = () => {
    tablesHost.replaceChildren(...splitByGroup(scoped()).map((part) => {
      const tbl = dataTable({
        columns, rows: part.rows, sort: 'rank', dir: 'asc',
        onRowClick: (r) => { location.hash = href.team(r.teamId); },
        rowAttrs: (r) => (isOverall() && r.zone ? { 'data-zone': r.zone } : {}),
      });
      return part.name ? h('div', { class: 'tbl-group' }, h('div', { class: 'tbl-group-title' }, groupLabel(part.name, S.league.slug), h('span', { class: 'muted' }, ` · ${t('{n} clubs', { n: part.rows.length })}`)), tbl) : tbl;
    }));
  };
  buildTables();
  const tableCard = h('section', { class: 'card col-12' }, h('div', { class: 'card-head' }, h('div', null, h('h3', null, zoned ? (conf ? t('Conference tables') : t('Zone tables')) : t('League table')), subEl)), tablesHost, zoneLegend);

  let scatterEl = scatterCard(scoped(), scopeText());
  const update = () => {
    buildTables();
    subEl.textContent = scopeText();
    const next = scatterCard(scoped(), scopeText());
    scatterEl.replaceWith(next);
    scatterEl = next;
  };
  const filters = h('div', { class: 'filters', style: { marginBottom: 0 } },
    h('span', { class: 'muted', style: muted }, t('Scope')),
    segmented([{ value: 'all', label: t('Overall') }, { value: 'H', label: t('Home') }, { value: 'A', label: t('Away') }], scope.venue, (v) => { scope.venue = v; setQuery({ venue: v === 'all' ? null : v }); update(); }, { label: t('Home or away') }),
    segmented([{ value: '0', label: t('All games') }, { value: '5', label: t('Last 5') }], String(scope.last ?? 0), (v) => { scope.last = v === '5' ? 5 : null; setQuery({ last: scope.last ? '5' : null }); update(); }, { label: t('Range') }),
    h('span', { class: 'muted', style: { fontSize: '12px' } }, t('Applies to the league table and the attack vs defence chart.')));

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
    playoffsSection(),
    resultsSection(),
    fixturesSection());
  root.append(grid);
  return root;
}
