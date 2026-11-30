// Landing page: every league as a big logo card. Choosing one loads it and opens its overview, so there is no league dropdown anywhere.
// Logos are ESPN's own league images, loaded from their CDN (nothing is hosted here); a monogram stands in if one doesn't load.
import { h } from '../ui.js';
import { t, tn } from '../i18n.js';
import { DEFAULT_LEAGUE, leagueList, leagueLogo, currentSeasonFor, seasonLabelFor } from '../leagues.js';

/** A link to a league's overview that also works opened in a new tab: ?league=… for any league but the default; language and dev flags are kept. */
function leagueHref(slug) {
  const q = new URLSearchParams(location.search);
  for (const k of ['league', 'season', 'range', 'tournament']) q.delete(k);
  if (slug !== DEFAULT_LEAGUE) q.set('league', slug);
  const s = q.toString();
  return `${location.pathname}${s ? `?${s}` : ''}#/overview`;
}

function logo(l) {
  const mono = () => h('span', { class: 'league-mono', 'aria-hidden': 'true' }, l.short);
  const src = leagueLogo(l);
  if (!src) return h('span', { class: 'league-logo' }, mono()); // no ESPN logo id known for this league
  const img = h('img', { class: 'league-img', src, alt: '', width: 84, height: 84, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(mono()), { once: true });
  return h('span', { class: 'league-logo' }, img);
}

/**
 * @param {{ current?: string|null, pickLeague: (slug:string)=>Promise<void>|void }} ctx
 *   current: the league that is loaded right now (marked on its card); pickLeague: loads a league and opens its overview.
 */
export default function home({ current = null, pickLeague } = {}) {
  const grid = h('nav', { class: 'league-grid', 'aria-label': t('Leagues') });
  const card = (l) => {
    const a = h('a', {
      class: 'league-card', href: leagueHref(l.slug), 'data-league': l.slug, 'aria-current': current === l.slug ? 'true' : undefined,
      onClick: async (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return; // let the browser open it in a new tab/window
        e.preventDefault();
        if (grid.classList.contains('busy')) return;
        grid.classList.add('busy'); a.classList.add('loading'); a.setAttribute('aria-busy', 'true');
        try { await pickLeague?.(l.slug); } finally { grid.classList.remove('busy'); a.classList.remove('loading'); a.removeAttribute('aria-busy'); }
      },
    },
    logo(l),
    h('span', { class: 'league-name' }, l.name),
    h('span', { class: 'league-meta' }, `${t(l.country)} · ${tn(l.clubs, '{n} club', '{n} clubs')}`),
    h('span', { class: 'league-meta season' }, t('{label} season', { label: seasonLabelFor(l, currentSeasonFor(l)) })),
    current === l.slug ? h('span', { class: 'badge' }, t('Current')) : null);
    return a;
  };
  grid.append(...leagueList.map(card));

  return h('div', { class: 'page home', dataset: { title: t('Leagues') } },
    h('header', { class: 'home-hero' },
      h('div', { class: 'eyebrow' }, t('Football dashboard')),
      h('h1', null, t('Choose a league')),
      h('p', null, t('Every match and team stat, season by season. Pick a competition to dive in.'))),
    grid);
}
