// Compare two clubs: stat bars, percentile radar overlay, points overlay, head-to-head, common opponents.
import { h, fmt, crest, teamLink, formPills, statBars, pageHead, select, sectionTitle, accent, ordinal } from '../ui.js';
import { S, memo, team, teamsSorted, period } from '../state.js';
import { href, openMatch } from '../router.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tipHtml, tokens } from '../charts.js';
import { dataTable } from '../components/table.js';
import { teamProfile, cumulative, radarProfiles, headToHead, commonOpponents } from '../stats.js';

function loadCss(name) {
  if (document.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

const RES = { W: 'Win', D: 'Draw', L: 'Loss' };
const radarAll = () => memo('compare:radar', () => radarProfiles(S.games));
const dot = (slot) => h('i', { class: 'vs-dot', style: { background: `var(--s${slot})` } });

const card = ({ title, sub, span = 'col-12', body, pad = false, head }) => h('section', { class: `card ${span}` },
  h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), sub && h('p', null, sub)), head),
  h('div', { class: pad ? 'card-body pad' : 'card-body' }, body));

const lastDot = (t, color, arr) => arr.map((v, i) => (i === arr.length - 1 ? { value: v, symbol: 'circle', symbolSize: 9, itemStyle: { color, borderColor: t.surface, borderWidth: 2 } } : v));
const lineSeries = (t, name, color, arr, extra = {}) => ({
  name, type: 'line', data: lastDot(t, color, arr), symbol: 'none',
  lineStyle: { width: 2, color, cap: 'round', join: 'round' }, itemStyle: { color }, ...extra,
});

function notEnough() {
  return h('div', { class: 'page', dataset: { title: 'Compare' } },
    pageHead({ eyebrow: 'Compare', title: 'Not enough clubs to compare yet', sub: 'Comparison needs at least two clubs with data.' }),
    h('a', { class: 'btn', href: '#/teams' }, 'Browse clubs'));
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
  const opts = teamsSorted().filter((t) => S.games.has(t.id)).map((t) => ({ value: t.id, label: t.name }));
  const picker = (slot, id) => h('div', { class: 'card picker' },
    crest(team(id), 's48'),
    h('div', { class: 'col' },
      h('div', { class: 'team' }, dot(slot), team(id).name),
      select(opts, id, (v) => (slot === 1 ? go(v, b) : go(a, v)), { label: `Club ${slot}` })));

  const pickRow = h('div', { class: 'compare-pick' }, picker(1, a), h('div', { class: 'vs' }, 'vs'), picker(2, b));
  const head = pageHead({ eyebrow: 'Compare', title: a === b ? 'Compare two clubs' : `${team(a).short} vs ${team(b).short}`, sub: 'Pick any two clubs to line up their season side by side: team stats, style of play, points race, head-to-head and common opponents.' });
  const title = a === b ? 'Compare' : `${team(a).short} vs ${team(b).short}`;

  if (a === b) {
    return h('div', { class: 'page', dataset: { title } }, head, pickRow,
      card({ title: 'Choose two different clubs', pad: true, body: h('div', { class: 'empty' }, 'Both slots point at the same club. Pick another club to start the comparison.') }));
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
      h('div', { class: 'snap-meta' }, `${ordinal(r.rank)} · ${r.W}W ${r.D}D ${r.L}L · ${r.GF}–${r.GA} goals`),
      formPills(r.form, { lg: true })),
    h('div', { class: 'nums' },
      h('div', null, h('b', { class: 'num' }, r.Pts), h('small', null, 'Points')),
      h('div', null, h('b', { class: 'num' }, fmt.signed(r.GD)), h('small', null, 'GD')),
      h('div', null, h('b', { class: 'num' }, fmt.n2(tl.PPG)), h('small', null, 'PPG'))));

  /* mirrored stat bars */
  const P = (v) => (v === null || v === undefined ? '–' : `${v.toFixed(1)}%`);
  const csRate = (p) => (p.P ? p.CS / p.P : null);
  const statRows = [
    { name: 'Points per game', a: pa.PPG, b: pb.PPG, fmt: fmt.n2 },
    { name: 'Goals scored per game', a: pa.gfPg, b: pb.gfPg, fmt: fmt.n2 },
    { name: 'Goals conceded per game', a: pa.gaPg, b: pb.gaPg, fmt: fmt.n2 },
    { name: 'Possession', a: pa.possession, b: pb.possession, fmt: P },
    { name: 'Shots per game', a: pa.shotsPg, b: pb.shotsPg, fmt: fmt.n1 },
    { name: 'Shots on target per game', a: pa.sotPg, b: pb.sotPg, fmt: fmt.n1 },
    { name: 'Shot accuracy', a: pa.shotAccuracy, b: pb.shotAccuracy, fmt: (v) => fmt.pct(v) },
    { name: 'Conversion', a: pa.conversion, b: pb.conversion, fmt: (v) => fmt.pct(v, 1) },
    { name: 'Corners per game', a: pa.cornersPg, b: pb.cornersPg, fmt: fmt.n1 },
    { name: 'Fouls per game', a: pa.foulsPg, b: pb.foulsPg, fmt: fmt.n1 },
    { name: 'Cards per game', a: pa.cardsPg, b: pb.cardsPg, fmt: fmt.n2 },
    { name: 'Clean sheets', a: csRate(pa), b: csRate(pb), fmt: (v) => fmt.pct(v) },
  ];
  const statsCard = card({
    title: 'Team stats', sub: 'Season averages per game. Bar length shows each club’s share of the pair’s combined total.', span: 'col-5', pad: true,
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
    title: 'Style of play', subtitle: 'Percentile rank among all clubs (100 = best; goals conceded, shots faced and cards are inverted).',
    height: 420, span: 'col-7',
    option: (t) => {
      const detail = (rows) => rows.map((r) => ({ label: r.label, value: `${show(r)} · ${r.pct === null ? 'n/a' : `${Math.round(r.pct)}th pct`}` }));
      const entry = (name, rows, color) => ({ name, value: rows.map((r) => Math.round(r.pct ?? 0)), rows: detail(rows), lineStyle: { color, width: 2 }, itemStyle: { color, borderColor: t.surface, borderWidth: 2 }, areaStyle: { color, opacity: 0.12 } });
      return baseOption(t, {
        legend: legendOpt(t, { data: [A.short, B.short] }),
        tooltip: { trigger: 'item', formatter: (p) => tipHtml(t, p?.name ?? '', p?.data?.rows ?? []) },
        radar: {
          indicator: rowsA.map((r) => ({ name: r.label, max: 100 })), center: ['50%', '57%'], radius: '64%', splitNumber: 4, shape: 'polygon',
          axisName: { color: t.text2, fontSize: 11.5 }, splitLine: { lineStyle: { color: t.grid, width: 1 } }, splitArea: { show: false }, axisLine: { lineStyle: { color: t.grid } },
        },
        series: [{ type: 'radar', symbol: 'circle', symbolSize: 8, data: [entry(A.short, rowsA, t.series[0]), entry(B.short, rowsB, t.series[1])] }],
      });
    },
    table: () => ({
      columns: [{ key: 'm', label: 'Metric', sort: false }, { key: 'a', label: A.short, align: 'r', sort: false }, { key: 'pa', label: `${A.abbr} pct`, align: 'r', sort: false }, { key: 'b', label: B.short, align: 'r', sort: false }, { key: 'pb', label: `${B.abbr} pct`, align: 'r', sort: false }],
      rows: rowsA.map((r, i) => ({ m: r.label, a: show(r), pa: r.pct === null ? '–' : Math.round(r.pct), b: rowsB[i] ? show(rowsB[i]) : '–', pb: rowsB[i]?.pct == null ? '–' : Math.round(rowsB[i].pct) })),
    }),
  });

  /* points overlay */
  const ca = cumulative(ga, (g) => g.pts), cb = cumulative(gb, (g) => g.pts);
  const maxN = Math.max(ca.length, cb.length);
  const pointsCard = chartCard({
    title: 'Points race', subtitle: 'Running points total after each club’s n-th game.',
    height: 340, span: 'col-6',
    option: (t) => baseOption(t, {
      grid: { top: 40, left: 6, right: 16, bottom: 6, containLabel: true },
      legend: legendOpt(t, { data: [A.short, B.short] }),
      tooltip: {
        trigger: 'axis',
        formatter: (ps) => {
          const list = Array.isArray(ps) ? ps : [ps];
          return tipHtml(t, `After game ${(list[0]?.dataIndex ?? 0) + 1}`, list.filter((p) => p.value !== null && p.value !== undefined).map((p) => ({ color: p.color, label: p.seriesName, value: fmt.int(p.value) })));
        },
      },
      xAxis: catAxis(t, Array.from({ length: maxN }, (_, i) => i + 1)),
      yAxis: valAxis(t, { minInterval: 1 }),
      series: [lineSeries(t, A.short, t.series[0], ca), lineSeries(t, B.short, t.series[1], cb)],
    }),
    table: () => ({
      columns: [{ key: 'n', label: 'Game', sort: false }, { key: 'a', label: A.short, align: 'r', sort: false }, { key: 'b', label: B.short, align: 'r', sort: false }],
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
    title: 'Head to head', span: 'col-6',
    sub: meetings.length ? `${A.short} ${w.a}W · ${w.d}D · ${w.b}W ${B.short} · goals ${w.ga}–${w.gb}` : `Meetings in ${period()}`,
    body: meetings.length
      ? h('ul', { class: 'rank-list' }, meetings.map((m) => h('li', { class: 'clickable', tabindex: 0, onClick: () => openMatch(m.id), onKeydown: (e) => { if (e.key === 'Enter') openMatch(m.id); } },
        h('span', { class: 'n' }, m.matchweek ? `MW${m.matchweek}` : ''),
        h('span', { class: 'main' }, h('b', null, `${team(m.home.id).short} v ${team(m.away.id).short}`), h('small', null, `${fmt.dateLong(m.ts)}${m.venue ? ` · ${m.venue}` : ''}`)),
        h('span', { class: 'val' }, `${m.home.score}–${m.away.score}`))))
      : h('div', { class: 'empty' }, `${A.short} and ${B.short} haven’t met in ${period()}.`),
  });

  /* common opponents */
  const results = (games) => h('span', null, games.map((g) => h('span', { class: 'res-line' },
    h('span', { class: `pill ${g.result}`, title: RES[g.result] }, g.result), `${g.gf}–${g.ga}`, h('small', null, g.venue === 'H' ? 'home' : 'away'))));
  const common = commonOpponents(S.games, a, b)
    .map((c) => ({ ...c, opp: team(c.oppId), ptsA: c.a.reduce((s, g) => s + g.pts, 0), ptsB: c.b.reduce((s, g) => s + g.pts, 0) }))
    .sort((x, y) => x.opp.name.localeCompare(y.opp.name));
  const totalA = common.reduce((s, c) => s + c.ptsA, 0), totalB = common.reduce((s, c) => s + c.ptsB, 0);
  const commonCard = card({
    title: 'Common opponents', span: 'col-12',
    sub: common.length ? `Against the ${common.length} clubs both have faced: ${A.short} ${totalA} pts, ${B.short} ${totalB} pts.` : 'Clubs both teams have played this season',
    body: common.length ? dataTable({
      columns: [
        { key: 'opp', label: 'Opponent', sort: (c) => c.opp.name, cell: (c) => teamLink(c.opp, { size: 's20' }) },
        { key: 'a', label: A.short, sort: (c) => c.ptsA, cell: (c) => results(c.a) },
        { key: 'pa', label: `${A.abbr} pts`, align: 'r', sort: (c) => c.ptsA, hideMobile: true, cell: (c) => c.ptsA },
        { key: 'b', label: B.short, sort: (c) => c.ptsB, cell: (c) => results(c.b) },
        { key: 'pb', label: `${B.abbr} pts`, align: 'r', sort: (c) => c.ptsB, hideMobile: true, cell: (c) => c.ptsB },
      ],
      rows: common, sort: 'opp', dir: 'asc',
    }) : h('div', { class: 'empty' }, 'No common opponents yet.'),
  });

  return h('div', { class: 'page', dataset: { title } }, head, pickRow,
    h('div', { class: 'grid' }, snap(1, A, ra, pa), snap(2, B, rb, pb)),
    sectionTitle('Side by side'),
    h('div', { class: 'grid' }, statsCard, radarCard, pointsCard, h2h),
    sectionTitle('Common ground'),
    h('div', { class: 'grid' }, commonCard));
}
