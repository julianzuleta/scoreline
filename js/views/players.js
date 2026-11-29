// Players: leaderboards and charts built only from the timed goal/card events on the scoreboard.
import { h, fmt, crest, teamLink, pageHead, segmented, select, segBar, empty } from '../ui.js';
import { S, memo, team, teamsSorted } from '../state.js';
import { setQuery } from '../router.js';
import { dataTable } from '../components/table.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tip, tipHtml, barStyle } from '../charts.js';
import { playerStats, scorerRace, goalBuckets, leagueGoalBuckets, BUCKETS, completed } from '../stats.js';
import { t, tn } from '../i18n.js';

function loadCss(name) {
  if (document.head.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

const METRICS = ['goals', 'cards', 'ph'];
const allPlayers = () => memo('players:all', () => playerStats(S.matches));
const raceAll = () => memo('players:race', () => scorerRace(S.matches, 60));
const pName = (p) => `${p.short ?? p.name}`;
const legendName = (p) => `${pName(p)} (${team(p.teamId).abbr})`;

/** Stable colour slots: league-wide top 8 keep their slot; extra players (team scope) fill the free ones. */
function assignSlots(list) {
  const order = raceAll().series.slice(0, 8).map((p) => p.key);
  const slots = new Map();
  const used = new Set();
  for (const p of list) {
    const i = order.indexOf(p.key);
    if (i >= 0) { slots.set(p.key, i); used.add(i); }
  }
  let free = 0;
  for (const p of list) {
    if (slots.has(p.key)) continue;
    while (used.has(free)) free++;
    slots.set(p.key, free); used.add(free);
  }
  return slots;
}

/** A card with a figure (non-ECharts) and a table twin. */
function figureCard({ title, subtitle, figure, columns, rows, span }) {
  const body = h('div', { class: 'card-body pad' }, figure);
  const toggle = segmented([{ value: 'figure', label: t('Chart') }, { value: 'table', label: t('Table') }], 'figure', (v) => {
    body.replaceChildren(v === 'figure' ? figure : dataTable({ columns, rows }));
  }, { sm: true, label: t('View') });
  return h('section', { class: `card ${span}` },
    h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), subtitle && h('p', null, subtitle)), toggle),
    body);
}

/* ───────── scope: tiles + charts (depend on the team filter) ───────── */

function scopeContent(teamId) {
  const players = allPlayers().filter((p) => !teamId || p.teamId === teamId);
  const goalsEvents = completed(S.matches).flatMap((m) => m.goals).filter((e) => !teamId || e.teamId === teamId);
  const who = teamId ? team(teamId).short : null; // null = the whole league

  const goalsTotal = players.reduce((s, p) => s + p.goals, 0);
  const scorers = players.filter((p) => p.goals > 0).length;
  const pens = players.reduce((s, p) => s + p.penalties, 0);
  const heads = players.reduce((s, p) => s + p.headers, 0);
  const share = (n) => (goalsTotal ? t('{pct} of player goals', { pct: fmt.pct(n / goalsTotal) }) : t('no goals yet'));
  const tiles = [
    h('div', { class: 'card tile col-3' }, h('div', { class: 'label' }, t('Goals (excl. own goals)')), h('div', { class: 'value' }, fmt.int(goalsTotal)), h('div', { class: 'sub' }, who ? t('Scored for {team}', { team: who }) : t('Scored for the league'))),
    h('div', { class: 'card tile col-3' }, h('div', { class: 'label' }, t('Different scorers')), h('div', { class: 'value' }, fmt.int(scorers)), h('div', { class: 'sub' }, scorers ? t('{n} goals each on average', { n: fmt.n2(goalsTotal / scorers) }) : t('no goals yet'))),
    h('div', { class: 'card tile col-3' }, h('div', { class: 'label' }, t('Penalties scored')), h('div', { class: 'value' }, fmt.int(pens)), h('div', { class: 'sub' }, share(pens))),
    h('div', { class: 'card tile col-3' }, h('div', { class: 'label' }, t('Headed goals')), h('div', { class: 'value' }, fmt.int(heads)), h('div', { class: 'sub' }, share(heads))),
  ];

  return [...tiles, raceCard(teamId), goalTypeCard(goalsEvents, who), bucketCard(teamId), disciplineCard(players, who)];
}

function raceCard(teamId) {
  const race = raceAll();
  const list = race.series.filter((p) => !teamId || p.teamId === teamId).slice(0, 8);
  const slots = assignSlots(list);
  const title = t('Top-scorer race');
  const subtitle = teamId ? t('Cumulative goals by matchweek for {team}. Own goals excluded.', { team: team(teamId).short }) : t('Cumulative goals by matchweek. Own goals excluded.');
  if (!list.length || !race.rounds) {
    return h('section', { class: 'card col-8' }, h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), h('p', null, subtitle))), empty(t('No goals recorded yet.')));
  }
  const mws = Array.from({ length: race.rounds }, (_, i) => t('MW {n}', { n: i + 1 }));
  return chartCard({
    title, subtitle, span: 'col-8', height: 360,
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 104, top: 44, bottom: 6, containLabel: true },
      legend: legendOpt(th, { type: 'scroll', data: list.map(legendName) }),
      tooltip: tip(th, {
        formatter: (ps) => {
          const arr = (Array.isArray(ps) ? ps : [ps]).slice().sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
          return tipHtml(th, arr[0]?.axisValueLabel ?? arr[0]?.axisValue ?? arr[0]?.name ?? '', arr.map((p) => ({ color: p.color, label: p.seriesName, value: String(p.value) })));
        },
      }),
      xAxis: catAxis(th, mws, { boundaryGap: false }),
      yAxis: valAxis(th, { minInterval: 1 }),
      series: list.map((p, i) => {
        const color = th.series[slots.get(p.key)];
        const last = p.data.length - 1;
        return {
          name: legendName(p), type: 'line', symbol: 'none', showSymbol: false,
          lineStyle: { width: 2, color, cap: 'round', join: 'round' },
          itemStyle: { color, borderColor: th.surface, borderWidth: 2 },
          emphasis: { focus: 'series' },
          data: p.data.map((v, j) => (j === last ? { value: v, symbol: 'circle', symbolSize: 8 } : v)),
          // top-3 labels only, and only where the final values differ (tied lines would overprint)
          endLabel: { show: i < 3 && list.slice(0, 3).filter((q) => q.data.at(-1) === p.data.at(-1)).length === 1, formatter: pName(p), color: th.text2, fontSize: 11.5, distance: 8 },
        };
      }),
    }),
    table: () => ({
      columns: [{ key: 'mw', label: t('Matchweek'), sort: false }, ...list.map((p, i) => ({ key: `p${i}`, label: legendName(p), align: 'r', sort: false }))],
      rows: mws.map((label, j) => Object.fromEntries([['mw', label], ...list.map((p, i) => [`p${i}`, p.data[j] ?? 0])])),
    }),
  });
}

function goalTypeCard(events, who) {
  const kinds = [
    { label: t('Open play'), value: events.filter((e) => e.kind === 'goal' && !e.header).length, color: 'var(--s1)' },
    { label: t('Headers'), value: events.filter((e) => e.kind === 'goal' && e.header).length, color: 'var(--s2)' },
    { label: t('Penalties'), value: events.filter((e) => e.kind === 'penGoal').length, color: 'var(--s3)' },
    { label: t('Own goals'), value: events.filter((e) => e.kind === 'ownGoal').length, color: 'var(--s4)', ink: '#0b0b0b' },
  ];
  const total = kinds.reduce((s, k) => s + k.value, 0);
  const figure = total
    ? h('div', null, segBar(kinds), h('p', { class: 'muted', style: { marginTop: '12px', fontSize: '12.5px' } }, t('Open play includes volleys and free kicks. Own goals are credited to the team that benefited.')))
    : empty(t('No goals recorded yet.'));
  return figureCard({
    title: t('How goals are scored'), subtitle: who ? t('All {n} goals credited to {team}', { n: fmt.int(total), team: who }) : t('All {n} goals credited to the league', { n: fmt.int(total) }), span: 'col-4', figure,
    columns: [{ key: 'type', label: t('Type'), sort: false }, { key: 'n', label: t('Goals'), align: 'r', sort: false }, { key: 'share', label: t('Share'), align: 'r', sort: false }],
    rows: kinds.map((k) => ({ type: k.label, n: k.value, share: total ? fmt.pct(k.value / total) : '–' })),
  });
}

function bucketCard(teamId) {
  const games = teamId ? S.games.get(teamId) ?? [] : [];
  const lg = leagueGoalBuckets(S.matches);
  const A = teamId ? goalBuckets(games).for : lg.home;
  const B = teamId ? goalBuckets(games).against : lg.away;
  const names = teamId ? [t('Scored'), t('Conceded')] : [t('Home goals'), t('Away goals')];
  const labels = BUCKETS.map((b) => `${b}'`);
  const peak = (arr) => Math.max(0, ...arr);
  const mk = (th, name, data, color) => ({
    name, type: 'bar', ...barStyle(color), barGap: '12%',
    data: data.map((v) => ({ value: v, label: { show: v > 0 && v === peak(data), position: 'top', color: th.text2, fontSize: 11.5 } })),
  });
  return chartCard({
    title: t('Goals by minute'), subtitle: teamId ? t('{team} goals scored and conceded in each 15-minute window', { team: team(teamId).short }) : t('League-wide goals in each 15-minute window (stoppage time counts in the closing window of each half)'),
    span: 'col-6', height: 300,
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 14, top: 44, bottom: 6, containLabel: true },
      legend: legendOpt(th, { data: names }),
      tooltip: tip(th, {
        axisPointer: { type: 'shadow' },
        formatter: (ps) => { const arr = Array.isArray(ps) ? ps : [ps]; return tipHtml(th, `${arr[0]?.axisValueLabel ?? arr[0]?.axisValue ?? arr[0]?.name ?? ''} min`, arr.map((p) => ({ color: p.color, label: p.seriesName, value: String(p.value) }))); },
      }),
      xAxis: catAxis(th, labels),
      yAxis: valAxis(th, { minInterval: 1 }),
      series: [mk(th, names[0], A, th.series[0]), mk(th, names[1], B, th.series[1])],
    }),
    table: () => ({
      columns: [{ key: 'b', label: t('Minutes'), sort: false }, { key: 'a', label: names[0], align: 'r', sort: false }, { key: 'c', label: names[1], align: 'r', sort: false }],
      rows: labels.map((l, i) => ({ b: l, a: A[i], c: B[i] })),
    }),
  });
}

function disciplineCard(players, who) {
  const top = players.filter((p) => p.yellow + p.red > 0)
    .sort((a, b) => (b.yellow + b.red) - (a.yellow + a.red) || b.red - a.red || a.name.localeCompare(b.name)).slice(0, 10);
  const title = t('Most booked players');
  const n = top.length || 10;
  const subtitle = who ? t('Top {n} by cards for {team}', { n, team: who }) : t('Top {n} by cards for the league', { n });
  const yellowName = t('Yellow'), redName = t('Red');
  if (!top.length) return h('section', { class: 'card col-6' }, h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), h('p', null, subtitle))), empty(t('No cards shown yet.')));
  const labels = top.map((p) => `${pName(p)} · ${team(p.teamId).abbr}`);
  const totals = top.map((p) => p.yellow + p.red);
  return chartCard({
    title, subtitle, span: 'col-6', height: Math.max(260, 52 + top.length * 28),
    option: (th) => baseOption(th, {
      grid: { left: 6, right: 36, top: 36, bottom: 6, containLabel: true },
      legend: legendOpt(th, { data: [yellowName, redName] }),
      tooltip: tip(th, {
        axisPointer: { type: 'shadow' },
        formatter: (ps) => {
          const arr = (Array.isArray(ps) ? ps : [ps]).filter((p) => p.seriesName !== 'Total');
          const i = arr[0]?.dataIndex ?? 0;
          return tipHtml(th, arr[0]?.axisValueLabel ?? arr[0]?.axisValue ?? arr[0]?.name ?? '', [...arr.map((p) => ({ color: p.color, label: p.seriesName, value: String(p.value) })), { label: 'Total', value: String(totals[i] ?? '') }]);
        },
      }),
      xAxis: valAxis(th, { minInterval: 1 }),
      yAxis: catAxis(th, labels, { inverse: true, axisLine: { show: false }, axisLabel: { color: th.text2, fontSize: 12 } }),
      series: [
        { name: yellowName, type: 'bar', stack: 'cards', barMaxWidth: 18, itemStyle: { color: th.warning, borderColor: th.surface, borderWidth: 1 }, data: top.map((p) => ({ value: p.yellow, itemStyle: { borderRadius: p.red > 0 ? 0 : [0, 4, 4, 0] } })) },
        { name: redName, type: 'bar', stack: 'cards', barMaxWidth: 18, itemStyle: { color: th.critical, borderColor: th.surface, borderWidth: 1, borderRadius: [0, 4, 4, 0] }, data: top.map((p) => p.red) },
        { name: 'Total', type: 'bar', stack: 'cards', barMaxWidth: 18, silent: true, itemStyle: { color: 'transparent' }, data: top.map(() => 0), label: { show: true, position: 'right', color: th.text2, fontSize: 12, formatter: (p) => String(totals[p.dataIndex] ?? '') } },
      ],
    }),
    table: () => ({
      columns: [{ key: 'p', label: t('Player'), sort: false }, { key: 't', label: t('Team'), sort: false }, { key: 'y', label: yellowName, align: 'r', sort: false }, { key: 'r', label: redName, align: 'r', sort: false }, { key: 'n', label: 'Total', align: 'r', sort: false }],
      rows: top.map((p, i) => ({ p: p.name, t: team(p.teamId).short, y: p.yellow, r: p.red, n: totals[i] })),
    }),
  });
}

/* ───────── leaderboard ───────── */

function boardCard(st) {
  const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = allPlayers().filter((p) => {
    if (st.team && p.teamId !== st.team) return false;
    if (st.metric === 'goals' && p.goals + p.ownGoals === 0) return false;
    if (st.metric === 'cards' && p.yellow + p.red === 0) return false;
    if (st.metric === 'ph' && p.penalties + p.headers === 0) return false;
    if (words.length) { const blob = `${p.name} ${team(p.teamId).name} ${team(p.teamId).abbr}`.toLowerCase(); if (!words.every((w) => blob.includes(w))) return false; }
    return true;
  }).map((p) => ({ ...p, cards: p.yellow + p.red, ph: p.penalties + p.headers }));

  const num = (key, label, title, extra = {}) => ({ key, label, title, align: 'r', sort: (r) => r[key], cell: (r) => r[key], ...extra });
  const composite = st.metric === 'cards' ? [num('cards', t('Cards'), t('Yellow + red cards'), { strong: true })]
    : st.metric === 'ph' ? [num('ph', t('Pens + headers'), t('Penalties scored + headed goals'), { strong: true })] : [];
  const columns = [
    { key: 'rank', label: '#', sort: false, width: '44px', cell: (_r, i) => h('span', { class: 'muted' }, i + 1) },
    { key: 'name', label: t('Player'), sort: (r) => r.name, strong: true, cell: (r) => r.name },
    { key: 'team', label: t('Team'), sort: (r) => team(r.teamId).short, cell: (r) => teamLink(team(r.teamId), { size: 's20' }) },
    ...composite,
    num('goals', t('Goals'), t('Goals scored (own goals excluded)'), { strong: st.metric === 'goals' }),
    num('penalties', t('Pens'), t('Penalties scored'), { hideMobile: true }),
    num('headers', t('Headers'), t('Headed goals'), { hideMobile: true }),
    num('ownGoals', t('OG'), t('Own goals'), { hideMobile: true }),
    num('yellow', t('Yellow'), t('Yellow cards')),
    num('red', t('Red'), t('Red cards')),
    num('matches', t('Matches'), t('Matches with a recorded goal or card'), { hideMobile: true }),
  ];
  const sort = st.metric === 'cards' ? 'cards' : st.metric === 'ph' ? 'ph' : 'goals';
  const label = { goals: t('goals'), cards: t('cards'), ph: t('penalties + headers') }[st.metric];
  const table = dataTable({ columns, rows, sort, dir: 'desc', pageSize: 20, emptyText: t('No players match these filters.') });
  return h('section', { class: 'card col-12' },
    h('div', { class: 'card-head' }, h('div', null, h('h3', null, t('Player leaderboard')), h('p', null, tn(rows.length, '{n} player · ranked by {metric}. Click any column to re-sort.', '{n} players · ranked by {metric}. Click any column to re-sort.', { n: fmt.int(rows.length), metric: label })))),
    table);
}

export default async function render(ctx) {
  loadCss('players');
  const q = ctx.query ?? {};
  const st = { team: q.team && S.teams.has(q.team) ? q.team : '', metric: METRICS.includes(q.metric) ? q.metric : 'goals', q: q.q ?? '' };

  const page = h('div', { class: 'page', dataset: { title: t('Players') } },
    pageHead({ eyebrow: t('Players'), title: t('Scorers & bookings'), sub: t('Built from the timed goal and card events in every match. Pick a team to focus the charts and the leaderboard.') }));

  if (!allPlayers().length) {
    page.append(h('section', { class: 'card' }, empty(t('No player events are available yet. Scorers and cards appear here once matches have been played.'))));
    return page;
  }

  const scopeEl = h('div', { class: 'grid' });
  const boardEl = h('div', { class: 'grid', style: { marginTop: '16px' } });
  const persist = () => setQuery({ team: st.team, metric: st.metric === 'goals' ? '' : st.metric, q: st.q });
  const drawScope = () => scopeEl.replaceChildren(...scopeContent(st.team));
  const drawBoard = () => boardEl.replaceChildren(boardCard(st));

  const filters = h('div', { class: 'filters' },
    select([{ value: '', label: t('All teams') }, ...teamsSorted().map((tm) => ({ value: tm.id, label: tm.name }))], st.team, (v) => { st.team = v; persist(); drawScope(); drawBoard(); }, { label: t('Team') }),
    segmented([{ value: 'goals', label: t('Goals') }, { value: 'cards', label: t('Cards') }, { value: 'ph', label: t('Penalties & headers') }], st.metric, (v) => { st.metric = v; persist(); drawBoard(); }, { label: t('Leaderboard metric') }),
    h('input', { class: 'search', type: 'search', placeholder: t('Search players or teams…'), 'aria-label': t('Search players'), value: st.q, onInput: (e) => { st.q = e.target.value.trim(); persist(); drawBoard(); } }));

  drawScope(); drawBoard();
  page.append(filters, scopeEl, boardEl,
    h('p', { class: 'muted players-note' }, t('Appearances, assists and minutes played per player need each match’s lineup, which this page doesn’t load. Goals, cards and own goals come from the timed events on the scoreboard, so a player appears here only once they have a recorded goal or card.')));
  return page;
}
