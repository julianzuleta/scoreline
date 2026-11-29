// Results grid: N×N cross-table (home team down the side, away team across the top).
import { h, fmt, crest, pageHead, segmented, select } from '../ui.js';
import { S, memo, team } from '../state.js';
import { openMatch, setQuery, href } from '../router.js';
import { tally } from '../stats.js';

function loadCss(name) {
  if (document.head.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

const VIEWS = ['result', 'gd', 'goals'];

/** home|away → { finished: Match[], upcoming: Match[] } (kick-off order) */
const pairs = () => memo('grid:pairs', () => {
  const map = new Map();
  for (const m of S.matches) {
    const k = `${m.home.id}|${m.away.id}`;
    const e = map.get(k) ?? { finished: [], upcoming: [] };
    (m.completed ? e.finished : e.upcoming).push(m);
    map.set(k, e);
  }
  return map;
});

/** Per-team home / away W-D-L strings for the summary columns. */
const records = () => memo('grid:records', () => new Map([...S.games].map(([id, games]) => {
  const rec = (v) => { const t = tally(games.filter((g) => g.venue === v)); return { text: `${t.W}-${t.D}-${t.L}`, played: t.P }; };
  return [id, { home: rec('H'), away: rec('A') }];
})));

const margin = (m) => m.home.score - m.away.score;
const resultClass = (m) => { const d = margin(m); return d === 0 ? 'mx-d' : d > 0 ? `mx-w${Math.min(d, 3)}` : `mx-l${Math.min(-d, 3)}`; };
const heatClass = (m) => `mx-g${Math.min(Math.max(m.home.score + m.away.score - 1, 0), 4)}`;

const LEGENDS = {
  diverging: [
    ['mx-w3', 'Home win by 3+'], ['mx-w2', 'by 2'], ['mx-w1', 'by 1'], ['mx-d', 'Draw'],
    ['mx-l1', 'Away win by 1'], ['mx-l2', 'by 2'], ['mx-l3', 'by 3+'],
  ],
  heat: [['mx-g0', '0–1 goals'], ['mx-g1', '2'], ['mx-g2', '3'], ['mx-g3', '4'], ['mx-g4', '5+']],
};

export default async function render(ctx) {
  loadCss('grid');
  const q = ctx.query ?? {};
  const st = { view: VIEWS.includes(q.view) ? q.view : 'result', hl: q.hl && S.teams.has(q.hl) ? q.hl : '' };
  const order = S.table.map((r) => team(r.teamId));

  const matrixHolder = h('div', { class: 'matrix-wrap' });
  const legendHolder = h('div', { class: 'legend mx-legend' });

  function cell(home, away) {
    const dim = st.hl && home.id !== st.hl && away.id !== st.hl ? ' mx-dim' : '';
    if (home.id === away.id) return h('td', { class: `self${dim}`, 'aria-hidden': 'true' });
    const e = pairs().get(`${home.id}|${away.id}`);
    const fin = e?.finished ?? [];
    if (!fin.length) {
      const next = e?.upcoming?.[0];
      return h('td', { class: `none${dim}`, title: next ? `${home.name} v ${away.name} · ${fmt.date(next.ts)}` : `${home.name} v ${away.name} · not played yet` });
    }
    const m = fin[fin.length - 1];
    const hs = m.home.score, as = m.away.score;
    const text = st.view === 'gd' ? fmt.signed(hs - as) : st.view === 'goals' ? String(hs + as) : `${hs}–${as}`;
    const cls = st.view === 'goals' ? heatClass(m) : resultClass(m);
    const label = `${home.name} ${hs}–${as} ${away.name}${fin.length > 1 ? ` (latest of ${fin.length} meetings)` : ''}`;
    return h('td', {
      class: `cell ${cls}${dim}`, title: label, 'aria-label': label, role: 'button', tabindex: '0',
      onClick: () => openMatch(m.id),
      onKeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openMatch(m.id); } },
    }, text, fin.length > 1 ? h('sup', { class: 'mx-dup' }, `×${fin.length}`) : null);
  }

  function matrix() {
    const recs = records();
    const dimTeam = (t) => (st.hl && t.id !== st.hl ? ' mx-dim' : '');
    const head = h('thead', null, h('tr', null,
      h('th', { class: 'corner' }, h('span', { class: 'muted' }, 'Home ↓ · Away →')),
      order.map((a) => h('th', { class: `col${dimTeam(a)}`, scope: 'col' }, h('a', { class: 'th-team', href: href.team(a.id), title: a.name }, crest(a, 's20'), a.abbr))),
      h('th', { class: 'sum-h', scope: 'col', title: 'Home record as W-D-L' }, 'Home'),
      h('th', { class: 'sum-h', scope: 'col', title: 'Away record as W-D-L' }, 'Away')));
    const body = h('tbody', null, order.map((home) => {
      const r = recs.get(home.id);
      return h('tr', null,
        h('th', { scope: 'row', class: dimTeam(home).trim() }, h('a', { class: 'th-team', href: href.team(home.id), title: home.name }, crest(home, 's20'), home.short)),
        order.map((away) => cell(home, away)),
        h('td', { class: `sum${dimTeam(home)}`, title: `${home.name} at home: wins-draws-losses` }, r?.home.played ? r.home.text : '–'),
        h('td', { class: `sum${dimTeam(home)}`, title: `${home.name} away: wins-draws-losses` }, r?.away.played ? r.away.text : '–'));
    }));
    return h('table', { class: 'matrix', 'aria-label': 'Results grid: home teams down the side, away teams across the top' }, head, body);
  }

  function draw() {
    matrixHolder.replaceChildren(matrix());
    const items = st.view === 'goals' ? LEGENDS.heat : LEGENDS.diverging;
    legendHolder.replaceChildren(h('strong', { style: { color: 'var(--text-2)', fontWeight: 600 } }, st.view === 'goals' ? 'Total goals' : st.view === 'gd' ? 'Goal difference' : 'Result'),
      ...items.map(([cls, label]) => h('span', null, h('i', { class: `mx-sw ${cls}` }), label)));
    setQuery({ view: st.view === 'result' ? '' : st.view, hl: st.hl });
  }

  const filters = h('div', { class: 'filters' },
    segmented([{ value: 'result', label: 'Scoreline' }, { value: 'gd', label: 'Goal difference' }, { value: 'goals', label: 'Total goals' }], st.view, (v) => { st.view = v; draw(); }, { label: 'What each cell shows' }),
    select([{ value: '', label: 'Highlight a team…' }, ...order.map((t) => ({ value: t.id, label: t.name }))], st.hl, (v) => { st.hl = v; draw(); }, { label: 'Highlight a team' }));

  const caption = h('div', { class: 'card-foot mx-caption' },
    'How to read it: each row is a home team and each column an away team, ordered by league position. Read across a row for how a team has done at home, down a column for how visitors have fared there. ',
    'Colour shows who won and by how much (blue = home win, red = away win, grey = draw) or, in total-goals mode, how many goals were scored. ',
    'Click a cell for the match; ×2 marks a repeated fixture (latest shown). Greyed cells are not played yet.');

  const page = h('div', { class: 'page', dataset: { title: 'Results grid' } },
    pageHead({ eyebrow: 'Results grid', title: 'Every fixture at a glance', sub: `${S.bounds.active ? 'Every fixture in the selected date range' : 'The whole season'} as a cross-table. Spot upsets, rout scorelines and unplayed fixtures instantly.` }),
    filters,
    h('section', { class: 'card' }, matrixHolder, h('div', { class: 'mx-legend-wrap' }, legendHolder), caption));
  draw();
  return page;
}
