// Hash router helpers. Routes look like  #/team/382?m=401879233
// `m` opens the match drawer on top of whatever view is active.

export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/home'; // no route at all = the landing page (choose a league)
  const [path, qs = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  return {
    path: '/' + parts.join('/'),
    name: parts[0] ?? 'overview',
    params: parts.slice(1),
    query: Object.fromEntries(new URLSearchParams(qs)),
  };
}

export const href = {
  team: (id) => `#/team/${id}`,
  compare: (a, b) => `#/compare/${a}${b ? `/${b}` : ''}`,
  matches: (query = {}) => {
    const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null));
    return `#/matches${q.toString() ? `?${q}` : ''}`;
  },
};

/** Current route, with the match drawer param set (or cleared when id is null). */
export function hrefWithMatch(id) {
  const r = parseHash();
  const q = new URLSearchParams(r.query);
  if (id) q.set('m', id); else q.delete('m');
  const s = q.toString();
  return `#${r.path}${s ? `?${s}` : ''}`;
}

export const openMatch = (id) => { location.hash = hrefWithMatch(id); };
export const closeMatch = () => { history.replaceState(null, '', hrefWithMatch(null)); window.dispatchEvent(new HashChangeEvent('hashchange')); };

/** Patch query params without leaving the current view (replaces history entry). */
export function setQuery(patch) {
  const r = parseHash();
  const q = new URLSearchParams(r.query);
  for (const [k, v] of Object.entries(patch)) {
    if (v === '' || v == null) q.delete(k); else q.set(k, v);
  }
  const s = q.toString();
  history.replaceState(null, '', `#${r.path}${s ? `?${s}` : ''}`);
}
