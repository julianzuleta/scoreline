// Scope bar: the one row (under the header, on every page) that scopes everything below it —
// which season, and which window of dates within it.
import { h, fmt } from '../ui.js';
import { t, tn } from '../i18n.js';
import { S, scopeMatches, leaguePhaseMatches } from '../state.js';
import { leagueList, currentSeasonFor, seasonLabelFor } from '../leagues.js';
import { RANGE_PRESETS, COVERAGE, describeCoverage, monthsOf, resolveRange, customRange, monthRange, parseRange, dayKey } from '../scope.js';

const CAL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>';
const CARET = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const covDot = { full: 'var(--good)', partial: 'var(--warning)', scores: 'var(--text-3)', none: 'var(--text-3)' };

let discovering = false;
/** Tell the bar whether we're still looking for earlier seasons (shows a hint in the season menu). */
export function setDiscovering(on) { discovering = on; }

/**
 * @param {HTMLElement} root
 * @param {{onLeague:(slug:string)=>void, onSeason:(year:number)=>void, onTournament:(id:string)=>void, onRange:(range:object)=>void}} cb
 * @returns {{update:()=>void, close:()=>void}}
 */
export function mountScopebar(root, { onLeague, onSeason, onTournament = () => {}, onRange }) {
  let pop = null;
  let offDoc = null;
  let seasonsDirty = false; // a season turned up while the menu was open; apply it once the menu closes

  const close = () => {
    pop?.remove(); pop = null;
    offDoc?.(); offDoc = null;
    root.querySelector('.range-btn')?.setAttribute('aria-expanded', 'false');
  };

  function leagueField() {
    const sel = h('select', { class: 'select', id: 'league-select', 'aria-label': t('League'), onChange: (e) => { close(); onLeague(e.target.value); } },
      leagueList.map((l) => h('option', { value: l.slug, selected: l.slug === S.league.slug }, l.name)));
    return h('div', { class: 'scope-field' }, h('label', { class: 'scope-label', for: 'league-select' }, t('League')), sel);
  }

  /** Apertura / Clausura …: only for seasons made of several tournaments. */
  function tournamentField() {
    if (S.tournaments.length < 2) return null;
    const sel = h('select', { class: 'select', id: 'tournament-select', 'aria-label': t('Tournament'), onChange: (e) => { close(); onTournament(e.target.value); } },
      S.tournaments.map((tm) => h('option', { value: tm.id, selected: tm.id === S.tournament }, tm.name)));
    return h('div', { class: 'scope-field' }, h('label', { class: 'scope-label', for: 'tournament-select' }, t('Tournament')), sel);
  }

  function seasonField() {
    let list = S.seasons;
    if (S.season && !list.some((x) => x.year === S.season.year)) list = [...list, { year: S.season.year, label: S.season.label, coverage: S.season.coverage }].sort((a, b) => b.year - a.year);
    if (!list.length) { const y = currentSeasonFor(S.league); list = [{ year: y, label: seasonLabelFor(S.league, y) }]; } // first load failed: still show something sensible
    const sel = h('select', {
      class: 'select', id: 'season-select', 'aria-label': t('Season'),
      onChange: (e) => { close(); onSeason(Number(e.target.value)); },
      onBlur: () => { if (seasonsDirty) updateSeasons(); },
    },
      list.map((s) => h('option', { value: s.year, selected: s.year === S.season?.year }, `${s.label}${s.coverage && s.coverage !== 'full' && COVERAGE[s.coverage] ? ` · ${t(COVERAGE[s.coverage].label).toLowerCase()}` : ''}`)),
      discovering ? h('option', { value: '', disabled: true }, t('Searching earlier seasons…')) : null);
    const cov = S.season?.coverage;
    const why = cov && cov !== 'full' ? describeCoverage(S.season.detail) : null;
    return h('div', { class: 'scope-field' },
      h('label', { class: 'scope-label', for: 'season-select' }, t('Season')),
      sel,
      cov && COVERAGE[cov] ? h('span', { class: 'badge cov', tabindex: '0', title: `${t(COVERAGE[cov].hint)}${S.season.detail ? `\n${describeCoverage(S.season.detail)?.long ?? ''}` : ''}` },
        h('i', { class: 'covdot', style: { background: covDot[cov] } }), t(COVERAGE[cov].label), why?.short && cov === 'partial' ? h('span', { class: 'muted' }, ` · ${why.short}`) : null) : null);
  }

  function rangeField() {
    const btn = h('button', { class: 'btn range-btn', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': String(!!pop), onClick: (e) => { e.stopPropagation(); pop ? close() : open(); } },
      h('span', { html: CAL, style: { display: 'inline-grid' } }), h('span', null, S.bounds.label), h('span', { html: CARET, style: { display: 'inline-grid', opacity: '.6' } }));
    return h('div', { class: 'scope-field', style: { position: 'relative' } }, h('span', { class: 'scope-label' }, t('Dates')), btn);
  }

  function countText() {
    const all = leaguePhaseMatches().filter((m) => m.completed).length;
    const inScope = S.matches.filter((m) => m.completed);
    const span = inScope.length ? `${fmt.dateShort(Math.min(...inScope.map((m) => m.ts)))} – ${fmt.dateShort(Math.max(...inScope.map((m) => m.ts)))}` : '';
    const n = inScope.length;
    return h('span', { class: 'scope-count', role: 'status' },
      h('b', null, fmt.int(n)), S.bounds.active ? ` ${t('of {total}', { total: fmt.int(all) })}` : '', ` ${tn(n, 'match', 'matches')}`,
      S.playoffs.length ? h('span', { class: 'muted' }, ` + ${tn(S.playoffs.length, '{n} playoff match', '{n} playoff matches')}`) : null, span && h('span', { class: 'muted' }, ` · ${span}`));
  }

  function open() {
    const inScope = scopeMatches(); // the selected tournament (or the season): ranges are measured against this
    const finished = inScope.filter((m) => m.completed);
    const first = finished.length ? Math.min(...finished.map((m) => m.ts)) : null;
    const last = inScope.length ? Math.max(...inScope.map((m) => m.ts)) : null;
    const cur = S.range?.id ?? 'all';
    const choose = (range) => { close(); onRange(range); };
    const row = (label, span, checked, run) => h('button', { type: 'button', class: 'preset', role: 'menuitemradio', 'aria-checked': String(checked), onClick: run },
      h('span', { class: 'check', 'aria-hidden': 'true' }, checked ? '✓' : ''), h('span', { class: 'plabel' }, label), span && h('span', { class: 'pspan' }, span));

    const presets = RANGE_PRESETS.map((p) => {
      const b = resolveRange(p.id, inScope);
      const span = b.active ? `${fmt.dateShort(b.fromMs)} – ${fmt.dateShort(b.toMs)}` : first ? `${fmt.dateShort(first)} – ${fmt.dateShort(Math.max(...finished.map((m) => m.ts)))}` : '';
      return row(t(p.label), span, cur === p.id, () => choose(parseRange(p.id)));
    });

    const months = monthsOf(inScope);
    const monthGrid = months.length ? h('div', { class: 'pop-section' },
      h('div', { class: 'pop-title' }, t('By month')),
      h('div', { class: 'month-grid' }, months.map((m) => h('button', {
        type: 'button', class: 'month', 'aria-pressed': String(cur === `m:${m.id}`), title: tn(m.count, '{n} match', '{n} matches'),
        onClick: () => choose(monthRange(m.id)),
      }, h('b', null, m.label), h('small', null, String(m.year).slice(2)))))) : null;

    const parsed = parseRange(cur);
    const fromIn = h('input', { type: 'date', class: 'date-in', 'aria-label': t('From date'), value: parsed.from ?? '', min: first ? dayKey(first) : undefined, max: last ? dayKey(last) : undefined });
    const toIn = h('input', { type: 'date', class: 'date-in', 'aria-label': t('To date'), value: parsed.to ?? '', min: first ? dayKey(first) : undefined, max: last ? dayKey(last) : undefined });
    const hint = h('small', { class: 'muted', style: { display: 'block', minHeight: '16px' } }, t('Leave one end empty for an open range.'));
    const custom = h('form', {
      class: 'pop-foot',
      onSubmit: (e) => {
        e.preventDefault();
        const r = customRange(fromIn.value, toIn.value);
        if (r.id === 'all') { hint.textContent = t('Pick at least one date.'); return; }
        choose(r);
      },
    },
    h('div', { class: 'pop-title' }, t('Custom range')),
    h('div', { class: 'date-row' }, h('label', null, h('span', null, t('From')), fromIn), h('label', null, h('span', null, t('To')), toIn)),
    hint,
    h('button', { type: 'submit', class: 'btn primary', style: { height: '32px', justifySelf: 'start' } }, t('Apply')));

    pop = h('div', { class: 'popover', role: 'dialog', 'aria-label': t('Date range'), onClick: (e) => e.stopPropagation() },
      h('div', { class: 'preset-list', role: 'menu' }, presets), monthGrid, custom);
    root.querySelector('.range-btn').parentNode.append(pop);
    root.querySelector('.range-btn').setAttribute('aria-expanded', 'true');

    const onDoc = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !root.contains(e.target)) close(); };
    document.addEventListener('click', onDoc, true);
    document.addEventListener('keydown', onDoc, true);
    offDoc = () => { document.removeEventListener('click', onDoc, true); document.removeEventListener('keydown', onDoc, true); };
  }

  function update() {
    close();
    root.replaceChildren(h('div', { class: 'scopebar-in' },
      leagueField(), seasonField(), tournamentField(), rangeField(), countText(),
      S.bounds.active ? h('button', { class: 'btn ghost reset', type: 'button', onClick: () => onRange(parseRange('all')) }, t('Reset dates')) : null));
  }

  /** Refresh just the season field (used while earlier seasons are still being discovered). */
  function updateSeasons() {
    const field = root.querySelector('#season-select')?.parentNode; // (the league field has its own select)
    if (!field) return update();
    if (document.activeElement === field.querySelector('select')) { seasonsDirty = true; return; } // don't yank an open menu
    seasonsDirty = false;
    field.replaceWith(seasonField());
  }

  update();
  return { update, updateSeasons, close };
}
