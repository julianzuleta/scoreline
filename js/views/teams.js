// Teams grid: one card per club, ordered by league position, with a points sparkline.
import { h, fmt, crest, formPills, pageHead, segmented, accent, ordinal } from '../ui.js';
import { S } from '../state.js';
import { href, setQuery } from '../router.js';
import { tokens } from '../charts.js';
import { cumulative } from '../stats.js';

function loadCss(name) {
  if (document.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

const SORTS = {
  rank: { label: 'Rank', cmp: (a, b) => a.rank - b.rank },
  name: { label: 'Name', cmp: (a, b) => a.tm.short.localeCompare(b.tm.short) }, // sort by the label shown on the card
  points: { label: 'Points', cmp: (a, b) => b.Pts - a.Pts || a.name.localeCompare(b.name) },
  gd: { label: 'Goal difference', cmp: (a, b) => b.GD - a.GD || b.Pts - a.Pts },
  goals: { label: 'Goals', cmp: (a, b) => b.GF - a.GF || b.Pts - a.Pts },
};

/** Inline-SVG sparkline of cumulative points: whole run in the de-emphasis ink, latest game in the accent. */
function spark(points, maxY, color, label) {
  if (points.length < 2) return h('div', { class: 'spark' });
  const W = 120, H = 34, pad = 3;
  const x = (i) => pad + (i / (points.length - 1)) * (W - 2 * pad);
  const y = (v) => H - pad - (v / (maxY || 1)) * (H - 2 * pad);
  const pt = (i) => `${x(i).toFixed(1)} ${y(points[i]).toFixed(1)}`;
  const d = points.map((_, i) => `${i ? 'L' : 'M'}${pt(i)}`).join(' ');
  const last = points.length - 1;
  const area = `${d} L${x(last).toFixed(1)} ${H - pad} L${x(0).toFixed(1)} ${H - pad} Z`;
  const stroke = 'fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"';
  const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${label}" focusable="false">`
    + `<path d="${area}" style="fill:${color};opacity:.1"/>`
    + `<path d="${d}" ${stroke} style="stroke:var(--text-3)"/>`
    + `<path d="M${pt(last - 1)} L${pt(last)}" ${stroke} style="stroke:${color}"/></svg>`;
  return h('div', { class: 'spark', title: label, html: svg });
}

export default async function render(ctx) {
  loadCss('team');
  const t = tokens();
  const rows = S.table;
  const maxPts = Math.max(1, ...rows.map((r) => r.Pts));
  const items = rows.map((r) => {
    const tm = S.teams.get(r.teamId);
    return { ...r, tm, cum: cumulative(S.games.get(r.teamId) ?? [], (g) => g.pts), color: accent(tm, t.surface) };
  });

  let sort = SORTS[ctx.query.sort] ? ctx.query.sort : 'rank';
  const grid = h('div', { class: 'grid' });

  const card = (r) => {
    const { tm } = r;
    const color = r.color ?? 'var(--s1)';
    return h('a', { class: 'card team-card col-3', href: href.team(r.teamId), style: r.color ? `--accent:${r.color}` : undefined, 'aria-label': `${tm.name}, ${ordinal(r.rank)}, ${r.Pts} points` },
      h('span', { class: 'rank' }, `#${r.rank}`),
      h('div', { class: 'top' }, crest(tm, 's48'),
        h('div', { class: 'name-row' }, h('h3', null, tm.short), h('div', { class: 'meta' }, `${r.W}W ${r.D}D ${r.L}L · ${r.P} played`))),
      h('div', { class: 'stats' },
        stat(r.Pts, 'Pts'), stat(fmt.signed(r.GD), 'GD'), stat(r.GF, 'GF'), stat(r.GA, 'GA')),
      formPills(r.form),
      spark(r.cum, maxPts, color, `Points after each game: ${r.cum.join(', ') || 'none yet'}`));
  };
  const stat = (v, l) => h('div', null, h('b', { class: 'num' }, v), h('small', null, l));

  const paint = () => grid.replaceChildren(...items.slice().sort(SORTS[sort].cmp).map(card));
  paint();

  const filters = h('div', { class: 'filters' },
    h('span', { class: 'muted', style: { fontSize: '12.5px', fontWeight: 500 } }, 'Sort by'),
    segmented(Object.entries(SORTS).map(([value, s]) => ({ value, label: s.label })), sort, (v) => { sort = v; setQuery({ sort: v === 'rank' ? null : v }); paint(); }, { label: 'Sort clubs' }),
    h('span', { class: 'spacer' }),
    h('a', { class: 'btn', href: href.compare() }, 'Compare two clubs →'));

  return h('div', { class: 'page', dataset: { title: 'Teams' } },
    pageHead({ eyebrow: 'Clubs', title: `All ${items.length} clubs`, sub: 'Every club’s season at a glance. Open one for its full game-by-game breakdown, splits, trends and squad.' }),
    filters, grid);
}
