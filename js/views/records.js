// Records & insights: extremes, streak boards, home advantage and the season's goal timeline.
import { h, fmt, teamLink, pageHead, segmented, empty } from '../ui.js';
import { chartCard, baseOption, catAxis, valAxis, legendOpt, tip, tipHtml, lineStyle } from '../charts.js';
import { S, memo, team, finished, seasonTitle, period } from '../state.js';
import { records, STREAKS, matchweekTrend } from '../stats.js';
import { openMatch, setQuery } from '../router.js';

const one = (ps) => [].concat(ps)[0];
const cols = (...specs) => specs.map(([key, label, align = 'r', cell]) => ({ key, label, align, cell }));
const SHADOW = { type: 'shadow', shadowStyle: { color: 'rgba(137,135,129,.10)' } };

const shortMatch = (m) => `${team(m.home.id).short} ${m.home.score}–${m.away.score} ${team(m.away.id).short}`;
const when = (m) => `${fmt.dateShort(m.ts)}${m.matchweek ? ` · MW ${m.matchweek}` : ''}`;
const margin = (m) => Math.abs(m.home.score - m.away.score);
const total = (m) => m.home.score + m.away.score;
const ownGoalTag = (e) => (e.kind === 'ownGoal' ? ' (og)' : e.kind === 'penGoal' ? ' (pen)' : '');

const rec = () => memo('rec:records', () => records(S.matches, S.games));

/** Games where the eventual winner trailed at some point, ranked by the deficit they overcame. */
const comebacks = () => memo('rec:comebacks', () => finished().map((m) => {
  if (m.home.score === m.away.score) return null;
  const winner = m.home.score > m.away.score ? m.home : m.away;
  let d = 0, worst = 0;
  for (const e of m.goals) { d += e.teamId === winner.id ? 1 : -1; worst = Math.min(worst, d); }
  return worst < 0 ? { m, winner, deficit: -worst } : null;
}).filter(Boolean).sort((a, b) => b.deficit - a.deficit || margin(b.m) - margin(a.m) || b.m.ts - a.m.ts));

const redCards = () => memo('rec:reds', () => finished()
  .flatMap((m) => m.cards.filter((c) => c.kind === 'red').map((e) => ({ m, e })))
  .sort((a, b) => b.m.ts - a.m.ts || b.e.key - a.e.key));

/* ───────── rank-list card ───────── */
function rankCard({ title, subtitle, items, span = 'col-4', none = 'Nothing here yet.' }) {
  const list = items.length
    ? h('ul', { class: 'rank-list' }, items.map((it, i) => h('li', {
      class: it.onClick ? 'clickable' : '', tabindex: it.onClick ? 0 : undefined, onClick: it.onClick,
      onKeydown: it.onClick ? (e) => { if (e.key === 'Enter') it.onClick(); } : undefined,
    },
    h('span', { class: 'n' }, i + 1),
    h('div', { class: 'main' }, h('b', null, it.main), it.sub && h('small', null, it.sub)),
    h('span', { class: 'val' }, it.val))))
    : empty(none);
  return h('section', { class: `card ${span}` }, h('div', { class: 'card-head' }, h('div', null, h('h3', null, title), subtitle && h('p', null, subtitle))), list);
}

const matchItem = (m, val, sub) => ({ main: shortMatch(m), sub: sub ?? when(m), val, onClick: () => openMatch(m.id) });

/* ───────── cards ───────── */
function streakCard(key) {
  const def = STREAKS[key];
  const board = (rec().streaks[key] ?? []).filter((r) => r.longest > 0);
  return rankCard({
    title: def.label, span: 'col-4', subtitle: `Longest run in ${period()}, by team.`,
    items: board.map((r) => ({
      main: teamLink(team(r.teamId), { size: 's20' }),
      sub: `Games ${r.from}–${r.to} · current run ${r.current}`,
      val: r.longest,
    })),
  });
}

function homeAdvantageCard() {
  const trend = memo('rec:trend', () => matchweekTrend(finished()));
  const sm = S.summary;
  const pc = (v) => (v ? +(v * 100).toFixed(1) : null);
  return chartCard({
    title: 'Home advantage by matchweek', span: 'col-8', height: 320,
    subtitle: 'Share of results in each matchweek: home wins, draws and away wins.',
    option: (t) => baseOption(t, {
      grid: { left: 6, right: 14, top: 38, bottom: 6, containLabel: true },
      legend: legendOpt(t),
      tooltip: tip(t, {
        axisPointer: SHADOW,
        formatter: (ps) => {
          const x = trend[one(ps)?.dataIndex ?? 0] ?? { mw: '–', homeWinPct: 0, drawPct: 0, awayWinPct: 0, matches: 0 };
          return tipHtml(t, `Matchweek ${x.mw} · ${x.matches} matches`, [
            { color: t.series[0], label: 'Home wins', value: fmt.pct(x.homeWinPct) },
            { color: t.text3, label: 'Draws', value: fmt.pct(x.drawPct) },
            { color: t.series[1], label: 'Away wins', value: fmt.pct(x.awayWinPct) },
          ]);
        },
      }),
      xAxis: catAxis(t, trend.map((x) => x.mw)),
      yAxis: valAxis(t, { min: 0, max: 100, interval: 25, axisLabel: { color: t.text3, fontSize: 11.5, formatter: '{value}%' } }),
      series: [
        ['Home wins', 'homeWinPct', t.series[0], 0],
        ['Draws', 'drawPct', t.text3, 0],
        ['Away wins', 'awayWinPct', t.series[1], [4, 4, 0, 0]],
      ].map(([name, k, color, radius]) => ({
        name, type: 'bar', stack: 'results', barMaxWidth: 24, itemStyle: { color },
        data: trend.map((x) => ({ value: pc(x[k]), itemStyle: { color, borderColor: t.surface, borderWidth: 1, borderRadius: radius } })),
      })),
    }),
    table: () => ({
      columns: cols(['mw', 'Matchweek', 'l'], ['matches', 'Matches'], ['h', 'Home wins', 'r', (r) => fmt.pct(r.homeWinPct)], ['d', 'Draws', 'r', (r) => fmt.pct(r.drawPct)], ['a', 'Away wins', 'r', (r) => fmt.pct(r.awayWinPct)])
        .map((c) => ({ ...c, sort: { h: (r) => r.homeWinPct, d: (r) => r.drawPct, a: (r) => r.awayWinPct }[c.key] })),
      rows: trend,
    }),
    foot: `Results split: home ${fmt.pct(sm.homeWins / sm.played)} · draw ${fmt.pct(sm.draws / sm.played)} · away ${fmt.pct(sm.awayWins / sm.played)}.`,
  });
}

function goalTimelineCard() {
  const rows = memo('rec:timeline', () => {
    let run = 0;
    return matchweekTrend(finished()).map((x) => { const goals = Math.round(x.goalsPg * x.matches); run += goals; return { mw: x.mw, matches: x.matches, goals, cum: run }; });
  });
  return chartCard({
    title: 'Cumulative goals', span: 'col-4', height: 280,
    subtitle: 'Cumulative league goals by matchweek.',
    option: (t) => baseOption(t, {
      grid: { left: 6, right: 16, top: 22, bottom: 6, containLabel: true },
      tooltip: tip(t, {
        formatter: (ps) => {
          const x = rows[one(ps)?.dataIndex ?? 0] ?? { mw: '–', goals: 0, cum: 0 };
          return tipHtml(t, `Matchweek ${x.mw}`, [{ color: t.series[0], label: 'Goals this week', value: String(x.goals) }, { label: 'Running total', value: String(x.cum) }]);
        },
      }),
      xAxis: catAxis(t, rows.map((x) => x.mw), { boundaryGap: false }),
      yAxis: valAxis(t, { min: 0 }),
      series: [{ name: 'Total goals', type: 'line', data: rows.map((x) => x.cum), ...lineStyle(t, t.series[0]), showSymbol: rows.length < 4, areaStyle: { color: t.series[0], opacity: 0.1 } }],
    }),
    table: () => ({ columns: cols(['mw', 'Matchweek', 'l'], ['matches', 'Matches'], ['goals', 'Goals'], ['cum', 'Running total']), rows }),
  });
}

/* ───────── page ───────── */
export default async function render(ctx) {
  const sm = S.summary;
  const root = h('div', { class: 'page', dataset: { title: 'Records' } });
  root.append(pageHead({
    eyebrow: seasonTitle(), title: 'Records & insights',
    sub: sm.played ? `Extremes, streaks and patterns from ${fmt.int(sm.played)} matches.` : 'Waiting for the first matches of the season.',
  }));
  if (!sm.played) { root.append(h('div', { class: 'card' }, empty('No finished matches yet. Records will appear after the first round.'))); return root; }

  const r = rec();
  const cb = comebacks();
  const reds = redCards();

  /* single control row: which streak the streak card shows */
  const q = ctx?.query ?? {};
  let key = STREAKS[q.streak] ? q.streak : 'win';
  let streakEl = streakCard(key);
  const control = h('div', { class: 'filters' },
    h('span', { class: 'muted', style: { fontSize: '12.5px', fontWeight: 500 } }, 'Streak board'),
    h('div', { style: { maxWidth: '100%', overflowX: 'auto' } },
      segmented(Object.entries(STREAKS).map(([k, d]) => ({ value: k, label: d.label })), key, (v) => {
        key = v; setQuery({ streak: v === 'win' ? null : v });
        const next = streakCard(v);
        streakEl.replaceWith(next); streakEl = next;
      }, { label: 'Streak type', sm: true })));

  const grid = h('div', { class: 'grid' },
    streakEl,
    homeAdvantageCard(),
    rankCard({
      title: 'Biggest wins', subtitle: 'By goal margin.', items: r.biggestWins.map((m) => matchItem(m, `+${margin(m)}`)),
    }),
    rankCard({
      title: 'Highest-scoring games', subtitle: 'Total goals by both teams.', items: r.highestScoring.map((m) => matchItem(m, total(m))),
    }),
    rankCard({
      title: 'Biggest comebacks', subtitle: 'Winners who trailed, by the deficit overcome.', none: 'No team has won from behind yet.',
      items: cb.slice(0, 5).map((x) => matchItem(x.m, `${x.deficit} down`, `${team(x.winner.id).short} won · ${when(x.m)}`)),
    }),
    rankCard({
      title: 'Latest goals', subtitle: 'Latest by match minute, including stoppage time.',
      items: r.latestGoals.map(({ m, e }) => ({ main: `${e.player ?? 'Unknown'}${ownGoalTag(e)}`, sub: `${shortMatch(m)} · ${fmt.dateShort(m.ts)}`, val: e.label, onClick: () => openMatch(m.id) })),
    }),
    rankCard({
      title: 'Earliest goals', subtitle: `Quickest goals in ${period()}.`,
      items: r.earliestGoals.map(({ m, e }) => ({ main: `${e.player ?? 'Unknown'}${ownGoalTag(e)}`, sub: `${shortMatch(m)} · ${fmt.dateShort(m.ts)}`, val: e.label, onClick: () => openMatch(m.id) })),
    }),
    rankCard({
      title: 'Red cards', subtitle: reds.length ? `${reds.length} in ${period()}, most recent first.` : 'None.', none: `No red cards in ${period()}.`,
      items: reds.slice(0, 5).map(({ m, e }) => ({ main: `${e.player ?? 'Unknown'}`, sub: `${team(e.teamId).short} · ${shortMatch(m)}`, val: e.label, onClick: () => openMatch(m.id) })),
    }),
    rankCard({
      title: 'Most cards in a match', subtitle: 'Yellow and red combined.', none: 'No cards recorded yet.',
      items: r.mostCards.map((m) => matchItem(m, m.cards.length, `${m.cards.filter((c) => c.kind === 'yellow').length} yellow · ${m.cards.filter((c) => c.kind === 'red').length} red · ${fmt.dateShort(m.ts)}`)),
    }),
    rankCard({
      title: 'Biggest crowds', subtitle: `Matches with a reported crowd only (${sm.attendanceKnown} of ${sm.played}).`, none: 'No crowd figures reported yet.',
      items: r.biggestCrowds.map((m) => matchItem(m, fmt.int(m.attendance), `${m.venue ?? ''} · ${fmt.dateShort(m.ts)}`)),
    }),
    rankCard({
      title: 'Smallest crowds', subtitle: 'Reported crowds only. Zero means not reported, so it is excluded.', none: 'No crowd figures reported yet.',
      items: r.smallestCrowds.map((m) => matchItem(m, fmt.int(m.attendance), `${m.venue ?? ''} · ${fmt.dateShort(m.ts)}`)),
    }),
    rankCard({
      title: 'Wins with the least possession', subtitle: 'Winners who saw the least of the ball.', none: 'No possession data yet.',
      items: r.winsWithLowPossession.map(({ m, w, poss }) => {
        const loser = w.id === m.home.id ? m.away : m.home;
        return { main: `${team(w.id).short} ${w.score}–${loser.score} ${team(loser.id).short}`, sub: when(m), val: `${poss.toFixed(0)}%`, onClick: () => openMatch(m.id) };
      }),
    }),
    rankCard({
      title: 'Most shots in a match', subtitle: 'Total shots by both teams.', none: 'No shot data yet.',
      items: r.mostShots.map((m) => matchItem(m, (m.home.stats.shots ?? 0) + (m.away.stats.shots ?? 0), `${m.home.stats.shots ?? '–'} v ${m.away.stats.shots ?? '–'} shots · ${fmt.dateShort(m.ts)}`)),
    }),
    goalTimelineCard());

  root.append(control, grid);
  return root;
}
