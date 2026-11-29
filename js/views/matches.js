// Matches explorer: every fixture with filters, a sortable table and a cards layout.
import { h, fmt, crest, teamLink, pageHead, segmented, select, empty } from '../ui.js';
import { S, memo, team, teamsSorted, period } from '../state.js';
import { openMatch, setQuery } from '../router.js';
import { dataTable } from '../components/table.js';

function loadCss(name) {
  if (document.head.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

const STATUS = ['finished', 'upcoming', 'all'];
const VENUES = ['all', 'home', 'away'];
const RESULTS_LEAGUE = ['all', 'home', 'draw', 'away'];
const RESULTS_TEAM = ['all', 'win', 'draw', 'loss'];

/** Lower-cased text blob per match for the search box (teams, venue, city, scorers/carded players, score). */
const searchIndex = () => memo('matches:search', () => new Map(S.matches.map((m) => {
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
  return S.matches.filter((m) => {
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
    if (words.length) { const t = idx.get(m.id) ?? ''; if (!words.every((w) => t.includes(w))) return false; }
    return true;
  });
}

const goalTxt = (e) => `${e.playerShort ?? e.player ?? '?'} ${e.label}${e.kind === 'penGoal' ? ' (p)' : ''}${e.kind === 'ownGoal' ? ' (og)' : ''}`;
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
  if (m.live) return h('span', { class: 'score-pill num' }, `${m.home.score}–${m.away.score}`, h('span', { class: 'badge live', style: { marginLeft: '8px' } }, m.clock ?? 'LIVE'));
  if (m.completed) return h('span', { class: 'score-pill num', title: 'Open match details' }, `${m.home.score}–${m.away.score}`);
  return h('span', { class: 'score-pill upcoming num', title: 'Kick-off time' }, fmt.time(m.ts));
}

const COLUMNS = [
  { key: 'date', label: 'Date', sort: (r) => r.ts, defaultDir: 'desc', cell: (r) => h('span', null, fmt.date(r.ts), h('span', { class: 'muted' }, ` · ${fmt.time(r.ts)}`)) },
  { key: 'mw', label: 'MW', title: 'Matchweek (by games played)', align: 'r', sort: (r) => r.m.matchweek ?? null, cell: (r) => r.m.matchweek ?? '–' },
  { key: 'home', label: 'Home', align: 'r', sort: (r) => r.H.short, cell: (r) => stop(teamLink(r.H, { size: 's20', right: true })) },
  { key: 'score', label: 'Score', align: 'c', sort: (r) => (r.m.completed || r.m.live ? r.m.home.score - r.m.away.score : null), cell: (r) => scorePill(r.m) },
  { key: 'away', label: 'Away', sort: (r) => r.A.short, cell: (r) => stop(teamLink(r.A, { size: 's20' })) },
  { key: 'venue', label: 'Venue', hideMobile: true, sort: (r) => r.m.venue ?? null, cell: (r) => r.m.venue ?? '–' },
  { key: 'att', label: 'Attendance', title: 'Reported attendance (blank when unknown)', align: 'r', hideMobile: true, sort: (r) => r.m.attendance, cell: (r) => (r.m.attendance ? fmt.int(r.m.attendance) : '–') },
  { key: 'goals', label: 'Goals', align: 'r', sort: (r) => r.goals, cell: (r) => (r.goals == null ? '–' : r.goals) },
  {
    key: 'cards', label: 'Cards', align: 'r', sort: (r) => r.cards,
    cell: (r) => (r.cards == null ? '–' : h('span', { class: 'cards-cell' },
      h('span', null, h('i', { class: 'card-ico yellow' }), r.yellow),
      r.red ? h('span', null, h('i', { class: 'card-ico red' }), r.red) : null)),
  },
  {
    key: 'poss', label: 'Possession', title: 'Home – away possession', align: 'r', hideMobile: true, sort: (r) => r.possession,
    cell: (r) => (r.m.home.stats.possession == null || r.m.away.stats.possession == null ? '–' : `${Math.round(r.m.home.stats.possession)}–${Math.round(r.m.away.stats.possession)}%`),
  },
  {
    key: 'shots', label: 'Shots', title: 'Home – away shots', align: 'r', hideMobile: true, sort: (r) => r.shots,
    cell: (r) => (r.shots == null ? '–' : `${r.m.home.stats.shots}–${r.m.away.stats.shots}`),
  },
  {
    key: 'scorers', label: 'Scorers', sort: false, hideMobile: true,
    cell: (r) => (r.scorers ? h('span', { class: 'scorers-txt', title: r.scorers }, r.scorers) : h('span', { class: 'muted' }, '–')),
  },
];

function summaryText(list) {
  const fin = list.filter((m) => m.completed);
  const up = list.length - fin.length;
  const goals = fin.reduce((s, m) => s + m.home.score + m.away.score, 0);
  if (!fin.length && up) return `${up} upcoming ${up === 1 ? 'fixture' : 'fixtures'}`;
  const parts = [`${fin.length} ${fin.length === 1 ? 'match' : 'matches'}`];
  if (fin.length) parts.push(`${fmt.int(goals)} goals`, `${fmt.n2(goals / fin.length)} goals/game`);
  if (up) parts.push(`${up} upcoming`);
  return parts.join(' · ');
}

function matchCard(m) {
  const H = team(m.home.id), A = team(m.away.id);
  const played = m.completed || m.live;
  const label = played ? `${H.name} ${m.home.score}–${m.away.score} ${A.name}` : `${H.name} v ${A.name}, ${fmt.date(m.ts)} ${fmt.time(m.ts)}`;
  return h('button', { class: 'match-card', type: 'button', 'aria-label': label, onClick: () => openMatch(m.id) },
    h('div', { class: 't' }, crest(H, 's32'), h('span', null, H.short)),
    h('div', { class: 'score' }, played
      ? [h('span', { class: m.home.score < m.away.score ? 'lose' : '' }, m.home.score), h('span', { class: 'dash' }, '–'), h('span', { class: m.away.score < m.home.score ? 'lose' : '' }, m.away.score)]
      : h('span', { style: { fontSize: '16px', fontWeight: 600 } }, fmt.time(m.ts))),
    h('div', { class: 't' }, crest(A, 's32'), h('span', null, A.short)),
    h('div', { class: 'foot' }, h('span', null, m.live ? h('span', { class: 'badge live' }, m.clock ?? 'LIVE') : fmt.date(m.ts)), h('span', null, m.venue ?? '')));
}

function cardGroups(list) {
  if (!list.length) return [empty('No matches fit these filters.')];
  const groups = new Map();
  for (const m of list) {
    const k = m.completed ? m.matchweek ?? 0 : 'up';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  const keys = [...groups.keys()].sort((a, b) => (a === 'up' ? -1 : b === 'up' ? 1 : b - a));
  return keys.map((k) => {
    const ms = groups.get(k).slice().sort((a, b) => a.ts - b.ts);
    const fin = ms.filter((m) => m.completed);
    const goals = fin.reduce((s, m) => s + m.home.score + m.away.score, 0);
    const title = k === 'up' ? 'Upcoming fixtures' : k === 0 ? 'Other matches' : `Matchweek ${k}`;
    const meta = k === 'up' ? `${ms.length} ${ms.length === 1 ? 'match' : 'matches'} · from ${fmt.dateShort(ms[0].ts)}`
      : `${ms.length} ${ms.length === 1 ? 'match' : 'matches'} · ${fmt.int(goals)} goals · ${fmt.dateShort(ms[0].ts)}`;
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
    ? [{ value: 'all', label: 'All' }, { value: 'win', label: 'Win' }, { value: 'draw', label: 'Draw' }, { value: 'loss', label: 'Loss' }]
    : [{ value: 'all', label: 'All' }, { value: 'home', label: 'Home win' }, { value: 'draw', label: 'Draw' }, { value: 'away', label: 'Away win' }]);
  const drawResult = () => resultBox.replaceChildren(segmented(resultOptions(), st.result, (v) => { st.result = v; paint(); }, { label: 'Result' }));
  const drawVenue = () => {
    venueBox.replaceChildren(segmented([{ value: 'all', label: 'All' }, { value: 'home', label: 'Home' }, { value: 'away', label: 'Away' }], st.venue, (v) => { st.venue = v; paint(); }, { label: 'Venue' }));
    venueBox.style.opacity = st.team ? '' : '.45';
    venueBox.style.pointerEvents = st.team ? '' : 'none';
    venueBox.setAttribute('title', st.team ? '' : 'Pick a team to filter by home or away');
    venueBox.setAttribute('aria-disabled', String(!st.team));
  };
  drawResult(); drawVenue();

  const teamSel = select([{ value: '', label: 'All teams' }, ...teamsSorted().map((t) => ({ value: t.id, label: t.name }))], st.team, (v) => {
    st.team = v;
    if (!validResults().includes(st.result)) st.result = 'all';
    if (!st.team) st.venue = 'all';
    drawResult(); drawVenue(); paint();
  }, { label: 'Team' });
  const mwSel = select([{ value: '', label: 'All matchweeks' }, ...matchweeks().map((n) => ({ value: String(n), label: `Matchweek ${n}` }))], st.mw, (v) => { st.mw = v; paint(); }, { label: 'Matchweek' });
  const statusSeg = segmented([{ value: 'finished', label: 'Finished' }, { value: 'upcoming', label: 'Upcoming' }, { value: 'all', label: 'All' }], st.status, (v) => { st.status = v; paint(); }, { label: 'Status' });
  const search = h('input', { class: 'search', type: 'search', placeholder: 'Search teams, scorers, venues…', 'aria-label': 'Search matches', value: st.q, onInput: (e) => { st.q = e.target.value.trim(); paint(); } });
  const viewSeg = segmented([{ value: 'table', label: 'Table' }, { value: 'cards', label: 'Cards' }], st.view, (v) => { st.view = v; paint(); }, { label: 'Layout' });

  const filters = h('div', { class: 'filters' }, teamSel, mwSel, resultBox, venueBox, statusSeg, search, h('span', { class: 'spacer' }), viewSeg);

  /* ───── content ───── */
  const summary = h('p', { class: 'matches-summary num', role: 'status', 'aria-live': 'polite' });
  const table = dataTable({ columns: COLUMNS, rows: applyFilters(st).map(toRow), sort: 'date', dir: 'desc', pageSize: 25, onRowClick: (r) => openMatch(r.id), emptyText: 'No matches fit these filters.' });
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
      q: st.q, view: st.view === 'table' ? '' : st.view,
    });
  }

  const page = h('div', { class: 'page', dataset: { title: 'Matches' } },
    pageHead({ eyebrow: 'Matches', title: 'Match explorer', sub: `Every game in ${period()}. Filter by team, matchweek or result, then open any match for its timeline, stats and lineups.` }),
    filters, summary, tableCard, cardsEl);
  paint();
  return page;
}
