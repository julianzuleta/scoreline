// Results grid: N×N cross-table (home team down the side, away team across the top).
import { h, fmt, crest, pageHead, segmented, select } from '../ui.js';
import { S, memo, team } from '../state.js';
import { openMatch, setQuery, href } from '../router.js';
import { tally } from '../stats.js';
import { t } from '../i18n.js';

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
  const rec = (v) => { const tl = tally(games.filter((g) => g.venue === v)); return { text: `${tl.W}-${tl.D}-${tl.L}`, played: tl.P }; };
  return [id, { home: rec('H'), away: rec('A') }];
})));

const margin = (m) => m.home.score - m.away.score;
const resultClass = (m) => { const d = margin(m); return d === 0 ? 'mx-d' : d > 0 ? `mx-w${Math.min(d, 3)}` : `mx-l${Math.min(-d, 3)}`; };
const heatClass = (m) => `mx-g${Math.min(Math.max(m.home.score + m.away.score - 1, 0), 4)}`;

const legends = () => ({
  diverging: [
    ['mx-w3', t('Home win by 3+')], ['mx-w2', t('by 2')], ['mx-w1', t('by 1')], ['mx-d', t('Draw')],
    ['mx-l1', t('Away win by 1')], ['mx-l2', t('by 2')], ['mx-l3', t('by 3+')],
  ],
  heat: [['mx-g0', t('0–1 goals')], ['mx-g1', '2'], ['mx-g2', '3'], ['mx-g3', '4'], ['mx-g4', '5+']],
});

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
      return h('td', { class: `none${dim}`, title: next ? t('{home} v {away} · {date}', { home: home.name, away: away.name, date: fmt.date(next.ts) }) : t('{home} v {away} · not played yet', { home: home.name, away: away.name }) });
    }
    const m = fin[fin.length - 1];
    const hs = m.home.score, as = m.away.score;
    const text = st.view === 'gd' ? fmt.signed(hs - as) : st.view === 'goals' ? String(hs + as) : `${hs}–${as}`;
    const cls = st.view === 'goals' ? heatClass(m) : resultClass(m);
    const label = `${home.name} ${hs}–${as} ${away.name}${fin.length > 1 ? ` ${t('(latest of {n} meetings)', { n: fin.length })}` : ''}`;
    return h('td', {
      class: `cell ${cls}${dim}`, title: label, 'aria-label': label, role: 'button', tabindex: '0',
      onClick: () => openMatch(m.id),
      onKeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openMatch(m.id); } },
    }, text, fin.length > 1 ? h('sup', { class: 'mx-dup' }, `×${fin.length}`) : null);
  }

  function matrix() {
    const recs = records();
    const dimTeam = (tm) => (st.hl && tm.id !== st.hl ? ' mx-dim' : '');
    const head = h('thead', null, h('tr', null,
      h('th', { class: 'corner' }, h('span', { class: 'muted' }, t('Home ↓ · Away →'))),
      order.map((a) => h('th', { class: `col${dimTeam(a)}`, scope: 'col' }, h('a', { class: 'th-team', href: href.team(a.id), title: a.name }, crest(a, 's20'), a.abbr))),
      h('th', { class: 'sum-h', scope: 'col', title: t('Home record as W-D-L') }, t('Home')),
      h('th', { class: 'sum-h', scope: 'col', title: t('Away record as W-D-L') }, t('Away'))));
    const body = h('tbody', null, order.map((home) => {
      const r = recs.get(home.id);
      return h('tr', null,
        h('th', { scope: 'row', class: dimTeam(home).trim() }, h('a', { class: 'th-team', href: href.team(home.id), title: home.name }, crest(home, 's20'), home.short)),
        order.map((away) => cell(home, away)),
        h('td', { class: `sum${dimTeam(home)}`, title: t('{team} at home: wins-draws-losses', { team: home.name }) }, r?.home.played ? r.home.text : '–'),
        h('td', { class: `sum${dimTeam(home)}`, title: t('{team} away: wins-draws-losses', { team: home.name }) }, r?.away.played ? r.away.text : '–'));
    }));
    return h('table', { class: 'matrix', 'aria-label': t('Results grid: home teams down the side, away teams across the top') }, head, body);
  }

  function draw() {
    matrixHolder.replaceChildren(matrix());
    const items = st.view === 'goals' ? legends().heat : legends().diverging;
    legendHolder.replaceChildren(h('strong', { style: { color: 'var(--text-2)', fontWeight: 600 } }, st.view === 'goals' ? t('Total goals') : st.view === 'gd' ? t('Goal difference') : t('Result')),
      ...items.map(([cls, label]) => h('span', null, h('i', { class: `mx-sw ${cls}` }), label)));
    setQuery({ view: st.view === 'result' ? '' : st.view, hl: st.hl });
  }

  const filters = h('div', { class: 'filters' },
    segmented([{ value: 'result', label: t('Scoreline') }, { value: 'gd', label: t('Goal difference') }, { value: 'goals', label: t('Total goals') }], st.view, (v) => { st.view = v; draw(); }, { label: t('What each cell shows') }),
    select([{ value: '', label: t('Highlight a team…') }, ...order.map((tm) => ({ value: tm.id, label: tm.name }))], st.hl, (v) => { st.hl = v; draw(); }, { label: t('Highlight a team') }));

  const caption = h('div', { class: 'card-foot mx-caption' },
    t('How to read it: each row is a home team and each column an away team, ordered by league position. Read across a row for how a team has done at home, down a column for how visitors have fared there.'), ' ',
    t('Colour shows who won and by how much (blue = home win, red = away win, grey = draw) or, in total-goals mode, how many goals were scored.'), ' ',
    t('Click a cell for the match; ×2 marks a repeated fixture (latest shown). Greyed cells are not played yet.'));

  const page = h('div', { class: 'page', dataset: { title: t('Results grid') } },
    pageHead({ eyebrow: t('Results grid'), title: t('Every fixture at a glance'), sub: S.bounds.active ? t('Every fixture in the selected date range as a cross-table. Spot upsets, rout scorelines and unplayed fixtures instantly.') : t('The whole season as a cross-table. Spot upsets, rout scorelines and unplayed fixtures instantly.') }),
    filters,
    h('section', { class: 'card' }, matrixHolder, h('div', { class: 'mx-legend-wrap' }, legendHolder), caption));
  draw();
  return page;
}
