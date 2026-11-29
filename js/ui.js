// Small DOM + formatting helpers shared by every view.
import { href } from './router.js';
import { t, locale, ordinal } from './i18n.js';

export { ordinal }; // 1st / 1.º — follows the language

/** Hyperscript. Props: class, style(str|obj), on*, dataset, aria-*, any attr. Children: Node|string|number|array|falsy. */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === false || c == null) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* ───────── formatting ───────── */
// Number and date formats follow the active language (Spanish uses a decimal comma, "28 nov", …). Formatters are cached per locale.
const nfCache = new Map();
const nf = (d, extra = {}) => {
  const k = `${locale()}|${d}|${JSON.stringify(extra)}`;
  if (!nfCache.has(k)) nfCache.set(k, new Intl.NumberFormat(locale(), { minimumFractionDigits: d, maximumFractionDigits: d, ...extra }));
  return nfCache.get(k);
};
const dash = '–';
const ok = (v) => v !== null && v !== undefined && Number.isFinite(v);
export const fmt = {
  int: (v) => (ok(v) ? nf(0).format(v) : dash),
  n1: (v) => (ok(v) ? nf(1).format(v) : dash),
  n2: (v) => (ok(v) ? nf(2).format(v) : dash),
  /** v with exactly d decimals, in the active language (use this instead of toFixed in anything the user reads). */
  num: (v, d = 1) => (ok(v) ? nf(d).format(v) : dash),
  pct: (v, d = 0) => (ok(v) ? `${nf(d).format(v * 100)}%` : dash),
  pctRaw: (v, d = 0) => (ok(v) ? `${nf(d).format(v)}%` : dash),
  signed: (v) => (ok(v) ? (v > 0 ? `+${nf(0).format(v)}` : v < 0 ? `−${nf(0).format(-v)}` : '0') : dash),
  compact: (v) => (ok(v) ? new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(v) : dash),
  date: (ts) => new Date(ts).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' }),
  dateLong: (ts) => new Date(ts).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  dateShort: (ts) => new Date(ts).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }),
  time: (ts) => new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }),
  ago: (ts) => {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 45) return t('just now');
    if (s < 3600) return t('{n} min ago', { n: Math.round(s / 60) });
    if (s < 86400) return t('{n} h ago', { n: Math.round(s / 3600) });
    return t('{n} d ago', { n: Math.round(s / 86400) });
  },
};

/* ───────── crest / team ───────── */
export function crest(team, size = '') {
  const cls = `crest ${size}`.trim();
  if (!team?.logo) return fallbackCrest(team, size);
  const img = h('img', { class: cls, src: team.logo, alt: '', width: 24, height: 24, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(fallbackCrest(team, size)), { once: true });
  return img;
}
function fallbackCrest(team, size) {
  const px = { s16: 16, s20: 20, s32: 32, s48: 48, s72: 72, s96: 96 }[size] ?? 24;
  return h('span', { class: 'crest-fallback', style: { width: `${px}px`, height: `${px}px`, fontSize: `${Math.max(8, px * 0.38)}px`, background: team?.color ?? '' } }, (team?.abbr ?? '?').slice(0, 3));
}

/** Linked team cell: crest + name. `name`: 'short' | 'full' | 'abbr'. */
export function teamLink(team, { size = '', name = 'short', right = false, link = true } = {}) {
  const label = name === 'full' ? team.name : name === 'abbr' ? team.abbr : team.short;
  const kids = [crest(team, size), h('span', { class: 'team-name' }, label)];
  return link
    ? h('a', { class: `team${right ? ' right' : ''}`, href: href.team(team.id), title: team.name }, kids)
    : h('span', { class: `team${right ? ' right' : ''}`, title: team.name }, kids);
}

export function formPills(results, { lg = false } = {}) {
  return h('span', { class: 'form', 'aria-label': t('Form: {results}', { results: results.map((r) => t(r)).join(' ') }) }, results.map((r) =>
    h('span', { class: `pill ${r}${lg ? ' lg' : ''}`, title: { W: t('Win'), D: t('Draw'), L: t('Loss') }[r] }, t(r))));
}

/* ───────── layout bits ───────── */
export function pageHead({ eyebrow, title, sub, right } = {}) {
  return h('div', { class: 'page-head' },
    h('div', null,
      eyebrow && h('div', { class: 'eyebrow' }, eyebrow),
      h('h1', null, title),
      sub && h('p', null, sub)),
    right && h('div', null, right));
}
export const sectionTitle = (title, sub) => h('div', { class: 'section-title' }, h('h2', null, title), sub && h('span', null, sub));

export function tile({ label, value, sub, span = 'col-3', title }) {
  return h('div', { class: `card tile ${span}`, title }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub != null && h('div', { class: 'sub' }, sub));
}

export function empty(msg = t('Nothing to show yet.')) { return h('div', { class: 'empty' }, msg); }

/** Segmented control: options [{value,label}] → .seg */
export function segmented(options, current, onChange, { sm = false, label } = {}) {
  const el = h('div', { class: `seg${sm ? ' sm' : ''}`, role: 'group', 'aria-label': label });
  const draw = (cur) => {
    el.replaceChildren(...options.map((o) => h('button', { type: 'button', 'aria-pressed': String(o.value === cur), onClick: () => { draw(o.value); onChange(o.value); } }, o.label)));
  };
  draw(current);
  return el;
}

export function select(options, value, onChange, { label } = {}) {
  const el = h('select', { class: 'select', 'aria-label': label, onChange: (e) => onChange(e.target.value) },
    options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  return el;
}

/** Part-to-whole bar. parts: [{label, value, color, text?}] */
export function segBar(parts, { thin = false } = {}) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const bar = h('div', { class: `segbar${thin ? ' thin' : ''}`, role: 'img', 'aria-label': parts.map((p) => `${p.label} ${fmt.int(p.value)}`).join(', ') },
    parts.filter((p) => p.value > 0).map((p) => {
      const w = (p.value / total) * 100;
      return h('i', { style: { width: `${w}%`, background: p.color, color: p.ink ?? '#fff' }, title: `${p.label}: ${fmt.int(p.value)} (${fmt.pct(p.value / total)})` },
        !thin && w > 12 ? p.text ?? fmt.pct(p.value / total) : '');
    }));
  const legend = h('div', { class: 'legend' }, parts.map((p) => h('span', null, h('i', { style: { background: p.color } }), `${p.label} · ${fmt.int(p.value)}`)));
  return h('div', null, bar, legend);
}

export function skeletonPage() {
  return h('div', { class: 'page' },
    h('div', { class: 'skeleton', style: { height: '44px', width: 'min(420px,70%)', marginBottom: '22px' } }),
    h('div', { class: 'grid' },
      [1, 2, 3, 4].map(() => h('div', { class: 'skeleton sk-row col-3' })),
      h('div', { class: 'skeleton sk-chart col-8' }), h('div', { class: 'skeleton sk-chart col-4' })));
}


/** Mirrored head-to-head stat bars. rows: [{name, a, b, fmt?, lowerIsBetter?}] */
export function statBars(rows, { colorA = 'var(--s1)', colorB = 'var(--s2)' } = {}) {
  return h('div', { class: 'statbars' }, rows.map((r) => {
    const f = r.fmt ?? fmt.n1;
    const total = (r.a ?? 0) + (r.b ?? 0) || 1;
    const pa = ((r.a ?? 0) / total) * 100, pb = ((r.b ?? 0) / total) * 100;
    return h('div', { class: 'statbar' },
      h('span', { class: 'v l' }, f(r.a)), h('span', { class: 'name' }, r.name), h('span', { class: 'v r' }, f(r.b)),
      h('div', { class: 'bars' },
        h('i', null, h('b', { style: { width: `${pa}%`, background: colorA } })),
        h('i', null, h('b', { style: { width: `${pb}%`, background: colorB } }))));
  }));
}

/** Perceptual helpers for using a club colour on the current surface. */
const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const rgb = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? ''); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Pick the club colour (or its alternate) that is readable (≥3:1) on the card surface; otherwise the default blue. */
export function accent(team, surfaceHex) {
  const surf = rgb(surfaceHex) ?? [26, 26, 25];
  for (const c of [team?.color, team?.altColor]) {
    const v = rgb(c);
    if (v && contrast(v, surf) >= 3) return c;
  }
  return null;
}
