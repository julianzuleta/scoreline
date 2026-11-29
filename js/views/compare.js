// Compare two clubs: stat bars, percentile radar overlay, points overlay, head-to-head, common opponents.
import { h, fmt, crest, teamLink, formPills, statBars, pageHead, select, sectionTitle, accent, ordinal } from '../ui.js';
import { t } from '../i18n.js';
import { S, memo, team, teamsSorted, period } from '../state.js';
import { href, openMatch } from '../router.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tipHtml, tokens, isNarrow } from '../charts.js';
import { dataTable } from '../components/table.js';
import { teamProfile, cumulative, radarProfiles, headToHead, commonOpponents } from '../stats.js';

function loadCss(name) {
  if (document.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

const res = (r) => ({ W: t('Win'), D: t('Draw'), L: t('Loss') })[r];
const radarAll = () => memo('compare:radar', () => radarProfiles(S.games));
const dot = (slot) => h('i', { class: 'vs-dot', style: { background: `var(--s${slot})` } });

const card = ({ title, sub, span = 'col-12', body, pad = false, head }) => h('section', { class: `card ${span}` },
  h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), sub && h('p', null, sub)), head),
  h('div', { class: pad ? 'card-body pad' : 'card-body' }, body));

const lastDot = (th, color, arr) => arr.map((v, i) => (i === arr.length - 1 ? { value: v, symbol: 'circle', symbolSize: 9, itemStyle: { color, borderColor: th.surface, borderWidth: 2 } } : v));
const lineSeries = (th, name, color, arr, extra = {}) => ({
  name, type: 'line', data: lastDot(th, color, arr), symbol: 'none',
  lineStyle: { width: 2, color, cap: 'round', join: 'round' }, itemStyle: { color }, ...extra,
});

function notEnough() {
  return h('div', { class: 'page', dataset: { title: t('Compare') } },
    pageHead({ eyebrow: t('Compare'), title: t('Not enough clubs to compare yet'), sub: t('Comparison needs at least two clubs with data.') }),
    h('a', { class: 'btn', href: '#/teams' }, t('Browse clubs')));
}

export default async function render(ctx) {
  loadCss('team');
  const ranked = S.table.map((r) => r.teamId);
  if (ranked.length < 2) return notEnough();

  const param = (i, key) => {
    const v = String(ctx.route.params[i] ?? ctx.query[key] ?? '');
    return S.teams.has(v) && S.games.has(v) ? v : null;
  };
  let a = param(0, 'a');
  let b = param(1, 'b');
  if (!a) a = ranked.find((x) => x !== b);
  if (!b) b = ranked.find((x) => x !== a);

  const go = (x, y) => { location.hash = href.compare(x, y); };
  const opts = teamsSorted().filter((tm) => S.games.has(tm.id)).map((tm) => ({ value: tm.id, label: tm.name }));
  const picker = (slot, id) => h('div', { class: 'card picker' },
    crest(team(id), 's48'),
    h('div', { class: 'col' },
      h('div', { class: 'team' }, dot(slot), team(id).name),
      select(opts, id, (v) => (slot === 1 ? go(v, b) : go(a, v)), { label: t('Club {n}', { n: slot }) })));

  const pickRow = h('div', { class: 'compare-pick' }, picker(1, a), h('div', { class: 'vs' }, 'vs'), picker(2, b));
  const head = pageHead({ eyebrow: t('Compare'), title: a === b ? t('Compare two clubs') : `${team(a).short} vs ${team(b).short}`, sub: t('Pick any two clubs to line up their season side by side: team stats, style of play, points race, head-to-head and common opponents.') });
  const title = a === b ? t('Compare') : `${team(a).short} vs ${team(b).short}`;

  if (a === b) {
    return h('div', { class: 'page', dataset: { title } }, head, pickRow,
      card({ title: t('Choose two different clubs'), pad: true, body: h('div', { class: 'empty' }, t('Both slots point at the same club. Pick another club to start the comparison.')) }));
  }

  const A = team(a), B = team(b);
  const ga = S.games.get(a) ?? [], gb = S.games.get(b) ?? [];
  const pa = teamProfile(ga), pb = teamProfile(gb);
  const ra = S.table.find((r) => r.teamId === a), rb = S.table.find((r) => r.teamId === b);
  const surface = tokens().surface;

  /* two compact headers */
  const snap = (slot, tm, r, tl) => h('section', { class: 'card team-snap col-6', style: (accent(tm, surface) ? `--accent:${accent(tm, surface)}` : undefined) },
    crest(tm, 's72'),
    h('div', null,
      h('h2', null, dot(slot), teamLink(tm, { name: 'full' })),
      h('div', { class: 'snap-meta' }, t('{rank} · {w}W {d}D {l}L · {gf}–{ga} goals', { rank: ordinal(r.rank), w: r.W, d: r.D, l: r.L, gf: r.GF, ga: r.GA })),
      formPills(r.form, { lg: true })),
    h('div', { class: 'nums' },
      h('div', null, h('b', { class: 'num' }, r.Pts), h('small', null, t('Points'))),
      h('div', null, h('b', { class: 'num' }, fmt.signed(r.GD)), h('small', null, t('GD'))),
      h('div', null, h('b', { class: 'num' }, fmt.n2(tl.PPG)), h('small', null, t('PPG')))));

  /* mirrored stat bars */
  const P = (v) => (v === null || v === undefined ? '–' : fmt.pctRaw(v, 1));
  const csRate = (p) => (p.P ? p.CS / p.P : null);
  const statRows = [
    { name: t('Points per game'), a: pa.PPG, b: pb.PPG, fmt: fmt.n2 },
    { name: t('Goals scored per game'), a: pa.gfPg, b: pb.gfPg, fmt: fmt.n2 },
    { name: t('Goals conceded per game'), a: pa.gaPg, b: pb.gaPg, fmt: fmt.n2 },
    { name: t('Possession'), a: pa.possession, b: pb.possession, fmt: P },
    { name: t('Shots per game'), a: pa.shotsPg, b: pb.shotsPg, fmt: fmt.n1 },
    { name: t('Shots on target per game'), a: pa.sotPg, b: pb.sotPg, fmt: fmt.n1 },
    { name: t('Shot accuracy'), a: pa.shotAccuracy, b: pb.shotAccuracy, fmt: (v) => fmt.pct(v) },
    { name: t('Conversion'), a: pa.conversion, b: pb.conversion, fmt: (v) => fmt.pct(v, 1) },
    { name: t('Corners per game'), a: pa.cornersPg, b: pb.cornersPg, fmt: fmt.n1 },
    { name: t('Fouls per game'), a: pa.foulsPg, b: pb.foulsPg, fmt: fmt.n1 },
    { name: t('Cards per game'), a: pa.cardsPg, b: pb.cardsPg, fmt: fmt.n2 },
    { name: t('Clean sheets'), a: csRate(pa), b: csRate(pb), fmt: (v) => fmt.pct(v) },
  ];
  const statsCard = card({
    title: t('Team stats'), sub: t('Season averages per game. Bar length shows each club’s share of the pair’s combined total.'), span: 'col-5', pad: true,
    body: h('div', null,
      h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '12px', marginBottom: '14px', fontWeight: 650 } },
        h('span', { class: 'team' }, dot(1), A.short), h('span', { class: 'team' }, B.short, dot(2))),
      statBars(statRows, { colorA: 'var(--s1)', colorB: 'var(--s2)' })),
  });

  /* radar overlay (percentile rank among all clubs) */
  const { radar } = radarAll();
  const rowsA = radar.get(a) ?? [], rowsB = radar.get(b) ?? [];
  const show = (r) => (r.value === null ? '–' : r.fmt(r.value));
  const radarCard = chartCard({
    title: t('Style of play'), subtitle: t('Percentile rank among all clubs (100 = best; goals conceded, shots faced and cards are inverted).'),
    height: 420, span: 'col-7',
    option: (th, chart) => {
      const detail = (rows) => rows.map((r) => ({ label: t(r.label), value: `${show(r)} · ${r.pct === null ? t('n/a') : t('{n}th pct', { n: Math.round(r.pct) })}` }));
      const entry = (name, rows, color) => ({ name, value: rows.map((r) => Math.round(r.pct ?? 0)), rows: detail(rows), lineStyle: { color, width: 2 }, itemStyle: { color, borderColor: th.surface, borderWidth: 2 }, areaStyle: { color, opacity: 0.12 } });
      return baseOption(th, {
        legend: legendOpt(th, { data: [A.short, B.short] }),
        tooltip: { trigger: 'item', formatter: (p) => tipHtml(th, p?.name ?? '', p?.data?.rows ?? []) },
        radar: {
          indicator: rowsA.map((r) => ({ name: t(r.label), max: 100 })), center: ['50%', '57%'], radius: isNarrow(chart, 420) ? '40%' : isNarrow(chart, 520) ? '48%' : '64%', splitNumber: 4, shape: 'polygon',
          axisName: { color: th.text2, fontSize: isNarrow(chart, 420) ? 10 : 11.5 }, splitLine: { lineStyle: { color: th.grid, width: 1 } }, splitArea: { show: false }, axisLine: { lineStyle: { color: th.grid } },
        },
        series: [{ type: 'radar', symbol: 'circle', symbolSize: 8, data: [entry(A.short, rowsA, th.series[0]), entry(B.short, rowsB, th.series[1])] }],
      });
    },
    table: () => ({
      columns: [{ key: 'm', label: t('Metric'), sort: false }, { key: 'a', label: A.short, align: 'r', sort: false }, { key: 'pa', label: t('{abbr} pct', { abbr: A.abbr }), align: 'r', sort: false }, { key: 'b', label: B.short, align: 'r', sort: false }, { key: 'pb', label: t('{abbr} pct', { abbr: B.abbr }), align: 'r', sort: false }],
      rows: rowsA.map((r, i) => ({ m: t(r.label), a: show(r), pa: r.pct === null ? '–' : Math.round(r.pct), b: rowsB[i] ? show(rowsB[i]) : '–', pb: rowsB[i]?.pct == null ? '–' : Math.round(rowsB[i].pct) })),
    }),
  });

  /* points overlay */
  const ca = cumulative(ga, (g) => g.pts), cb = cumulative(gb, (g) => g.pts);
  const maxN = Math.max(ca.length, cb.length);
  const pointsCard = chartCard({
    title: t('Points race'), subtitle: t('Running points total after each club’s n-th game.'),
    height: 340, span: 'col-6',
    option: (th) => baseOption(th, {
      grid: { top: 40, left: 6, right: 16, bottom: 6, containLabel: true },
      legend: legendOpt(th, { data: [A.short, B.short] }),
      tooltip: {
        trigger: 'axis',
        formatter: (ps) => {
          const list = Array.isArray(ps) ? ps : [ps];
          return tipHtml(th, t('After game {n}', { n: (list[0]?.dataIndex ?? 0) + 1 }), list.filter((p) => p.value !== null && p.value !== undefined).map((p) => ({ color: p.color, label: p.seriesName, value: fmt.int(p.value) })));
        },
      },
      xAxis: catAxis(th, Array.from({ length: maxN }, (_, i) => i + 1)),
      yAxis: valAxis(th, { minInterval: 1 }),
      series: [lineSeries(th, A.short, th.series[0], ca), lineSeries(th, B.short, th.series[1], cb)],
    }),
    table: () => ({
      columns: [{ key: 'n', label: t('Game'), sort: false }, { key: 'a', label: A.short, align: 'r', sort: false }, { key: 'b', label: B.short, align: 'r', sort: false }],
      rows: Array.from({ length: maxN }, (_, i) => ({ n: i + 1, a: ca[i] ?? '–', b: cb[i] ?? '–' })),
    }),
  });

  /* head to head */
  const meetings = headToHead(S.matches, a, b);
  const w = { a: 0, b: 0, d: 0, ga: 0, gb: 0 };
  for (const m of meetings) {
    const sa = m.home.id === a ? m.home.score : m.away.score, sb = m.home.id === a ? m.away.score : m.home.score;
    w.ga += sa; w.gb += sb;
    if (sa > sb) w.a++; else if (sa < sb) w.b++; else w.d++;
  }
  const h2h = card({
    title: t('Head to head'), span: 'col-6',
    sub: meetings.length ? t('{a} {wa}W · {d}D · {wb}W {b} · goals {ga}–{gb}', { a: A.short, wa: w.a, d: w.d, wb: w.b, b: B.short, ga: w.ga, gb: w.gb }) : t('Meetings in {period}', { period: period() }),
    body: meetings.length
      ? h('ul', { class: 'rank-list' }, meetings.map((m) => h('li', { class: 'clickable', tabindex: 0, onClick: () => openMatch(m.id), onKeydown: (e) => { if (e.key === 'Enter') openMatch(m.id); } },
        h('span', { class: 'n' }, m.matchweek ? t('MW{n}', { n: m.matchweek }) : ''),
        h('span', { class: 'main' }, h('b', null, t('{home} v {away}', { home: team(m.home.id).short, away: team(m.away.id).short })), h('small', null, `${fmt.dateLong(m.ts)}${m.venue ? ` · ${m.venue}` : ''}`)),
        h('span', { class: 'val' }, `${m.home.score}–${m.away.score}`))))
      : h('div', { class: 'empty' }, t('{a} and {b} haven’t met in {period}.', { a: A.short, b: B.short, period: period() })),
  });

  /* common opponents */
  const results = (games) => h('span', null, games.map((g) => h('span', { class: 'res-line' },
    h('span', { class: `pill ${g.result}`, title: res(g.result) }, t(g.result)), `${g.gf}–${g.ga}`, h('small', null, g.venue === 'H' ? t('home') : t('away')))));
  const common = commonOpponents(S.games, a, b)
    .map((c) => ({ ...c, opp: team(c.oppId), ptsA: c.a.reduce((s, g) => s + g.pts, 0), ptsB: c.b.reduce((s, g) => s + g.pts, 0) }))
    .sort((x, y) => x.opp.name.localeCompare(y.opp.name));
  const totalA = common.reduce((s, c) => s + c.ptsA, 0), totalB = common.reduce((s, c) => s + c.ptsB, 0);
  const commonCard = card({
    title: t('Common opponents'), span: 'col-12',
    sub: common.length ? t('Against the {n} clubs both have faced: {a} {pa} pts, {b} {pb} pts.', { n: common.length, a: A.short, pa: totalA, b: B.short, pb: totalB }) : t('Clubs both teams have played this season'),
    body: common.length ? dataTable({
      columns: [
        { key: 'opp', label: t('Opponent'), sort: (c) => c.opp.name, cell: (c) => teamLink(c.opp, { size: 's20' }) },
        { key: 'a', label: A.short, sort: (c) => c.ptsA, cell: (c) => results(c.a) },
        { key: 'pa', label: `${A.abbr} pts`, align: 'r', sort: (c) => c.ptsA, hideMobile: true, cell: (c) => c.ptsA },
        { key: 'b', label: B.short, sort: (c) => c.ptsB, cell: (c) => results(c.b) },
        { key: 'pb', label: `${B.abbr} pts`, align: 'r', sort: (c) => c.ptsB, hideMobile: true, cell: (c) => c.ptsB },
      ],
      rows: common, sort: 'opp', dir: 'asc',
    }) : h('div', { class: 'empty' }, t('No common opponents yet.')),
  });

  return h('div', { class: 'page', dataset: { title } }, head, pickRow,
    h('div', { class: 'grid' }, snap(1, A, ra, pa), snap(2, B, rb, pb)),
    sectionTitle(t('Side by side')),
    h('div', { class: 'grid' }, statsCard, radarCard, pointsCard, h2h),
    sectionTitle(t('Common ground')),
    h('div', { class: 'grid' }, commonCard));
}
