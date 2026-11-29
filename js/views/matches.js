// Matches explorer: every fixture with filters, a sortable table and a cards layout.
import { h, fmt, crest, teamLink, pageHead, segmented, select, empty } from '../ui.js';
import { S, memo, team, teamsSorted, period } from '../state.js';
import { openMatch, setQuery } from '../router.js';
import { dataTable } from '../components/table.js';
import { t, tn, stageLabel } from '../i18n.js';

function loadCss(name) {
  if (document.head.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

const STATUS = ['finished', 'upcoming', 'all'];
const VENUES = ['all', 'home', 'away'];
const RESULTS_LEAGUE = ['all', 'home', 'draw', 'away'];
const RESULTS_TEAM = ['all', 'win', 'draw', 'loss'];

/** League-phase matches plus (for leagues with tournaments) the selected tournament's knockouts, in kick-off order. */
const allMatches = () => memo('matches:all', () => [...S.matches, ...S.playoffs].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id)));
const stageShort = (m) => stageLabel((m.stageName ?? 'Playoffs').split(' - ').at(-1));

/** Lower-cased text blob per match for the search box (teams, venue, city, scorers/carded players, score). */
const searchIndex = () => memo('matches:search', () => new Map(allMatches().map((m) => {
  const a = team(m.home.id), b = team(m.away.id);
  const people = m.events.map((e) => e.player).filter(Boolean).join(' ');
  const score = m.completed || m.live ? `${m.home.score}-${m.away.score}` : '';
  return [m.id, [a.name, a.short, a.abbr, b.name, b.short, b.abbr, m.venue, m.city, people, score].filter(Boolean).join(' ').toLowerCase()];
})));

const matchweeks = () => memo('matches:mws', () =>
  [...new Set(S.matches.filter((m) => m.completed && m.matchweek).map((m) => m.matchweek))].sort((a, b) => b - a));

function applyFilters(st) {
  const idx = searchIndex();
  const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
  return allMatches().filter((m) => {
    if (st.stage === 'league' && m.knockout) return false;
    if (st.stage === 'playoffs' && !m.knockout) return false;
    if (st.status === 'finished' && !m.completed) return false;
    if (st.status === 'upcoming' && m.completed) return false;
    if (st.team && m.home.id !== st.team && m.away.id !== st.team) return false;
    if (st.team && st.venue === 'home' && m.home.id !== st.team) return false;
    if (st.team && st.venue === 'away' && m.away.id !== st.team) return false;
    if (st.mw && String(m.matchweek ?? '') !== st.mw) return false;
    if (st.result !== 'all') {
      if (!m.completed) return false;
      let d = m.home.score - m.away.score; // + = home win
      if (st.team) { if (m.away.id === st.team) d = -d; return st.result === 'win' ? d > 0 : st.result === 'draw' ? d === 0 : d < 0; }
      return st.result === 'home' ? d > 0 : st.result === 'draw' ? d === 0 : d < 0;
    }
    if (words.length) { const blob = idx.get(m.id) ?? ''; if (!words.every((w) => blob.includes(w))) return false; }
    return true;
  });
}

const goalTxt = (e) => `${e.playerShort ?? e.player ?? '?'} ${e.label}${e.kind === 'penGoal' ? ' (p)' : ''}${e.kind === 'ownGoal' ? ` ${t('(og)')}` : ''}`;
const stop = (el) => { el.addEventListener('click', (e) => e.stopPropagation()); return el; };

function toRow(m) {
  const played = m.completed || m.live;
  const hs = m.home.stats, as = m.away.stats;
  const yellow = m.cards.filter((c) => c.kind === 'yellow').length;
  const red = m.cards.filter((c) => c.kind === 'red').length;
  return {
    m, id: m.id, ts: m.ts, H: team(m.home.id), A: team(m.away.id),
    goals: played ? m.home.score + m.away.score : null,
    cards: played ? yellow + red : null, yellow, red,
    possession: hs.possession ?? null,
    shots: hs.shots != null && as.shots != null ? hs.shots + as.shots : null,
    scorers: m.goals.map(goalTxt).join(' · '),
  };
}

function scorePill(m) {
  if (m.live) return h('span', { class: 'score-pill num' }, `${m.home.score}–${m.away.score}`, h('span', { class: 'badge live', style: { marginLeft: '8px' } }, m.clock ?? t('LIVE')));
  if (m.completed) return h('span', { class: 'score-pill num', title: t('Open match details') }, `${m.home.score}–${m.away.score}`);
  return h('span', { class: 'score-pill upcoming num', title: t('Kick-off time') }, fmt.time(m.ts));
}

const columns = () => [
  { key: 'date', label: t('Date'), sort: (r) => r.ts, defaultDir: 'desc', cell: (r) => h('span', null, fmt.date(r.ts), h('span', { class: 'muted' }, ` · ${fmt.time(r.ts)}`)) },
  { key: 'mw', label: t('MW'), title: t('Matchweek (by games played)'), align: 'r', hideMobile: true, sort: (r) => r.m.matchweek ?? null, cell: (r) => r.m.matchweek ?? (r.m.knockout ? stageShort(r.m) : '–') },
  { key: 'home', label: t('Home'), align: 'r', sort: (r) => r.H.short, cell: (r) => stop(teamLink(r.H, { size: 's20', right: true })) },
  { key: 'score', label: t('Score'), align: 'c', sort: (r) => (r.m.completed || r.m.live ? r.m.home.score - r.m.away.score : null), cell: (r) => scorePill(r.m) },
  { key: 'away', label: t('Away'), sort: (r) => r.A.short, cell: (r) => stop(teamLink(r.A, { size: 's20' })) },
  { key: 'venue', label: t('Venue'), hideMobile: true, sort: (r) => r.m.venue ?? null, cell: (r) => r.m.venue ?? '–' },
  { key: 'att', label: t('Attendance'), title: t('Reported attendance (blank when unknown)'), align: 'r', hideMobile: true, sort: (r) => r.m.attendance, cell: (r) => (r.m.attendance ? fmt.int(r.m.attendance) : '–') },
  { key: 'goals', label: t('Goals'), align: 'r', hideMobile: true, sort: (r) => r.goals, cell: (r) => (r.goals == null ? '–' : r.goals) },
  {
    key: 'cards', label: t('Cards'), align: 'r', sort: (r) => r.cards,
    cell: (r) => (r.cards == null ? '–' : h('span', { class: 'cards-cell' },
      h('span', null, h('i', { class: 'card-ico yellow' }), r.yellow),
      r.red ? h('span', null, h('i', { class: 'card-ico red' }), r.red) : null)),
  },
  {
    key: 'poss', label: t('Possession'), title: t('Home – away possession'), align: 'r', hideMobile: true, sort: (r) => r.possession,
    cell: (r) => (r.m.home.stats.possession == null || r.m.away.stats.possession == null ? '–' : `${Math.round(r.m.home.stats.possession)}–${Math.round(r.m.away.stats.possession)}%`),
  },
  {
    key: 'shots', label: t('Shots'), title: t('Home – away shots'), align: 'r', hideMobile: true, sort: (r) => r.shots,
    cell: (r) => (r.shots == null ? '–' : `${r.m.home.stats.shots}–${r.m.away.stats.shots}`),
  },
  {
    key: 'scorers', label: t('Scorers'), sort: false, hideMobile: true,
    cell: (r) => (r.scorers ? h('span', { class: 'scorers-txt', title: r.scorers }, r.scorers) : h('span', { class: 'muted' }, '–')),
  },
];

function summaryText(list) {
  const fin = list.filter((m) => m.completed);
  const up = list.length - fin.length;
  const goals = fin.reduce((s, m) => s + m.home.score + m.away.score, 0);
  if (!fin.length && up) return tn(up, '{n} upcoming fixture', '{n} upcoming fixtures');
  const parts = [tn(fin.length, '{n} match', '{n} matches')];
  if (fin.length) parts.push(t('{goals} goals', { goals: fmt.int(goals) }), t('{n} goals/game', { n: fmt.n2(goals / fin.length) }));
  if (up) parts.push(t('{n} upcoming', { n: up }));
  return parts.join(' · ');
}

function matchCard(m) {
  const H = team(m.home.id), A = team(m.away.id);
  const played = m.completed || m.live;
  const label = played ? `${H.name} ${m.home.score}–${m.away.score} ${A.name}` : t('{home} v {away}, {date} {time}', { home: H.name, away: A.name, date: fmt.date(m.ts), time: fmt.time(m.ts) });
  return h('button', { class: 'match-card', type: 'button', 'aria-label': label, onClick: () => openMatch(m.id) },
    h('div', { class: 't' }, crest(H, 's32'), h('span', null, H.short)),
    h('div', { class: 'score' }, played
      ? [h('span', { class: m.home.score < m.away.score ? 'lose' : '' }, m.home.score), h('span', { class: 'dash' }, '–'), h('span', { class: m.away.score < m.home.score ? 'lose' : '' }, m.away.score)]
      : h('span', { style: { fontSize: '16px', fontWeight: 600 } }, fmt.time(m.ts))),
    h('div', { class: 't' }, crest(A, 's32'), h('span', null, A.short)),
    h('div', { class: 'foot' }, h('span', null, m.live ? h('span', { class: 'badge live' }, m.clock ?? t('LIVE')) : fmt.date(m.ts)), h('span', null, m.venue ?? '')));
}

function cardGroups(list) {
  if (!list.length) return [empty(t('No matches fit these filters.'))];
  const groups = new Map();
  for (const m of list) {
    const k = m.knockout ? `ko:${m.stageName ?? 'Playoffs'}` : m.completed ? m.matchweek ?? 0 : 'up';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  const tier = (k) => (k === 'up' ? 0 : typeof k === 'string' ? 1 : 2); // upcoming, then playoff rounds, then matchweeks (newest first)
  const latest = (k) => Math.max(...groups.get(k).map((m) => m.ts));
  const keys = [...groups.keys()].sort((a, b) => tier(a) - tier(b) || (tier(a) === 1 ? latest(b) - latest(a) : b - a));
  return keys.map((k) => {
    const ms = groups.get(k).slice().sort((a, b) => a.ts - b.ts);
    const fin = ms.filter((m) => m.completed);
    const goals = fin.reduce((s, m) => s + m.home.score + m.away.score, 0);
    const title = k === 'up' ? t('Upcoming fixtures') : typeof k === 'string' ? stageLabel(k.slice(3)) : k === 0 ? t('Other matches') : t('Matchweek {n}', { n: k });
    const meta = k === 'up' ? tn(ms.length, '{n} match · from {date}', '{n} matches · from {date}', { date: fmt.dateShort(ms[0].ts) })
      : tn(ms.length, '{n} match · {goals} goals · {date}', '{n} matches · {goals} goals · {date}', { goals: fmt.int(goals), date: fmt.dateShort(ms[0].ts) });
    return h('div', { class: 'mw-block' },
      h('div', { class: 'mw-head' }, h('h3', null, title), h('span', null, meta)),
      h('div', { class: 'match-cards' }, ms.map(matchCard)));
  });
}

export default async function render(ctx) {
  loadCss('matches');
  const q = ctx.query ?? {};
  const st = {
    team: q.team && S.teams.has(q.team) ? q.team : '',
    mw: q.mw && /^\d+$/.test(q.mw) ? q.mw : '',
    result: q.result ?? 'all',
    venue: VENUES.includes(q.venue) ? q.venue : 'all',
    status: STATUS.includes(q.status) ? q.status : 'finished',
    stage: ['league', 'playoffs'].includes(q.stage) ? q.stage : 'all',
    q: q.q ?? '',
    view: q.view === 'cards' ? 'cards' : 'table',
  };
  const validResults = () => (st.team ? RESULTS_TEAM : RESULTS_LEAGUE);
  if (!validResults().includes(st.result)) st.result = 'all';
  if (!st.team) st.venue = 'all';

  /* ───── controls (one filter row) ───── */
  const resultBox = h('span', { style: { display: 'inline-flex' } });
  const venueBox = h('span', { style: { display: 'inline-flex' } });
  const resultOptions = () => (st.team
    ? [{ value: 'all', label: t('All') }, { value: 'win', label: t('Win') }, { value: 'draw', label: t('Draw') }, { value: 'loss', label: t('Loss') }]
    : [{ value: 'all', label: t('All') }, { value: 'home', label: t('Home win') }, { value: 'draw', label: t('Draw') }, { value: 'away', label: t('Away win') }]);
  const drawResult = () => resultBox.replaceChildren(segmented(resultOptions(), st.result, (v) => { st.result = v; paint(); }, { label: t('Result') }));
  const drawVenue = () => {
    venueBox.replaceChildren(segmented([{ value: 'all', label: t('All') }, { value: 'home', label: t('Home') }, { value: 'away', label: t('Away') }], st.venue, (v) => { st.venue = v; paint(); }, { label: t('Home or away') }));
    venueBox.style.opacity = st.team ? '' : '.45';
    venueBox.style.pointerEvents = st.team ? '' : 'none';
    venueBox.setAttribute('title', st.team ? '' : t('Pick a team to filter by home or away'));
    venueBox.setAttribute('aria-disabled', String(!st.team));
  };
  drawResult(); drawVenue();

  const teamSel = select([{ value: '', label: t('All teams') }, ...teamsSorted().map((tm) => ({ value: tm.id, label: tm.name }))], st.team, (v) => {
    st.team = v;
    if (!validResults().includes(st.result)) st.result = 'all';
    if (!st.team) st.venue = 'all';
    drawResult(); drawVenue(); paint();
  }, { label: t('Team') });
  const mwSel = select([{ value: '', label: t('All matchweeks') }, ...matchweeks().map((n) => ({ value: String(n), label: t('Matchweek {n}', { n }) }))], st.mw, (v) => { st.mw = v; paint(); }, { label: t('Matchweek') });
  const stageSel = S.playoffs.length ? select([{ value: 'all', label: t('All stages') }, { value: 'league', label: t('League phase') }, { value: 'playoffs', label: t('Playoffs') }], st.stage, (v) => { st.stage = v; paint(); }, { label: t('Stage') }) : null;
  const statusSeg = segmented([{ value: 'finished', label: t('Finished') }, { value: 'upcoming', label: t('Upcoming') }, { value: 'all', label: t('All') }], st.status, (v) => { st.status = v; paint(); }, { label: t('Status') });
  const search = h('input', { class: 'search', type: 'search', placeholder: t('Search teams, scorers, venues…'), 'aria-label': t('Search matches'), value: st.q, onInput: (e) => { st.q = e.target.value.trim(); paint(); } });
  const viewSeg = segmented([{ value: 'table', label: t('Table') }, { value: 'cards', label: t('Cards') }], st.view, (v) => { st.view = v; paint(); }, { label: t('Layout') });

  const filters = h('div', { class: 'filters' }, teamSel, mwSel, stageSel, resultBox, venueBox, statusSeg, search, h('span', { class: 'spacer' }), viewSeg);

  /* ───── content ───── */
  const summary = h('p', { class: 'matches-summary num', role: 'status', 'aria-live': 'polite' });
  const table = dataTable({ columns: columns(), rows: applyFilters(st).map(toRow), sort: 'date', dir: 'desc', pageSize: 25, onRowClick: (r) => openMatch(r.id), emptyText: t('No matches fit these filters.') });
  const tableCard = h('section', { class: 'card' }, table);
  const cardsEl = h('div', { hidden: true });

  function paint() {
    const list = applyFilters(st);
    summary.textContent = summaryText(list);
    tableCard.hidden = st.view !== 'table';
    cardsEl.hidden = st.view !== 'cards';
    if (st.view === 'table') table.setRows(list.map(toRow));
    else cardsEl.replaceChildren(...cardGroups(list));
    setQuery({
      team: st.team, mw: st.mw,
      result: st.result === 'all' ? '' : st.result,
      venue: st.venue === 'all' ? '' : st.venue,
      status: st.status === 'finished' ? '' : st.status,
      stage: st.stage === 'all' ? '' : st.stage,
      q: st.q, view: st.view === 'table' ? '' : st.view,
    });
  }

  const page = h('div', { class: 'page', dataset: { title: t('Matches') } },
    pageHead({ eyebrow: t('Matches'), title: t('Match explorer'), sub: t('Every game in {period}. Filter by team, matchweek or result, then open any match for its timeline, stats and lineups.', { period: period() }) }),
    filters, summary, tableCard, cardsEl);
  paint();
  return page;
}
