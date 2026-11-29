// Pinned-team chips + "add team" picker. Drives the multi-team charts.
import { h, crest } from '../ui.js';
import { getPins, pin, unpin, clearPins, onPins, MAX_PINS } from '../pins.js';
import { S, team, teamsSorted } from '../state.js';
import { t } from '../i18n.js';

export function pinBar({ label = t('Highlight teams'), hint = t('Pick up to 8 teams to compare against the field.') } = {}) {
  const root = h('div', { class: 'filters', style: { marginBottom: '14px' } });
  let wasConnected = false;
  let off = () => {};

  function render() {
    const pins = getPins().filter((p) => S.teams.has(p.id)); // clubs that aren't in the selected season are skipped
    const pinnedIds = new Set(pins.map((p) => p.id));
    const picker = h('select', {
      class: 'select', 'aria-label': t('Add a team to highlight'),
      onChange: (e) => { if (e.target.value) pin(e.target.value); },
      disabled: pins.length >= MAX_PINS ? true : undefined,
    },
    h('option', { value: '' }, pins.length >= MAX_PINS ? t('Max {n} teams', { n: MAX_PINS }) : t('＋ Add team')),
    teamsSorted().filter((tm) => !pinnedIds.has(tm.id)).map((tm) => h('option', { value: tm.id }, tm.name)));

    root.replaceChildren(
      h('span', { class: 'muted', title: hint, style: { fontSize: '12.5px', fontWeight: 500 } }, label),
      h('div', { class: 'chips' },
        pins.map((p) => {
          const tm = team(p.id);
          return h('span', { class: 'chip' },
            h('i', { class: 'sw', style: { background: `var(--s${p.slot + 1})` } }),
            crest(tm, 's16'), tm.short,
            h('button', { type: 'button', 'aria-label': t('Remove {name}', { name: tm.name }), onClick: () => unpin(p.id) }, '×'));
        }),
        picker),
      pins.length ? h('button', { class: 'btn ghost', type: 'button', style: { height: '30px' }, onClick: clearPins }, t('Clear')) : null);
  }

  render();
  off = onPins(() => {
    if (root.isConnected) wasConnected = true;
    if (wasConnected && !root.isConnected) { off(); return; }
    render();
  });
  return root;
}
