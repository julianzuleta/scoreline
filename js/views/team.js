// Team page: hero, season snapshot, game-state, trend charts, match log, scorers, next fixtures.
import { h, fmt, crest, teamLink, formPills, tile, segBar, segmented, sectionTitle, pageHead, accent, ordinal } from '../ui.js';
import { t, tn, groupLabel } from '../i18n.js';
import { S, memo, team, rankOf, upcoming, seasonTitle, period } from '../state.js';
import { href, openMatch, setQuery } from '../router.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tipHtml, tokens, disposeCharts, isNarrow } from '../charts.js';
import { dataTable } from '../components/table.js';
import {
  tally, teamProfile, gameState, goalBuckets, BUCKETS, cumulative, rolling,
  STREAKS, streak, radarProfiles, strengthOfSchedule, playerStats,
} from '../stats.js';

function loadCss(name) {
  if (document.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

/* ───────────────────────── helpers ───────────────────────── */

// (built at call time so they follow the active language)
const venues = () => [{ value: 'all', label: t('Overall') }, { value: 'H', label: t('Home') }, { value: 'A', label: t('Away') }];
const unit = (v) => ({ all: t('games'), H: t('home games'), A: t('away games') })[v];
const unit1 = (v) => ({ all: t('game'), H: t('home game'), A: t('away game') })[v];
const filterGames = (games, venue) => (venue === 'all' ? games : games.filter((g) => g.venue === venue));
const rate = (n, p) => (p ? n / p : null);
const pct = (v, d = 0) => fmt.pct(v, d);
const oppLabel = (g) => (g.venue === 'H' ? `vs ${team(g.oppId).short}` : t('at {team}', { team: team(g.oppId).short }));
const res = (r) => ({ W: t('Win'), D: t('Draw'), L: t('Loss') })[r];

/** teamProfile + per-game rates for the "x % of games" tiles. */
function metrics(games) {
  const p = teamProfile(games);
  return {
    ...p,
    csPct: rate(p.CS, p.P), ftsPct: rate(p.FTS, p.P), bttsPct: rate(p.BTTS, p.P),
    o15: rate(p.O15, p.P), o25: rate(p.O25, p.P), o35: rate(p.O35, p.P), wtnPct: rate(p.WTN, p.P),
  };
}
const LG_KEYS = ['PPG', 'gfPg', 'gaPg', 'possession', 'shotsPg', 'sotPg', 'shotAccuracy', 'conversion', 'savePct',
  'cornersPg', 'cornersAgainstPg', 'foulsPg', 'foulsAgainstPg', 'cardsPg', 'avgRest', 'csPct', 'ftsPct', 'bttsPct',
  'o15', 'o25', 'o35', 'wtnPct', 'lateFor', 'lateAgainst'];

/** League-average of each metric across clubs, for the same venue slice. */
const leagueAvg = (venue) => memo(`team:lgavg:${venue}`, () => {
  const all = [...S.games.values()].map((gs) => filterGames(gs, venue)).filter((g) => g.length).map(metrics);
  const out = {};
  for (const k of LG_KEYS) {
    const v = all.map((m) => m[k]).filter((x) => x !== null && x !== undefined && Number.isFinite(x));
    out[k] = v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
  }
  return out;
});

/** Average cumulative points of the league after each club's n-th game (of this venue slice). */
const leaguePace = (venue) => memo(`team:pace:${venue}`, () => {
  const cums = [...S.games.values()].map((gs) => cumulative(filterGames(gs, venue), (g) => g.pts)).filter((c) => c.length);
  const maxN = Math.max(0, ...cums.map((c) => c.length));
  return Array.from({ length: maxN }, (_, i) => {
    const v = cums.filter((c) => c.length > i).map((c) => c[i]);
    return v.reduce((s, x) => s + x, 0) / v.length;
  });
});

const radarFor = (venue) => memo(`team:radar:${venue}`, () => radarProfiles(new Map(
  [...S.games].map(([id, gs]) => [id, filterGames(gs, venue)]).filter(([, gs]) => gs.length))));

const ppgByTeam = () => memo('team:ppg', () => new Map([...S.games].map(([id, gs]) => [id, tally(gs).PPG])));
const sosOverall = () => memo('team:sos', () => strengthOfSchedule(S.games));

/** "League avg 1.20" sub-line for a tile (or "League avg rate …" for rates). */
const subLg = (lg, key, f, asRate = false) => {
  if (lg[key] === null || lg[key] === undefined) return null;
  return asRate ? t('League avg rate {value}', { value: f(lg[key]) }) : t('League avg {value}', { value: f(lg[key]) });
};

const card = ({ title, sub, span = 'col-12', body, pad = false, foot }) => h('section', { class: `card ${span}` },
  h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), sub && h('p', null, sub))),
  h('div', { class: pad ? 'card-body pad' : 'card-body' }, body),
  foot && h('div', { class: 'card-foot' }, foot));

const emptyCard = (title, msg, span) => card({ title, span, pad: true, body: h('div', { class: 'empty' }, msg) });

const bigStat = (value, label) => h('div', null, h('b', { class: 'num' }, value), h('small', null, label));

/* line series with only the latest point marked (≥8px, 2px surface ring) */
const lastDot = (th, color, arr) => arr.map((v, i) => (i === arr.length - 1 ? { value: v, symbol: 'circle', symbolSize: 9, itemStyle: { color, borderColor: th.surface, borderWidth: 2 } } : v));
const lineSeries = (th, name, color, arr, extra = {}) => ({
  name, type: 'line', data: lastDot(th, color, arr), symbol: 'none',
  lineStyle: { width: 2, color, cap: 'round', join: 'round' }, itemStyle: { color }, ...extra,
});
const axisName = (th, name) => ({ name, nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: th.text3, fontSize: 11.5 } });
const top = () => ({ top: 40, left: 6, right: 16, bottom: 6, containLabel: true });
const awayMark = () => t('(A)'); // marks away games on a fixture axis

/* ───────────────────────── page ───────────────────────── */

function notFound(id) {
  return h('div', { class: 'page', dataset: { title: t('Club not found') } },
    pageHead({ eyebrow: t('Clubs'), title: t('We couldn’t find that club'), sub: t('There’s no club with id “{id}” in the loaded data.', { id }) }),
    h('a', { class: 'btn primary', href: '#/teams' }, t('Browse all clubs')));
}

export default async function render(ctx) {
  loadCss('team');
  const id = String(ctx.route.params[0] ?? '');
  const tm = S.teams.get(id);
  if (!tm) return notFound(id);

  const VENUES = venues();
  const all = S.games.get(id) ?? [];
  const row = S.table.find((r) => r.teamId === id);
  const total = row ?? { ...tally([]), rank: null };
  const acc = accent(tm, tokens().surface);
  const club = (th) => accent(tm, th.surface) ?? th.series[0];
  let venue = ['H', 'A'].includes(ctx.query.venue) ? ctx.query.venue : 'all';

  /* hero */
  const hero = h('section', { class: 'card team-hero', style: acc ? `--accent:${acc}` : undefined },
    crest(tm, 's96'),
    h('div', null,
      h('div', { class: 'eyebrow' }, seasonTitle()),
      h('h1', null, tm.name),
      h('div', { class: 'kicker' },
        total.rank ? h('span', { class: 'badge' }, row?.group
          ? t('{rank} in {group} · {pts} pts', { rank: ordinal(total.rank), group: groupLabel(row.group, S.league.slug), pts: total.Pts })
          : `${ordinal(total.rank)} · ${total.Pts} pts`) : null,
        h('span', { class: 'badge' }, t('{w}W {d}D {l}L', { w: total.W, d: total.D, l: total.L })),
        total.form?.length ? formPills(total.form, { lg: true }) : null)),
    h('div', { class: 'big' }, bigStat(total.Pts, t('Points')), bigStat(fmt.signed(total.GD), t('Goal diff')), bigStat(fmt.n2(total.PPG), t('Pts / game'))));

  const backRow = h('div', { class: 'back-row' },
    h('a', { class: 'btn ghost', href: '#/teams' }, t('← All clubs')),
    h('a', { class: 'btn', href: href.compare(id) }, t('Compare with another club →')));

  /* the single filter row */
  const count = h('span', { class: 'muted', style: { fontSize: '12.5px' } });
  const filters = h('div', { class: 'filters' },
    h('span', { class: 'muted', style: { fontSize: '12.5px', fontWeight: 500 } }, t('Show')),
    segmented(VENUES, venue, (v) => { venue = v; setQuery({ venue: v === 'all' ? null : v }); paint(true); }, { label: t('Home or away') }),
    h('span', { class: 'spacer' }), count);

  const body = h('div');
  function paint(redraw = false) {
    const games = filterGames(all, venue);
    count.textContent = t('{n} {unit} · tiles, game state, trends and match log follow this filter', { n: games.length, unit: games.length === 1 ? unit1(venue) : unit(venue) });
    if (redraw) disposeCharts(); // every chart on this page lives in `body`
    body.replaceChildren(...(games.length ? buildBody(games) : [card({ title: t('Nothing here yet'), pad: true, body: h('div', { class: 'empty' }, t('{team} haven’t played any {games} yet.', { team: tm.short, games: unit(venue) })) })]));
  }

  /* ───────── sections ───────── */
  function buildBody(games) {
    const m = metrics(games);
    const lg = leagueAvg(venue);
    const slice = venue === 'all' ? t('Results') : t('Results ({games})', { games: unit(venue) });
    const sections = [];
    const grid = (...kids) => h('div', { class: 'grid' }, ...kids);

    /* — snapshot — */
    const homeM = metrics(filterGames(all, 'H')), awayM = metrics(filterGames(all, 'A'));
    const rec = (x) => (x.P ? `${x.W}-${x.D}-${x.L}` : '–');
    const ppg = ppgByTeam();
    const sosVal = venue === 'all' ? sosOverall().get(id) : (games.reduce((s, g) => s + (ppg.get(g.oppId) ?? 0), 0) / games.length);
    const sosRank = (() => {
      const vals = [...sosOverall().entries()].filter(([, v]) => v !== null).sort((a, b) => b[1] - a[1]);
      const i = vals.findIndex(([k]) => k === id);
      return i >= 0 ? t('{rank} toughest of {total}', { rank: ordinal(i + 1), total: vals.length }) : null;
    })();
    const streakRows = Object.values(STREAKS).map((def) => {
      const s = streak(all, def.test);
      return { label: t(def.label), current: s.current, longest: s.longest, when: s.longest ? t('games {from}–{to}', { from: s.from, to: s.to }) : '–' };
    });

    sections.push(sectionTitle(t('Season snapshot'), venue === 'all'
      ? `${m.P} ${unit(venue)}`
      : t('{n} {unit} · splits below are always overall', { n: m.P, unit: unit(venue) })));
    sections.push(grid(
      card({
        title: slice, sub: t('{p} played · {pts} points · {ppg} per game', { p: m.P, pts: m.Pts, ppg: fmt.n2(m.PPG) }), span: 'col-6', pad: true,
        body: segBar([
          { label: t('Wins'), value: m.W, color: 'var(--good)' },
          { label: t('Draws'), value: m.D, color: 'var(--text-3)' },
          { label: t('Losses'), value: m.L, color: 'var(--critical)' },
        ]),
      }),
      card({
        title: t('Runs'), sub: t('Across all games in {period}', { period: period() }), span: 'col-6',
        body: dataTable({
          columns: [
            { key: 'label', label: t('Run'), sort: false },
            { key: 'current', label: t('Current'), align: 'r', sort: false },
            { key: 'longest', label: t('Longest'), align: 'r', sort: false },
            { key: 'when', label: t('When'), align: 'r', sort: false, hideMobile: true },
          ],
          rows: streakRows,
        }),
      }),
      tile({ label: t('Goals scored'), value: m.GF, sub: [t('{value} per game', { value: fmt.n2(m.gfPg) }), subLg(lg, 'gfPg', fmt.n2)].filter(Boolean).join(' · ') }),
      tile({ label: t('Goals conceded'), value: m.GA, sub: [t('{value} per game', { value: fmt.n2(m.gaPg) }), subLg(lg, 'gaPg', fmt.n2)].filter(Boolean).join(' · ') }),
      tile({ label: t('Goal difference'), value: fmt.signed(m.GD), sub: t('{gf} for · {ga} against', { gf: m.GF, ga: m.GA }) }),
      tile({ label: t('Points per game'), value: fmt.n2(m.PPG), sub: subLg(lg, 'PPG', fmt.n2) }),
      tile({ label: t('Home record'), value: rec(homeM), sub: homeM.P ? t('{pts} pts · {gf}–{ga} goals', { pts: homeM.Pts, gf: homeM.GF, ga: homeM.GA }) : t('No home games yet') }),
      tile({ label: t('Away record'), value: rec(awayM), sub: awayM.P ? t('{pts} pts · {gf}–{ga} goals', { pts: awayM.Pts, gf: awayM.GF, ga: awayM.GA }) : t('No away games yet') }),
      tile({ label: t('Clean sheets'), value: m.CS, sub: [t('{value} of games', { value: pct(m.csPct) }), subLg(lg, 'csPct', pct)].filter(Boolean).join(' · ') }),
      tile({ label: t('Failed to score'), value: m.FTS, sub: [t('{value} of games', { value: pct(m.ftsPct) }), subLg(lg, 'ftsPct', pct)].filter(Boolean).join(' · ') }),
      tile({ label: t('Both teams scored'), value: pct(m.bttsPct), sub: subLg(lg, 'bttsPct', pct) }),
      tile({ label: t('Over 2.5 goals'), value: pct(m.o25), sub: t('Over 1.5 {a} · Over 3.5 {b}', { a: pct(m.o15), b: pct(m.o35) }) }),
      tile({ label: t('Wins to nil'), value: m.WTN, sub: subLg(lg, 'wtnPct', pct, true) }),
      tile({ label: t('Average rest'), value: m.avgRest === null ? '–' : t('{n} days', { n: fmt.n1(m.avgRest) }), sub: m.avgRest === null ? t('Needs two games') : subLg(lg, 'avgRest', fmt.n1) }),
      tile({ label: t('Possession'), value: m.possession === null ? '–' : fmt.pctRaw(m.possession, 1), sub: subLg(lg, 'possession', (v) => fmt.pctRaw(v, 1)) }),
      tile({ label: t('Shots per game'), value: fmt.n1(m.shotsPg), sub: t('{sot} on target · faced {faced}', { sot: fmt.n1(m.sotPg), faced: fmt.n1(m.shotsAgainstPg) }) }),
      tile({ label: t('Shot accuracy'), value: pct(m.shotAccuracy), sub: subLg(lg, 'shotAccuracy', pct), title: t('Shots on target ÷ shots') }),
      tile({ label: t('Conversion'), value: pct(m.conversion, 1), sub: subLg(lg, 'conversion', (v) => pct(v, 1)), title: t('Goals ÷ shots') }),
      tile({ label: t('Save rate (approx.)'), value: pct(m.savePct), sub: subLg(lg, 'savePct', pct), title: t('Shots on target faced that did not end in a goal (own goals excluded)') }),
      tile({ label: t('Corners per game'), value: fmt.n1(m.cornersPg), sub: t('Conceded {n}', { n: fmt.n1(m.cornersAgainstPg) }) }),
      tile({ label: t('Fouls per game'), value: fmt.n1(m.foulsPg), sub: t('Suffered {n}', { n: fmt.n1(m.foulsAgainstPg) }) }),
      tile({ label: t('Cards per game'), value: fmt.n2(m.cardsPg), sub: t('{y} yellow · {r} red', { y: m.yellow, r: m.red }) }),
      tile({ label: t('Strength of schedule'), value: fmt.n2(sosVal), sub: [sosRank, t('avg points per game of opponents faced')].filter(Boolean).join(' · ') }),
      tile({ label: t('Late goals (76–90+)'), value: t('{n} for', { n: m.lateFor }), sub: lg.lateFor === null ? t('{n} against', { n: m.lateAgainst }) : t('{n} against · avg {avg} for', { n: m.lateAgainst, avg: fmt.n1(lg.lateFor) }) }),
    ));

    /* — game state — */
    const gs = gameState(games);
    const st = (label, b) => ({ label, games: b.games, W: b.W, D: b.D, L: b.L, Pts: b.Pts, ppg: b.games ? b.Pts / b.games : null });
    const stateCols = [
      { key: 'label', label: '', sort: false },
      { key: 'games', label: t('P'), align: 'r', sort: false },
      { key: 'W', label: t('W'), align: 'r', sort: false }, { key: 'D', label: t('D'), align: 'r', sort: false }, { key: 'L', label: t('L'), align: 'r', sort: false },
      { key: 'Pts', label: 'Pts', align: 'r', sort: false, strong: true },
      { key: 'ppg', label: t('PPG'), align: 'r', sort: false, cell: (r) => fmt.n2(r.ppg) },
    ];
    sections.push(sectionTitle(t('Game state'), t('How results change with who scores first and the half-time picture')));
    sections.push(grid(
      card({ title: t('Who scores first'), sub: gs.goalless ? tn(gs.goalless, '{n} goalless game not counted', '{n} goalless games not counted') : t('Results by who scored the opening goal'), span: 'col-4', body: dataTable({ columns: stateCols, rows: [st(t('Scored first'), gs.scoredFirst), st(t('Conceded first'), gs.concededFirst)] }) }),
      card({ title: t('Half-time position'), sub: t('Results by the score at the break'), span: 'col-4', body: dataTable({ columns: stateCols, rows: [st(t('Leading'), gs.leadingHT), st(t('Level'), gs.drawingHT), st(t('Trailing'), gs.trailingHT)] }) }),
      card({
        title: t('Swings'), sub: t('Points won and thrown away'), span: 'col-4', pad: true,
        body: h('div', { class: 'kv' },
          h('div', null, h('span', null, t('Points won from behind')), h('b', null, gs.pointsFromTrailing, h('small', null, tn(gs.comebackGames, '{n} game', '{n} games')))),
          h('div', null, h('span', null, t('Points dropped from leads')), h('b', null, gs.pointsDroppedFromLead, h('small', null, tn(gs.droppedGames, '{n} game', '{n} games')))),
          h('div', null, h('span', null, t('Late goals scored (76–90+)')), h('b', null, m.lateFor)),
          h('div', null, h('span', null, t('Late goals conceded (76–90+)')), h('b', null, m.lateAgainst))),
      }),
    ));

    /* — trends — */
    const filterName = VENUES.find((v) => v.value === venue).label;
    sections.push(sectionTitle(t('Trends'), venue === 'all'
      ? t('Charts follow the “{filter}” filter', { filter: filterName })
      : t('Charts follow the “{filter}” filter except home vs away', { filter: filterName })));
    sections.push(grid(
      pointsChart(games), radarChart(),
      rollingChart(games, lg), goalsChart(games),
      bucketChart(games), homeAwayChart(),
      scatterChart(games), restChart(games),
    ));

    /* — match log — */
    sections.push(sectionTitle(t('Match by match'), t('Click a row for the full match breakdown')));
    sections.push(grid(card({ title: t('Match log'), sub: t('{n} {unit}, most recent first', { n: games.length, unit: unit(venue) }), body: matchTable(games) })));

    /* — squad + fixtures — */
    const players = playerStats(S.matches).filter((p) => p.teamId === id);
    const next = upcoming().filter((x) => x.home.id === id || x.away.id === id).slice(0, 5);
    sections.push(sectionTitle(t('Squad & fixtures')));
    sections.push(grid(
      card({
        title: t('Scorers & discipline'), sub: t('{n} players with a goal or card in {period}', { n: players.length, period: period() }), span: next.length ? 'col-8' : 'col-12',
        body: players.length ? dataTable({
          columns: [
            { key: 'name', label: t('Player'), sort: (p) => p.name, cell: (p) => h('b', null, p.name) },
            { key: 'goals', label: t('Goals'), align: 'r', sort: (p) => p.goals, strong: true },
            { key: 'penalties', label: t('Pens'), align: 'r', sort: (p) => p.penalties },
            { key: 'headers', label: t('Headers'), align: 'r', sort: (p) => p.headers, hideMobile: true },
            { key: 'ownGoals', label: t('Own goals'), align: 'r', sort: (p) => p.ownGoals, hideMobile: true },
            { key: 'yellow', label: t('Yellow'), align: 'r', sort: (p) => p.yellow },
            { key: 'red', label: t('Red'), align: 'r', sort: (p) => p.red },
          ],
          rows: players, sort: 'goals', dir: 'desc', pageSize: 12, search: (p, q) => p.name.toLowerCase().includes(q),
        }) : h('div', { class: 'empty' }, t('No goals or cards recorded yet.')),
        foot: t('Appearances and assists per player need each match’s lineup, which isn’t loaded here. Goals, penalties, headers and cards come from the match event feed.'),
      }),
      next.length ? card({
        title: t('Next fixtures'), span: 'col-4',
        body: h('ul', { class: 'rank-list' }, next.map((x) => {
          const home = x.home.id === id;
          const opp = team(home ? x.away.id : x.home.id);
          return h('li', { class: 'clickable', tabindex: 0, onClick: () => openMatch(x.id), onKeydown: (e) => { if (e.key === 'Enter') openMatch(x.id); } },
            h('span', { class: 'n' }, t(home ? 'H' : 'A')),
            h('span', { class: 'main' }, h('b', null, home ? `vs ${opp.name}` : t('at {team}', { team: opp.name })), h('small', null, `${fmt.date(x.ts)}${x.venue ? ` · ${x.venue}` : ''}`)),
            h('span', { class: 'val' }, fmt.time(x.ts)));
        })),
      }) : null,
    ));
    return sections;
  }

  /* ───────── charts ───────── */

  function pointsChart(games) {
    const cum = cumulative(games, (g) => g.pts);
    const pace = leaguePace(venue).slice(0, cum.length).map((v) => +v.toFixed(2));
    return chartCard({
      title: t('Points vs the average club'), subtitle: t('Running points total after each of {team}’s {games}, against the league-average tally after the same number of games.', { team: tm.short, games: unit(venue) }),
      height: 340, span: 'col-8', pins: false,
      option: (th) => {
        const c = club(th);
        return baseOption(th, {
          grid: top(),
          legend: legendOpt(th, { data: [tm.short, t('League average')] }),
          tooltip: {
            trigger: 'axis',
            formatter: (ps) => {
              const list = Array.isArray(ps) ? ps : [ps];
              const i = list[0]?.dataIndex ?? 0;
              const g = games[i];
              return tipHtml(th, `${t('Game {n}', { n: i + 1 })}${g ? ` · ${oppLabel(g)} ${g.gf}–${g.ga}` : ''}`, list.map((p) => ({ color: p.color, label: p.seriesName, value: Number.isInteger(p.value) ? fmt.int(p.value) : fmt.n1(p.value) })));
            },
          },
          xAxis: catAxis(th, games.map((_, i) => i + 1)),
          yAxis: valAxis(th, { minInterval: 1 }),
          series: [
            lineSeries(th, tm.short, c, cum, { areaStyle: { color: c, opacity: 0.1 }, z: 3 }),
            lineSeries(th, t('League average'), th.text3, pace, { z: 2 }),
          ],
        });
      },
      table: () => ({
        columns: [{ key: 'n', label: t('Game'), sort: false }, { key: 'opp', label: t('Fixture'), sort: false }, { key: 'res', label: t('Result'), sort: false }, { key: 'pts', label: t('Points'), align: 'r', sort: false }, { key: 'lg', label: t('League avg'), align: 'r', sort: false }],
        rows: games.map((g, i) => ({ n: i + 1, opp: oppLabel(g), res: `${res(g.result)} ${g.gf}–${g.ga}`, pts: cum[i], lg: fmt.n1(pace[i]) })),
      }),
    });
  }

  function rollingChart(games, lg) {
    const roll = rolling(games.map((g) => g.pts), 5).map((v) => +v.toFixed(2));
    return chartCard({
      title: t('Form: points per game, last five'), subtitle: t('Rolling average over the previous five games (shorter at the start of the season).'),
      height: 320, span: 'col-6',
      option: (th) => {
        const c = club(th);
        return baseOption(th, {
          tooltip: {
            trigger: 'axis',
            formatter: (ps) => {
              const list = Array.isArray(ps) ? ps : [ps];
              const i = list[0]?.dataIndex ?? 0;
              const g = games[i];
              return tipHtml(th, `${t('Game {n}', { n: i + 1 })}${g ? ` · ${oppLabel(g)} ${g.gf}–${g.ga}` : ''}`, [{ color: c, label: t('Points per game (last 5)'), value: fmt.n2(roll[i]) }]);
            },
          },
          xAxis: catAxis(th, games.map((_, i) => i + 1)),
          yAxis: valAxis(th, { min: 0, max: 3, interval: 1 }),
          series: [lineSeries(th, tm.short, c, roll, {
            areaStyle: { color: c, opacity: 0.1 },
            markLine: lg.PPG === null ? undefined : {
              silent: true, symbol: 'none',
              lineStyle: { color: th.text3, width: 1, type: 'solid' },
              label: { show: true, formatter: t('League avg {value}', { value: fmt.n2(lg.PPG) }), color: th.text3, position: 'insideEndTop', fontSize: 11 },
              data: [{ yAxis: +lg.PPG.toFixed(2) }],
            },
          })],
        });
      },
      table: () => ({
        columns: [{ key: 'n', label: t('Game'), sort: false }, { key: 'opp', label: t('Fixture'), sort: false }, { key: 'pts', label: 'Pts', align: 'r', sort: false }, { key: 'roll', label: t('PPG (last 5)'), align: 'r', sort: false }],
        rows: games.map((g, i) => ({ n: i + 1, opp: oppLabel(g), pts: g.pts, roll: fmt.n2(roll[i]) })),
      }),
    });
  }

  function goalsChart(games) {
    return chartCard({
      title: t('Goals scored and conceded'), subtitle: t('Every game, in order. Hover for the fixture.'),
      height: 320, span: 'col-6',
      option: (th) => baseOption(th, {
        grid: top(),
        legend: legendOpt(th, { data: [t('Scored'), t('Conceded')] }),
        tooltip: {
          trigger: 'axis',
          formatter: (ps) => {
            const list = Array.isArray(ps) ? ps : [ps];
            const i = list[0]?.dataIndex ?? 0;
            const g = games[i];
            return tipHtml(th, g ? `${oppLabel(g)} · ${res(g.result)} ${g.gf}–${g.ga}` : t('Game'), list.map((p) => ({ color: p.color, label: p.seriesName, value: fmt.int(p.value) })));
          },
        },
        xAxis: catAxis(th, games.map((g) => `${team(g.oppId).abbr}${g.venue === 'A' ? ` ${awayMark()}` : ''}`), { axisLabel: { color: th.text3, fontSize: 10.5, rotate: games.length > 12 ? 50 : 0, interval: 0 } }),
        yAxis: valAxis(th, { minInterval: 1 }),
        series: [
          { name: t('Scored'), type: 'bar', data: games.map((g) => g.gf), itemStyle: { color: th.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 14, barGap: '15%', barCategoryGap: '35%' },
          { name: t('Conceded'), type: 'bar', data: games.map((g) => g.ga), itemStyle: { color: th.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 14 },
        ],
      }),
      table: () => ({
        columns: [{ key: 'n', label: t('Game'), sort: false }, { key: 'opp', label: t('Fixture'), sort: false }, { key: 'gf', label: t('Scored'), align: 'r', sort: false }, { key: 'ga', label: t('Conceded'), align: 'r', sort: false }],
        rows: games.map((g, i) => ({ n: i + 1, opp: oppLabel(g), gf: g.gf, ga: g.ga })),
      }),
    });
  }

  function radarChart() {
    const { radar } = radarFor(venue);
    const rows = radar.get(id) ?? [];
    if (!rows.length) return emptyCard(t('Profile vs the league'), t('No {games} played yet.', { games: unit(venue) }), 'col-4');
    const show = (r) => (r.value === null ? '–' : r.fmt(r.value));
    return chartCard({
      title: t('Profile vs the league'), subtitle: t('Percentile rank among all clubs (100 = best; goals conceded, shots faced and cards are inverted). The grey ring is the league median.'),
      height: 340, span: 'col-4',
      option: (th, chart) => {
        const c = club(th);
        const detail = rows.map((r) => ({ label: t(r.label), value: `${show(r)} · ${r.pct === null ? t('n/a') : t('{n}th pct', { n: Math.round(r.pct) })}` }));
        return baseOption(th, {
          legend: legendOpt(th, { data: [tm.short, t('League median')] }),
          tooltip: { trigger: 'item', formatter: (p) => tipHtml(th, p?.name ?? '', p?.data?.rows ?? []) },
          radar: {
            indicator: rows.map((r) => ({ name: t(r.label), max: 100 })), center: ['50%', '57%'], radius: isNarrow(chart, 420) ? '40%' : isNarrow(chart, 520) ? '48%' : '60%', splitNumber: 4, shape: 'polygon', // (the axis names sit outside the ring, so it shrinks on a phone)
            axisName: { color: th.text2, fontSize: isNarrow(chart, 420) ? 10 : 11 }, splitLine: { lineStyle: { color: th.grid, width: 1 } },
            splitArea: { show: false }, axisLine: { lineStyle: { color: th.grid } },
          },
          series: [{
            type: 'radar', symbol: 'circle', symbolSize: 8,
            data: [
              { name: tm.short, value: rows.map((r) => Math.round(r.pct ?? 0)), rows: detail, lineStyle: { color: c, width: 2 }, itemStyle: { color: c, borderColor: th.surface, borderWidth: 2 }, areaStyle: { color: c, opacity: 0.14 } },
              { name: t('League median'), value: rows.map(() => 50), rows: [], symbol: 'none', lineStyle: { color: th.text3, width: 1 }, itemStyle: { color: th.text3 }, areaStyle: { opacity: 0 } },
            ],
          }],
        });
      },
      table: () => ({
        columns: [{ key: 'm', label: t('Metric'), sort: false }, { key: 'v', label: tm.short, align: 'r', sort: false }, { key: 'p', label: t('Percentile'), align: 'r', sort: false }, { key: 'a', label: t('League avg'), align: 'r', sort: false }],
        rows: rows.map((r) => ({ m: t(r.label), v: show(r), p: r.pct === null ? '–' : Math.round(r.pct), a: r.leagueAvg === null ? '–' : r.fmt(r.leagueAvg) })),
      }),
    });
  }

  function bucketChart(games) {
    const b = goalBuckets(games);
    return chartCard({
      title: t('When the goals come'), subtitle: t('Goals scored and conceded by 15-minute window (stoppage time counts in the closing window of each half).'),
      height: 320, span: 'col-6',
      option: (th) => baseOption(th, {
        grid: top(),
        legend: legendOpt(th, { data: [t('Scored'), t('Conceded')] }),
        tooltip: { trigger: 'axis', formatter: (ps) => { const list = Array.isArray(ps) ? ps : [ps]; return tipHtml(th, t('{range} min', { range: BUCKETS[list[0]?.dataIndex ?? 0] }), list.map((p) => ({ color: p.color, label: p.seriesName, value: fmt.int(p.value) }))); } },
        xAxis: catAxis(th, BUCKETS),
        yAxis: valAxis(th, { minInterval: 1 }),
        series: [
          { name: t('Scored'), type: 'bar', data: b.for, itemStyle: { color: th.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18, barGap: '15%' },
          { name: t('Conceded'), type: 'bar', data: b.against, itemStyle: { color: th.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 },
        ],
      }),
      table: () => ({
        columns: [{ key: 'w', label: t('Minutes'), sort: false }, { key: 'f', label: t('Scored'), align: 'r', sort: false }, { key: 'a', label: t('Conceded'), align: 'r', sort: false }],
        rows: BUCKETS.map((w, i) => ({ w, f: b.for[i], a: b.against[i] })),
      }),
    });
  }

  function homeAwayChart() {
    const hm = metrics(filterGames(all, 'H')), am = metrics(filterGames(all, 'A'));
    if (!hm.P || !am.P) return emptyCard(t('Home vs away'), t('Needs at least one home and one away game.'), 'col-6');
    const cats = [t('Points'), t('Goals for'), t('Goals against'), t('Shots on target'), t('Corners'), t('Cards')];
    const home = [hm.PPG, hm.gfPg, hm.gaPg, hm.sotPg, hm.cornersPg, hm.cardsPg].map((v) => +(v ?? 0).toFixed(2));
    const away = [am.PPG, am.gfPg, am.gaPg, am.sotPg, am.cornersPg, am.cardsPg].map((v) => +(v ?? 0).toFixed(2));
    return chartCard({
      title: t('Home vs away'), subtitle: t('Per-game averages, {home} home and {away} away games. Always shows both venues, whatever the filter.', { home: hm.P, away: am.P }),
      height: 320, span: 'col-6',
      option: (th) => baseOption(th, {
        grid: top(),
        legend: legendOpt(th, { data: [t('Home'), t('Away')] }),
        tooltip: { trigger: 'axis', formatter: (ps) => { const list = Array.isArray(ps) ? ps : [ps]; return tipHtml(th, t('{label} per game', { label: cats[list[0]?.dataIndex ?? 0] }), list.map((p) => ({ color: p.color, label: p.seriesName, value: fmt.n2(p.value) }))); } },
        xAxis: catAxis(th, cats),
        yAxis: valAxis(th),
        series: [
          { name: t('Home'), type: 'bar', data: home, itemStyle: { color: th.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18, barGap: '15%' },
          { name: t('Away'), type: 'bar', data: away, itemStyle: { color: th.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 },
        ],
      }),
      table: () => ({
        columns: [{ key: 'c', label: t('Per game'), sort: false }, { key: 'h', label: t('Home'), align: 'r', sort: false }, { key: 'a', label: t('Away'), align: 'r', sort: false }],
        rows: cats.map((c, i) => ({ c, h: fmt.n2(home[i]), a: fmt.n2(away[i]) })),
      }),
    });
  }

  function scatterChart(games) {
    const pts = games.filter((g) => g.stats.possession !== null && g.stats.possession !== undefined);
    if (!pts.length) return emptyCard(t('Possession vs result'), t('No possession data for these games.'), 'col-6');
    const item = (g) => ({
      value: [g.stats.possession, g.gf - g.ga],
      g: { title: `${oppLabel(g)} · ${res(g.result)} ${g.gf}–${g.ga}`, rows: [{ label: t('Possession'), value: fmt.pctRaw(g.stats.possession, 1) }, { label: t('Goal difference'), value: fmt.signed(g.gf - g.ga) }, { label: t('Shots (on target)'), value: g.stats.shots === null ? '–' : `${fmt.int(g.stats.shots)} (${fmt.int(g.stats.shotsOnTarget)})` }] },
    });
    return chartCard({
      title: t('Possession vs result'), subtitle: t('One dot per game: more of the ball on the right, a bigger winning margin higher up.'),
      height: 320, span: 'col-6',
      option: (th) => {
        const col = { W: th.good, D: th.text3, L: th.critical };
        const vis = (k, name) => ({
          name, type: 'scatter', silent: true, symbol: 'circle', symbolSize: 11, z: 2,
          data: pts.filter((g) => g.result === k).map(item),
          itemStyle: { color: col[k], borderColor: th.surface, borderWidth: 2 },
        });
        return baseOption(th, {
          grid: { top: 58, left: 6, right: 20, bottom: 28, containLabel: true },
          legend: legendOpt(th, { data: [t('Win'), t('Draw'), t('Loss')] }),
          tooltip: { trigger: 'item', formatter: (p) => (p?.data?.g ? tipHtml(th, p.data.g.title, p.data.g.rows) : '') },
          xAxis: valAxis(th, { min: (v) => Math.max(0, Math.floor(v.min / 10) * 10), max: (v) => Math.min(100, Math.ceil(v.max / 10) * 10), interval: 10, axisLabel: { color: th.text3, formatter: (v) => `${v}%` }, ...axisName(th, t('Possession')) }),
          yAxis: valAxis(th, { minInterval: 1, name: t('Goal difference'), nameGap: 16, nameTextStyle: { color: th.text3, fontSize: 11.5, align: 'left' } }),
          series: [
            vis('W', t('Win')), vis('D', t('Draw')), vis('L', t('Loss')),
            // invisible 28px hit targets so small dots are easy to hover
            { name: 'hit', type: 'scatter', symbol: 'circle', symbolSize: 28, z: 5, data: pts.map(item), itemStyle: { color: 'transparent', opacity: 0 }, emphasis: { disabled: true } },
          ],
        });
      },
      table: () => ({
        columns: [{ key: 'opp', label: t('Fixture'), sort: false }, { key: 'res', label: t('Result'), sort: false }, { key: 'p', label: t('Possession'), align: 'r', sort: false }, { key: 'gd', label: t('GD'), align: 'r', sort: false }],
        rows: pts.map((g) => ({ opp: oppLabel(g), res: `${res(g.result)} ${g.gf}–${g.ga}`, p: fmt.pctRaw(g.stats.possession, 1), gd: fmt.signed(g.gf - g.ga) })),
      }),
    });
  }

  function restChart(games) {
    const rest = games.map((g) => ({ g, d: g.restDays })).filter((x) => x.d !== null);
    if (!rest.length) return emptyCard(t('Rest between games'), t('Needs at least two games.'), 'col-6');
    return chartCard({
      title: t('Rest between games'), subtitle: t('Days since the previous match, before each game.'),
      height: 320, span: 'col-6',
      option: (th) => baseOption(th, {
        tooltip: { trigger: 'axis', formatter: (ps) => { const list = Array.isArray(ps) ? ps : [ps]; const x = rest[list[0]?.dataIndex ?? 0]; return tipHtml(th, x ? oppLabel(x.g) : t('Game'), [{ color: list[0]?.color, label: t('Rest before'), value: t('{n} days', { n: fmt.n1(list[0]?.value) }) }]); } },
        xAxis: catAxis(th, rest.map((x) => `${team(x.g.oppId).abbr}${x.g.venue === 'A' ? ` ${awayMark()}` : ''}`), { axisLabel: { color: th.text3, fontSize: 10.5, rotate: rest.length > 12 ? 50 : 0, interval: 0 } }),
        yAxis: valAxis(th, { min: 0 }),
        series: [{ name: t('Rest (days)'), type: 'bar', data: rest.map((x) => +x.d.toFixed(1)), itemStyle: { color: th.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 }],
      }),
      table: () => ({
        columns: [{ key: 'opp', label: t('Fixture'), sort: false }, { key: 'd', label: t('Days of rest'), align: 'r', sort: false }],
        rows: rest.map((x) => ({ opp: oppLabel(x.g), d: fmt.n1(x.d) })),
      }),
    });
  }

  /* ───────── match log ───────── */

  function matchTable(games) {
    const tag = (e) => (e.kind === 'penGoal' ? ` ${t('(pen)')}` : e.kind === 'ownGoal' ? ` ${t('(og)')}` : '');
    const scorers = (g) => g.goalsFor.map((e) => `${e.playerShort ?? e.player ?? '?'} ${e.label}${tag(e)}`).join(', ') || '–';
    return dataTable({
      columns: [
        { key: 'date', label: t('Date'), sort: (g) => g.ts, cell: (g) => fmt.dateShort(g.ts) },
        { key: 'mw', label: t('MW'), title: t('Game week (games played)'), align: 'r', sort: (g) => g.gameNo, cell: (g) => g.matchweek ?? g.gameNo, hideMobile: true },
        { key: 'ha', label: t('H/A'), align: 'c', sort: (g) => g.venue, cell: (g) => t(g.venue) },
        { key: 'opp', label: t('Opponent'), sort: (g) => team(g.oppId).short, cell: (g) => teamLink(team(g.oppId), { size: 's20', link: false }) },
        { key: 'score', label: t('Result'), sort: (g) => g.gf - g.ga, cell: (g) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, h('span', { class: `pill ${g.result}`, title: res(g.result) }, t(g.result)), `${g.gf}–${g.ga}`) },
        { key: 'poss', label: t('Poss.'), align: 'r', sort: (g) => g.stats.possession, cell: (g) => (g.stats.possession === null || g.stats.possession === undefined ? '–' : fmt.pctRaw(g.stats.possession, 0)), hideMobile: true },
        { key: 'shots', label: t('Shots (SoT)'), align: 'r', sort: (g) => g.stats.shots, cell: (g) => (g.stats.shots === null || g.stats.shots === undefined ? '–' : `${fmt.int(g.stats.shots)} (${fmt.int(g.stats.shotsOnTarget)})`), hideMobile: true },
        { key: 'cards', label: t('Cards'), align: 'r', sort: (g) => g.yellow + g.red * 3, cell: (g) => `${t('{n}Y', { n: g.yellow })}${g.red ? ` ${g.red}R` : ''}` },
        { key: 'scorers', label: t('Scorers'), sort: false, cell: (g) => h('span', { class: 'sec', style: { fontSize: '12.5px' } }, scorers(g)), hideMobile: true },
        { key: 'att', label: t('Attendance'), align: 'r', sort: (g) => g.attendance, cell: (g) => (g.venue === 'H' && g.attendance ? fmt.int(g.attendance) : '–'), hideMobile: true },
      ],
      rows: games, sort: 'date', dir: 'desc', maxHeight: 560,
      onRowClick: (g) => openMatch(g.matchId),
      search: (g, q) => `${team(g.oppId).name} ${team(g.oppId).short} ${scorers(g)}`.toLowerCase().includes(q),
    });
  }

  paint();
  return h('div', { class: 'page', dataset: { title: tm.name } }, backRow, hero, filters, body);
}
