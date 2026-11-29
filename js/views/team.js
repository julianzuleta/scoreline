// Team page: hero, season snapshot, game-state, trend charts, match log, scorers, next fixtures.
import { h, fmt, crest, teamLink, formPills, tile, segBar, segmented, sectionTitle, pageHead, accent, ordinal } from '../ui.js';
import { S, memo, team, rankOf, upcoming, seasonTitle, period } from '../state.js';
import { href, openMatch, setQuery } from '../router.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tipHtml, tokens, disposeCharts } from '../charts.js';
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

const VENUES = [{ value: 'all', label: 'Overall' }, { value: 'H', label: 'Home' }, { value: 'A', label: 'Away' }];
const WORD = { all: 'games', H: 'home games', A: 'away games' };
const filterGames = (games, venue) => (venue === 'all' ? games : games.filter((g) => g.venue === venue));
const rate = (n, p) => (p ? n / p : null);
const pct = (v, d = 0) => fmt.pct(v, d);
const oppLabel = (g) => `${g.venue === 'H' ? 'vs' : 'at'} ${team(g.oppId).short}`;
const RES = { W: 'Win', D: 'Draw', L: 'Loss' };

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

const subLg = (lg, key, f, label = 'League avg') => (lg[key] === null || lg[key] === undefined ? null : `${label} ${f(lg[key])}`);

const card = ({ title, sub, span = 'col-12', body, pad = false, foot }) => h('section', { class: `card ${span}` },
  h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), sub && h('p', null, sub))),
  h('div', { class: pad ? 'card-body pad' : 'card-body' }, body),
  foot && h('div', { class: 'card-foot' }, foot));

const emptyCard = (title, msg, span) => card({ title, span, pad: true, body: h('div', { class: 'empty' }, msg) });

const bigStat = (value, label) => h('div', null, h('b', { class: 'num' }, value), h('small', null, label));

/* line series with only the latest point marked (≥8px, 2px surface ring) */
const lastDot = (t, color, arr) => arr.map((v, i) => (i === arr.length - 1 ? { value: v, symbol: 'circle', symbolSize: 9, itemStyle: { color, borderColor: t.surface, borderWidth: 2 } } : v));
const lineSeries = (t, name, color, arr, extra = {}) => ({
  name, type: 'line', data: lastDot(t, color, arr), symbol: 'none',
  lineStyle: { width: 2, color, cap: 'round', join: 'round' }, itemStyle: { color }, ...extra,
});
const axisName = (t, name) => ({ name, nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: t.text3, fontSize: 11.5 } });
const top = (t) => ({ top: 40, left: 6, right: 16, bottom: 6, containLabel: true });

/* ───────────────────────── page ───────────────────────── */

function notFound(id) {
  return h('div', { class: 'page', dataset: { title: 'Club not found' } },
    pageHead({ eyebrow: 'Clubs', title: 'We couldn’t find that club', sub: `There’s no club with id “${id}” in the loaded data.` }),
    h('a', { class: 'btn primary', href: '#/teams' }, 'Browse all clubs'));
}

export default async function render(ctx) {
  loadCss('team');
  const id = String(ctx.route.params[0] ?? '');
  const tm = S.teams.get(id);
  if (!tm) return notFound(id);

  const all = S.games.get(id) ?? [];
  const row = S.table.find((r) => r.teamId === id);
  const total = row ?? { ...tally([]), rank: null };
  const acc = accent(tm, tokens().surface);
  const club = (t) => accent(tm, t.surface) ?? t.series[0];
  let venue = ['H', 'A'].includes(ctx.query.venue) ? ctx.query.venue : 'all';

  /* hero */
  const hero = h('section', { class: 'card team-hero', style: acc ? `--accent:${acc}` : undefined },
    crest(tm, 's96'),
    h('div', null,
      h('div', { class: 'eyebrow' }, seasonTitle()),
      h('h1', null, tm.name),
      h('div', { class: 'kicker' },
        total.rank ? h('span', { class: 'badge' }, `${ordinal(total.rank)} · ${total.Pts} pts`) : null,
        h('span', { class: 'badge' }, `${total.W}W ${total.D}D ${total.L}L`),
        total.form?.length ? formPills(total.form, { lg: true }) : null)),
    h('div', { class: 'big' }, bigStat(total.Pts, 'Points'), bigStat(fmt.signed(total.GD), 'Goal diff'), bigStat(fmt.n2(total.PPG), 'Pts / game')));

  const backRow = h('div', { class: 'back-row' },
    h('a', { class: 'btn ghost', href: '#/teams' }, '← All clubs'),
    h('a', { class: 'btn', href: href.compare(id) }, 'Compare with another club →'));

  /* the single filter row */
  const count = h('span', { class: 'muted', style: { fontSize: '12.5px' } });
  const filters = h('div', { class: 'filters' },
    h('span', { class: 'muted', style: { fontSize: '12.5px', fontWeight: 500 } }, 'Show'),
    segmented(VENUES, venue, (v) => { venue = v; setQuery({ venue: v === 'all' ? null : v }); paint(true); }, { label: 'Venue' }),
    h('span', { class: 'spacer' }), count);

  const body = h('div');
  function paint(redraw = false) {
    const games = filterGames(all, venue);
    count.textContent = `${games.length} ${games.length === 1 ? WORD[venue].replace(/s$/, '') : WORD[venue]} · tiles, game state, trends and match log follow this filter`;
    if (redraw) disposeCharts(); // every chart on this page lives in `body`
    body.replaceChildren(...(games.length ? buildBody(games) : [card({ title: 'Nothing here yet', pad: true, body: h('div', { class: 'empty' }, `${tm.short} haven’t played any ${WORD[venue]} yet.`) })]));
  }

  /* ───────── sections ───────── */
  function buildBody(games) {
    const m = metrics(games);
    const lg = leagueAvg(venue);
    const slice = venue === 'all' ? '' : ` (${WORD[venue]})`;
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
      return i >= 0 ? `${ordinal(i + 1)} toughest of ${vals.length}` : null;
    })();
    const streakRows = Object.values(STREAKS).map((def) => {
      const s = streak(all, def.test);
      return { label: def.label, current: s.current, longest: s.longest, when: s.longest ? `games ${s.from}–${s.to}` : '–' };
    });

    sections.push(sectionTitle('Season snapshot', `${m.P} ${WORD[venue]}${venue === 'all' ? '' : ' · splits below are always overall'}`));
    sections.push(grid(
      card({
        title: `Results${slice}`, sub: `${m.P} played · ${m.Pts} points · ${fmt.n2(m.PPG)} per game`, span: 'col-6', pad: true,
        body: segBar([
          { label: 'Wins', value: m.W, color: 'var(--good)' },
          { label: 'Draws', value: m.D, color: 'var(--text-3)' },
          { label: 'Losses', value: m.L, color: 'var(--critical)' },
        ]),
      }),
      card({
        title: 'Runs', sub: `Across all games in ${period()}`, span: 'col-6',
        body: dataTable({
          columns: [
            { key: 'label', label: 'Run', sort: false },
            { key: 'current', label: 'Current', align: 'r', sort: false },
            { key: 'longest', label: 'Longest', align: 'r', sort: false },
            { key: 'when', label: 'When', align: 'r', sort: false, hideMobile: true },
          ],
          rows: streakRows,
        }),
      }),
      tile({ label: 'Goals scored', value: m.GF, sub: [`${fmt.n2(m.gfPg)} per game`, subLg(lg, 'gfPg', fmt.n2)].filter(Boolean).join(' · ') }),
      tile({ label: 'Goals conceded', value: m.GA, sub: [`${fmt.n2(m.gaPg)} per game`, subLg(lg, 'gaPg', fmt.n2)].filter(Boolean).join(' · ') }),
      tile({ label: 'Goal difference', value: fmt.signed(m.GD), sub: `${m.GF} for · ${m.GA} against` }),
      tile({ label: 'Points per game', value: fmt.n2(m.PPG), sub: subLg(lg, 'PPG', fmt.n2) }),
      tile({ label: 'Home record', value: rec(homeM), sub: homeM.P ? `${homeM.Pts} pts · ${homeM.GF}–${homeM.GA} goals` : 'No home games yet' }),
      tile({ label: 'Away record', value: rec(awayM), sub: awayM.P ? `${awayM.Pts} pts · ${awayM.GF}–${awayM.GA} goals` : 'No away games yet' }),
      tile({ label: 'Clean sheets', value: m.CS, sub: [pct(m.csPct) + ' of games', subLg(lg, 'csPct', pct)].filter(Boolean).join(' · ') }),
      tile({ label: 'Failed to score', value: m.FTS, sub: [pct(m.ftsPct) + ' of games', subLg(lg, 'ftsPct', pct)].filter(Boolean).join(' · ') }),
      tile({ label: 'Both teams scored', value: pct(m.bttsPct), sub: subLg(lg, 'bttsPct', pct) }),
      tile({ label: 'Over 2.5 goals', value: pct(m.o25), sub: `Over 1.5 ${pct(m.o15)} · Over 3.5 ${pct(m.o35)}` }),
      tile({ label: 'Wins to nil', value: m.WTN, sub: subLg(lg, 'wtnPct', pct, 'League avg rate') }),
      tile({ label: 'Average rest', value: m.avgRest === null ? '–' : `${fmt.n1(m.avgRest)} days`, sub: m.avgRest === null ? 'Needs two games' : subLg(lg, 'avgRest', fmt.n1) }),
      tile({ label: 'Possession', value: m.possession === null ? '–' : `${m.possession.toFixed(1)}%`, sub: subLg(lg, 'possession', (v) => `${v.toFixed(1)}%`) }),
      tile({ label: 'Shots per game', value: fmt.n1(m.shotsPg), sub: `${fmt.n1(m.sotPg)} on target · faced ${fmt.n1(m.shotsAgainstPg)}` }),
      tile({ label: 'Shot accuracy', value: pct(m.shotAccuracy), sub: subLg(lg, 'shotAccuracy', pct), title: 'Shots on target ÷ shots' }),
      tile({ label: 'Conversion', value: pct(m.conversion, 1), sub: subLg(lg, 'conversion', (v) => pct(v, 1)), title: 'Goals ÷ shots' }),
      tile({ label: 'Save rate (approx.)', value: pct(m.savePct), sub: subLg(lg, 'savePct', pct), title: 'Shots on target faced that did not end in a goal (own goals excluded)' }),
      tile({ label: 'Corners per game', value: fmt.n1(m.cornersPg), sub: `Conceded ${fmt.n1(m.cornersAgainstPg)}` }),
      tile({ label: 'Fouls per game', value: fmt.n1(m.foulsPg), sub: `Suffered ${fmt.n1(m.foulsAgainstPg)}` }),
      tile({ label: 'Cards per game', value: fmt.n2(m.cardsPg), sub: `${m.yellow} yellow · ${m.red} red` }),
      tile({ label: 'Strength of schedule', value: fmt.n2(sosVal), sub: [sosRank, 'avg points per game of opponents faced'].filter(Boolean).join(' · ') }),
      tile({ label: 'Late goals (76–90+)', value: `${m.lateFor} for`, sub: `${m.lateAgainst} against${lg.lateFor === null ? '' : ` · avg ${fmt.n1(lg.lateFor)} for`}` }),
    ));

    /* — game state — */
    const gs = gameState(games);
    const st = (label, b) => ({ label, games: b.games, W: b.W, D: b.D, L: b.L, Pts: b.Pts, ppg: b.games ? b.Pts / b.games : null });
    const stateCols = [
      { key: 'label', label: '', sort: false },
      { key: 'games', label: 'P', align: 'r', sort: false },
      { key: 'W', label: 'W', align: 'r', sort: false }, { key: 'D', label: 'D', align: 'r', sort: false }, { key: 'L', label: 'L', align: 'r', sort: false },
      { key: 'Pts', label: 'Pts', align: 'r', sort: false, strong: true },
      { key: 'ppg', label: 'PPG', align: 'r', sort: false, cell: (r) => fmt.n2(r.ppg) },
    ];
    sections.push(sectionTitle('Game state', 'How results change with who scores first and the half-time picture'));
    sections.push(grid(
      card({ title: 'Who scores first', sub: gs.goalless ? `${gs.goalless} goalless ${gs.goalless === 1 ? 'game' : 'games'} not counted` : 'Results by who scored the opening goal', span: 'col-4', body: dataTable({ columns: stateCols, rows: [st('Scored first', gs.scoredFirst), st('Conceded first', gs.concededFirst)] }) }),
      card({ title: 'Half-time position', sub: 'Results by the score at the break', span: 'col-4', body: dataTable({ columns: stateCols, rows: [st('Leading', gs.leadingHT), st('Level', gs.drawingHT), st('Trailing', gs.trailingHT)] }) }),
      card({
        title: 'Swings', sub: 'Points won and thrown away', span: 'col-4', pad: true,
        body: h('div', { class: 'kv' },
          h('div', null, h('span', null, 'Points won from behind'), h('b', null, gs.pointsFromTrailing, h('small', null, `${gs.comebackGames} ${gs.comebackGames === 1 ? 'game' : 'games'}`))),
          h('div', null, h('span', null, 'Points dropped from leads'), h('b', null, gs.pointsDroppedFromLead, h('small', null, `${gs.droppedGames} ${gs.droppedGames === 1 ? 'game' : 'games'}`))),
          h('div', null, h('span', null, 'Late goals scored (76–90+)'), h('b', null, m.lateFor)),
          h('div', null, h('span', null, 'Late goals conceded (76–90+)'), h('b', null, m.lateAgainst))),
      }),
    ));

    /* — trends — */
    sections.push(sectionTitle('Trends', `Charts follow the “${VENUES.find((v) => v.value === venue).label}” filter${venue === 'all' ? '' : ' except home vs away'}`));
    sections.push(grid(
      pointsChart(games), radarChart(),
      rollingChart(games, lg), goalsChart(games),
      bucketChart(games), homeAwayChart(),
      scatterChart(games), restChart(games),
    ));

    /* — match log — */
    sections.push(sectionTitle('Match by match', 'Click a row for the full match breakdown'));
    sections.push(grid(card({ title: 'Match log', sub: `${games.length} ${WORD[venue]}, most recent first`, body: matchTable(games) })));

    /* — squad + fixtures — */
    const players = playerStats(S.matches).filter((p) => p.teamId === id);
    const next = upcoming().filter((x) => x.home.id === id || x.away.id === id).slice(0, 5);
    sections.push(sectionTitle('Squad & fixtures'));
    sections.push(grid(
      card({
        title: 'Scorers & discipline', sub: `${players.length} players with a goal or card in ${period()}`, span: next.length ? 'col-8' : 'col-12',
        body: players.length ? dataTable({
          columns: [
            { key: 'name', label: 'Player', sort: (p) => p.name, cell: (p) => h('b', null, p.name) },
            { key: 'goals', label: 'Goals', align: 'r', sort: (p) => p.goals, strong: true },
            { key: 'penalties', label: 'Pens', align: 'r', sort: (p) => p.penalties },
            { key: 'headers', label: 'Headers', align: 'r', sort: (p) => p.headers, hideMobile: true },
            { key: 'ownGoals', label: 'Own goals', align: 'r', sort: (p) => p.ownGoals, hideMobile: true },
            { key: 'yellow', label: 'Yellow', align: 'r', sort: (p) => p.yellow },
            { key: 'red', label: 'Red', align: 'r', sort: (p) => p.red },
          ],
          rows: players, sort: 'goals', dir: 'desc', pageSize: 12, search: (p, q) => p.name.toLowerCase().includes(q),
        }) : h('div', { class: 'empty' }, 'No goals or cards recorded yet.'),
        foot: 'Appearances and assists per player need each match’s lineup, which isn’t loaded here. Goals, penalties, headers and cards come from the match event feed.',
      }),
      next.length ? card({
        title: 'Next fixtures', span: 'col-4',
        body: h('ul', { class: 'rank-list' }, next.map((x) => {
          const home = x.home.id === id;
          const opp = team(home ? x.away.id : x.home.id);
          return h('li', { class: 'clickable', tabindex: 0, onClick: () => openMatch(x.id), onKeydown: (e) => { if (e.key === 'Enter') openMatch(x.id); } },
            h('span', { class: 'n' }, home ? 'H' : 'A'),
            h('span', { class: 'main' }, h('b', null, `${home ? 'vs' : 'at'} ${opp.name}`), h('small', null, `${fmt.date(x.ts)}${x.venue ? ` · ${x.venue}` : ''}`)),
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
      title: 'Points vs the average club', subtitle: `Running points total after each of ${tm.short}’s ${WORD[venue]}, against the league-average tally after the same number of games.`,
      height: 340, span: 'col-8', pins: false,
      option: (t) => {
        const c = club(t);
        return baseOption(t, {
          grid: top(t),
          legend: legendOpt(t, { data: [tm.short, 'League average'] }),
          tooltip: {
            trigger: 'axis',
            formatter: (ps) => {
              const list = Array.isArray(ps) ? ps : [ps];
              const i = list[0]?.dataIndex ?? 0;
              const g = games[i];
              return tipHtml(t, `Game ${i + 1}${g ? ` · ${oppLabel(g)} ${g.gf}–${g.ga}` : ''}`, list.map((p) => ({ color: p.color, label: p.seriesName, value: Number.isInteger(p.value) ? fmt.int(p.value) : fmt.n1(p.value) })));
            },
          },
          xAxis: catAxis(t, games.map((_, i) => i + 1)),
          yAxis: valAxis(t, { minInterval: 1 }),
          series: [
            lineSeries(t, tm.short, c, cum, { areaStyle: { color: c, opacity: 0.1 }, z: 3 }),
            lineSeries(t, 'League average', t.text3, pace, { z: 2 }),
          ],
        });
      },
      table: () => ({
        columns: [{ key: 'n', label: 'Game', sort: false }, { key: 'opp', label: 'Fixture', sort: false }, { key: 'res', label: 'Result', sort: false }, { key: 'pts', label: 'Points', align: 'r', sort: false }, { key: 'lg', label: 'League avg', align: 'r', sort: false }],
        rows: games.map((g, i) => ({ n: i + 1, opp: oppLabel(g), res: `${RES[g.result]} ${g.gf}–${g.ga}`, pts: cum[i], lg: fmt.n1(pace[i]) })),
      }),
    });
  }

  function rollingChart(games, lg) {
    const roll = rolling(games.map((g) => g.pts), 5).map((v) => +v.toFixed(2));
    return chartCard({
      title: 'Form: points per game, last five', subtitle: 'Rolling average over the previous five games (shorter at the start of the season).',
      height: 320, span: 'col-6',
      option: (t) => {
        const c = club(t);
        return baseOption(t, {
          tooltip: {
            trigger: 'axis',
            formatter: (ps) => {
              const list = Array.isArray(ps) ? ps : [ps];
              const i = list[0]?.dataIndex ?? 0;
              const g = games[i];
              return tipHtml(t, `Game ${i + 1}${g ? ` · ${oppLabel(g)} ${g.gf}–${g.ga}` : ''}`, [{ color: c, label: 'Points per game (last 5)', value: fmt.n2(roll[i]) }]);
            },
          },
          xAxis: catAxis(t, games.map((_, i) => i + 1)),
          yAxis: valAxis(t, { min: 0, max: 3, interval: 1 }),
          series: [lineSeries(t, tm.short, c, roll, {
            areaStyle: { color: c, opacity: 0.1 },
            markLine: lg.PPG === null ? undefined : {
              silent: true, symbol: 'none',
              lineStyle: { color: t.text3, width: 1, type: 'solid' },
              label: { show: true, formatter: `League avg ${fmt.n2(lg.PPG)}`, color: t.text3, position: 'insideEndTop', fontSize: 11 },
              data: [{ yAxis: +lg.PPG.toFixed(2) }],
            },
          })],
        });
      },
      table: () => ({
        columns: [{ key: 'n', label: 'Game', sort: false }, { key: 'opp', label: 'Fixture', sort: false }, { key: 'pts', label: 'Pts', align: 'r', sort: false }, { key: 'roll', label: 'PPG (last 5)', align: 'r', sort: false }],
        rows: games.map((g, i) => ({ n: i + 1, opp: oppLabel(g), pts: g.pts, roll: fmt.n2(roll[i]) })),
      }),
    });
  }

  function goalsChart(games) {
    return chartCard({
      title: 'Goals scored and conceded', subtitle: 'Every game, in order. Hover for the fixture.',
      height: 320, span: 'col-6',
      option: (t) => baseOption(t, {
        grid: top(t),
        legend: legendOpt(t, { data: ['Scored', 'Conceded'] }),
        tooltip: {
          trigger: 'axis',
          formatter: (ps) => {
            const list = Array.isArray(ps) ? ps : [ps];
            const i = list[0]?.dataIndex ?? 0;
            const g = games[i];
            return tipHtml(t, g ? `${oppLabel(g)} · ${RES[g.result]} ${g.gf}–${g.ga}` : 'Game', list.map((p) => ({ color: p.color, label: p.seriesName, value: fmt.int(p.value) })));
          },
        },
        xAxis: catAxis(t, games.map((g) => `${team(g.oppId).abbr}${g.venue === 'A' ? ' (A)' : ''}`), { axisLabel: { color: t.text3, fontSize: 10.5, rotate: games.length > 12 ? 50 : 0, interval: 0 } }),
        yAxis: valAxis(t, { minInterval: 1 }),
        series: [
          { name: 'Scored', type: 'bar', data: games.map((g) => g.gf), itemStyle: { color: t.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 14, barGap: '15%', barCategoryGap: '35%' },
          { name: 'Conceded', type: 'bar', data: games.map((g) => g.ga), itemStyle: { color: t.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 14 },
        ],
      }),
      table: () => ({
        columns: [{ key: 'n', label: 'Game', sort: false }, { key: 'opp', label: 'Fixture', sort: false }, { key: 'gf', label: 'Scored', align: 'r', sort: false }, { key: 'ga', label: 'Conceded', align: 'r', sort: false }],
        rows: games.map((g, i) => ({ n: i + 1, opp: oppLabel(g), gf: g.gf, ga: g.ga })),
      }),
    });
  }

  function radarChart() {
    const { radar } = radarFor(venue);
    const rows = radar.get(id) ?? [];
    if (!rows.length) return emptyCard('Profile vs the league', `No ${WORD[venue]} played yet.`, 'col-4');
    const show = (r) => (r.value === null ? '–' : r.fmt(r.value));
    return chartCard({
      title: 'Profile vs the league', subtitle: 'Percentile rank among all clubs (100 = best; goals conceded, shots faced and cards are inverted). The grey ring is the league median.',
      height: 340, span: 'col-4',
      option: (t) => {
        const c = club(t);
        const detail = rows.map((r) => ({ label: r.label, value: `${show(r)} · ${r.pct === null ? 'n/a' : `${Math.round(r.pct)}th pct`}` }));
        return baseOption(t, {
          legend: legendOpt(t, { data: [tm.short, 'League median'] }),
          tooltip: { trigger: 'item', formatter: (p) => tipHtml(t, p?.name ?? '', p?.data?.rows ?? []) },
          radar: {
            indicator: rows.map((r) => ({ name: r.label, max: 100 })), center: ['50%', '57%'], radius: '60%', splitNumber: 4, shape: 'polygon',
            axisName: { color: t.text2, fontSize: 11 }, splitLine: { lineStyle: { color: t.grid, width: 1 } },
            splitArea: { show: false }, axisLine: { lineStyle: { color: t.grid } },
          },
          series: [{
            type: 'radar', symbol: 'circle', symbolSize: 8,
            data: [
              { name: tm.short, value: rows.map((r) => Math.round(r.pct ?? 0)), rows: detail, lineStyle: { color: c, width: 2 }, itemStyle: { color: c, borderColor: t.surface, borderWidth: 2 }, areaStyle: { color: c, opacity: 0.14 } },
              { name: 'League median', value: rows.map(() => 50), rows: [], symbol: 'none', lineStyle: { color: t.text3, width: 1 }, itemStyle: { color: t.text3 }, areaStyle: { opacity: 0 } },
            ],
          }],
        });
      },
      table: () => ({
        columns: [{ key: 'm', label: 'Metric', sort: false }, { key: 'v', label: tm.short, align: 'r', sort: false }, { key: 'p', label: 'Percentile', align: 'r', sort: false }, { key: 'a', label: 'League avg', align: 'r', sort: false }],
        rows: rows.map((r) => ({ m: r.label, v: show(r), p: r.pct === null ? '–' : Math.round(r.pct), a: r.leagueAvg === null ? '–' : r.fmt(r.leagueAvg) })),
      }),
    });
  }

  function bucketChart(games) {
    const b = goalBuckets(games);
    return chartCard({
      title: 'When the goals come', subtitle: 'Goals scored and conceded by 15-minute window (stoppage time counts in the closing window of each half).',
      height: 320, span: 'col-6',
      option: (t) => baseOption(t, {
        grid: top(t),
        legend: legendOpt(t, { data: ['Scored', 'Conceded'] }),
        tooltip: { trigger: 'axis', formatter: (ps) => { const list = Array.isArray(ps) ? ps : [ps]; return tipHtml(t, `${BUCKETS[list[0]?.dataIndex ?? 0]} min`, list.map((p) => ({ color: p.color, label: p.seriesName, value: fmt.int(p.value) }))); } },
        xAxis: catAxis(t, BUCKETS),
        yAxis: valAxis(t, { minInterval: 1 }),
        series: [
          { name: 'Scored', type: 'bar', data: b.for, itemStyle: { color: t.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18, barGap: '15%' },
          { name: 'Conceded', type: 'bar', data: b.against, itemStyle: { color: t.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 },
        ],
      }),
      table: () => ({
        columns: [{ key: 'w', label: 'Minutes', sort: false }, { key: 'f', label: 'Scored', align: 'r', sort: false }, { key: 'a', label: 'Conceded', align: 'r', sort: false }],
        rows: BUCKETS.map((w, i) => ({ w, f: b.for[i], a: b.against[i] })),
      }),
    });
  }

  function homeAwayChart() {
    const hm = metrics(filterGames(all, 'H')), am = metrics(filterGames(all, 'A'));
    if (!hm.P || !am.P) return emptyCard('Home vs away', 'Needs at least one home and one away game.', 'col-6');
    const cats = ['Points', 'Goals for', 'Goals against', 'Shots on target', 'Corners', 'Cards'];
    const home = [hm.PPG, hm.gfPg, hm.gaPg, hm.sotPg, hm.cornersPg, hm.cardsPg].map((v) => +(v ?? 0).toFixed(2));
    const away = [am.PPG, am.gfPg, am.gaPg, am.sotPg, am.cornersPg, am.cardsPg].map((v) => +(v ?? 0).toFixed(2));
    return chartCard({
      title: 'Home vs away', subtitle: `Per-game averages, ${hm.P} home and ${am.P} away games. Always shows both venues, whatever the filter.`,
      height: 320, span: 'col-6',
      option: (t) => baseOption(t, {
        grid: top(t),
        legend: legendOpt(t, { data: ['Home', 'Away'] }),
        tooltip: { trigger: 'axis', formatter: (ps) => { const list = Array.isArray(ps) ? ps : [ps]; return tipHtml(t, `${cats[list[0]?.dataIndex ?? 0]} per game`, list.map((p) => ({ color: p.color, label: p.seriesName, value: fmt.n2(p.value) }))); } },
        xAxis: catAxis(t, cats),
        yAxis: valAxis(t),
        series: [
          { name: 'Home', type: 'bar', data: home, itemStyle: { color: t.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18, barGap: '15%' },
          { name: 'Away', type: 'bar', data: away, itemStyle: { color: t.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 },
        ],
      }),
      table: () => ({
        columns: [{ key: 'c', label: 'Per game', sort: false }, { key: 'h', label: 'Home', align: 'r', sort: false }, { key: 'a', label: 'Away', align: 'r', sort: false }],
        rows: cats.map((c, i) => ({ c, h: fmt.n2(home[i]), a: fmt.n2(away[i]) })),
      }),
    });
  }

  function scatterChart(games) {
    const pts = games.filter((g) => g.stats.possession !== null && g.stats.possession !== undefined);
    if (!pts.length) return emptyCard('Possession vs result', 'No possession data for these games.', 'col-6');
    const item = (g) => ({
      value: [g.stats.possession, g.gf - g.ga],
      g: { title: `${oppLabel(g)} · ${RES[g.result]} ${g.gf}–${g.ga}`, rows: [{ label: 'Possession', value: `${g.stats.possession.toFixed(1)}%` }, { label: 'Goal difference', value: fmt.signed(g.gf - g.ga) }, { label: 'Shots (on target)', value: g.stats.shots === null ? '–' : `${fmt.int(g.stats.shots)} (${fmt.int(g.stats.shotsOnTarget)})` }] },
    });
    return chartCard({
      title: 'Possession vs result', subtitle: 'One dot per game: more of the ball on the right, a bigger winning margin higher up.',
      height: 320, span: 'col-6',
      option: (t) => {
        const col = { W: t.good, D: t.text3, L: t.critical };
        const vis = (k, name) => ({
          name, type: 'scatter', silent: true, symbol: 'circle', symbolSize: 11, z: 2,
          data: pts.filter((g) => g.result === k).map(item),
          itemStyle: { color: col[k], borderColor: t.surface, borderWidth: 2 },
        });
        return baseOption(t, {
          grid: { top: 58, left: 6, right: 20, bottom: 28, containLabel: true },
          legend: legendOpt(t, { data: ['Win', 'Draw', 'Loss'] }),
          tooltip: { trigger: 'item', formatter: (p) => (p?.data?.g ? tipHtml(t, p.data.g.title, p.data.g.rows) : '') },
          xAxis: valAxis(t, { min: (v) => Math.max(0, Math.floor(v.min / 10) * 10), max: (v) => Math.min(100, Math.ceil(v.max / 10) * 10), interval: 10, axisLabel: { color: t.text3, formatter: (v) => `${v}%` }, ...axisName(t, 'Possession') }),
          yAxis: valAxis(t, { minInterval: 1, name: 'Goal difference', nameGap: 16, nameTextStyle: { color: t.text3, fontSize: 11.5, align: 'left' } }),
          series: [
            vis('W', 'Win'), vis('D', 'Draw'), vis('L', 'Loss'),
            // invisible 28px hit targets so small dots are easy to hover
            { name: 'hit', type: 'scatter', symbol: 'circle', symbolSize: 28, z: 5, data: pts.map(item), itemStyle: { color: 'transparent', opacity: 0 }, emphasis: { disabled: true } },
          ],
        });
      },
      table: () => ({
        columns: [{ key: 'opp', label: 'Fixture', sort: false }, { key: 'res', label: 'Result', sort: false }, { key: 'p', label: 'Possession', align: 'r', sort: false }, { key: 'gd', label: 'GD', align: 'r', sort: false }],
        rows: pts.map((g) => ({ opp: oppLabel(g), res: `${RES[g.result]} ${g.gf}–${g.ga}`, p: `${g.stats.possession.toFixed(1)}%`, gd: fmt.signed(g.gf - g.ga) })),
      }),
    });
  }

  function restChart(games) {
    const rest = games.map((g) => ({ g, d: g.restDays })).filter((x) => x.d !== null);
    if (!rest.length) return emptyCard('Rest between games', 'Needs at least two games.', 'col-6');
    return chartCard({
      title: 'Rest between games', subtitle: 'Days since the previous match, before each game.',
      height: 320, span: 'col-6',
      option: (t) => baseOption(t, {
        tooltip: { trigger: 'axis', formatter: (ps) => { const list = Array.isArray(ps) ? ps : [ps]; const x = rest[list[0]?.dataIndex ?? 0]; return tipHtml(t, x ? oppLabel(x.g) : 'Game', [{ color: list[0]?.color, label: 'Rest before', value: `${fmt.n1(list[0]?.value)} days` }]); } },
        xAxis: catAxis(t, rest.map((x) => `${team(x.g.oppId).abbr}${x.g.venue === 'A' ? ' (A)' : ''}`), { axisLabel: { color: t.text3, fontSize: 10.5, rotate: rest.length > 12 ? 50 : 0, interval: 0 } }),
        yAxis: valAxis(t, { min: 0 }),
        series: [{ name: 'Rest (days)', type: 'bar', data: rest.map((x) => +x.d.toFixed(1)), itemStyle: { color: t.series[0], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 }],
      }),
      table: () => ({
        columns: [{ key: 'opp', label: 'Fixture', sort: false }, { key: 'd', label: 'Days of rest', align: 'r', sort: false }],
        rows: rest.map((x) => ({ opp: oppLabel(x.g), d: fmt.n1(x.d) })),
      }),
    });
  }

  /* ───────── match log ───────── */

  function matchTable(games) {
    const scorers = (g) => g.goalsFor.map((e) => `${e.playerShort ?? e.player ?? '?'} ${e.label}${e.kind === 'penGoal' ? ' (pen)' : ''}${e.kind === 'ownGoal' ? ' (og)' : ''}`).join(', ') || '–';
    return dataTable({
      columns: [
        { key: 'date', label: 'Date', sort: (g) => g.ts, cell: (g) => fmt.dateShort(g.ts) },
        { key: 'mw', label: 'MW', title: 'Game week (games played)', align: 'r', sort: (g) => g.gameNo, cell: (g) => g.matchweek ?? g.gameNo, hideMobile: true },
        { key: 'ha', label: 'H/A', align: 'c', sort: (g) => g.venue, cell: (g) => g.venue },
        { key: 'opp', label: 'Opponent', sort: (g) => team(g.oppId).short, cell: (g) => teamLink(team(g.oppId), { size: 's20', link: false }) },
        { key: 'score', label: 'Result', sort: (g) => g.gf - g.ga, cell: (g) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, h('span', { class: `pill ${g.result}`, title: RES[g.result] }, g.result), `${g.gf}–${g.ga}`) },
        { key: 'poss', label: 'Poss.', align: 'r', sort: (g) => g.stats.possession, cell: (g) => (g.stats.possession === null || g.stats.possession === undefined ? '–' : `${g.stats.possession.toFixed(0)}%`), hideMobile: true },
        { key: 'shots', label: 'Shots (SoT)', align: 'r', sort: (g) => g.stats.shots, cell: (g) => (g.stats.shots === null || g.stats.shots === undefined ? '–' : `${fmt.int(g.stats.shots)} (${fmt.int(g.stats.shotsOnTarget)})`), hideMobile: true },
        { key: 'cards', label: 'Cards', align: 'r', sort: (g) => g.yellow + g.red * 3, cell: (g) => `${g.yellow}Y${g.red ? ` ${g.red}R` : ''}` },
        { key: 'scorers', label: 'Scorers', sort: false, cell: (g) => h('span', { class: 'sec', style: { fontSize: '12.5px' } }, scorers(g)), hideMobile: true },
        { key: 'att', label: 'Attendance', align: 'r', sort: (g) => g.attendance, cell: (g) => (g.venue === 'H' && g.attendance ? fmt.int(g.attendance) : '–'), hideMobile: true },
      ],
      rows: games, sort: 'date', dir: 'desc', maxHeight: 560,
      onRowClick: (g) => openMatch(g.matchId),
      search: (g, q) => `${team(g.oppId).name} ${team(g.oppId).short} ${scorers(g)}`.toLowerCase().includes(q),
    });
  }

  paint();
  return h('div', { class: 'page', dataset: { title: tm.name } }, backRow, hero, filters, body);
}
