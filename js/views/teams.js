// Teams grid: one card per club, ordered by league position, with a points sparkline.
import { h, fmt, crest, formPills, pageHead, segmented, accent, ordinal } from '../ui.js';
import { t, groupLabel } from '../i18n.js';
import { S } from '../state.js';
import { href, setQuery } from '../router.js';
import { tokens } from '../charts.js';
import { cumulative } from '../stats.js';

function loadCss(name) {
  if (document.querySelector(`link[data-view="${name}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: `css/views/${name}.css`, 'data-view': name }));
}

// built per render so the labels follow the active language
const sorts = () => ({
  rank: { label: t('Rank'), cmp: (a, b) => a.rank - b.rank },
  name: { label: t('Name'), cmp: (a, b) => a.tm.short.localeCompare(b.tm.short) }, // sort by the label shown on the card
  points: { label: t('Points'), cmp: (a, b) => b.Pts - a.Pts || a.name.localeCompare(b.name) },
  gd: { label: t('Goal difference'), cmp: (a, b) => b.GD - a.GD || b.Pts - a.Pts },
  goals: { label: t('Goals'), cmp: (a, b) => b.GF - a.GF || b.Pts - a.Pts },
});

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
  const SORTS = sorts();
  const th = tokens();
  const rows = S.table;
  const maxPts = Math.max(1, ...rows.map((r) => r.Pts));
  const items = rows.map((r) => {
    const tm = S.teams.get(r.teamId);
    return { ...r, tm, cum: cumulative(S.games.get(r.teamId) ?? [], (g) => g.pts), color: accent(tm, th.surface) };
  });

  let sort = SORTS[ctx.query.sort] ? ctx.query.sort : 'rank';
  const grid = h('div', { class: 'grid' });

  const card = (r) => {
    const { tm } = r;
    const color = r.color ?? 'var(--s1)';
    return h('a', { class: 'card team-card col-3', href: href.team(r.teamId), style: r.color ? `--accent:${r.color}` : undefined, 'aria-label': t('{name}, {rank}, {pts} points', { name: tm.name, rank: ordinal(r.rank), pts: r.Pts }) },
      h('span', { class: 'rank' }, `#${r.rank}${r.group ? ` · ${groupLabel(r.group, S.league.slug)}` : ''}`),
      h('div', { class: 'top' }, crest(tm, 's48'),
        h('div', { class: 'name-row' }, h('h3', null, tm.short), h('div', { class: 'meta' }, t('{w}W {d}D {l}L · {p} played', { w: r.W, d: r.D, l: r.L, p: r.P })))),
      h('div', { class: 'stats' },
        stat(r.Pts, 'Pts'), stat(fmt.signed(r.GD), t('GD')), stat(r.GF, 'GF'), stat(r.GA, t('GA'))),
      formPills(r.form),
      spark(r.cum, maxPts, color, t('Points after each game: {list}', { list: r.cum.join(', ') || t('none yet') })));
  };
  const stat = (v, l) => h('div', null, h('b', { class: 'num' }, v), h('small', null, l));

  const paint = () => grid.replaceChildren(...items.slice().sort(SORTS[sort].cmp).map(card));
  paint();

  const filters = h('div', { class: 'filters' },
    h('span', { class: 'muted', style: { fontSize: '12.5px', fontWeight: 500 } }, t('Sort by')),
    segmented(Object.entries(SORTS).map(([value, s]) => ({ value, label: s.label })), sort, (v) => { sort = v; setQuery({ sort: v === 'rank' ? null : v }); paint(); }, { label: t('Sort clubs') }),
    h('span', { class: 'spacer' }),
    h('a', { class: 'btn', href: href.compare() }, t('Compare two clubs →')));

  return h('div', { class: 'page', dataset: { title: t('Teams') } },
    pageHead({ eyebrow: t('Clubs'), title: t('All {n} clubs', { n: items.length }), sub: t('Every club’s season at a glance. Open one for its full game-by-game breakdown, splits, trends and squad.') }),
    filters, grid);
}
