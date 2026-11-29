// Pinned teams for the multi-team charts (points race, position chart…).
// A pin keeps its colour slot until it is removed: colour follows the entity,
// so adding/removing other teams never repaints the survivors.

// Pins are kept per league (clubs differ), under "scoreline:pins:<league>". The Premier League's pins were
// stored before leagues existed under plain "scoreline:pins"; they are picked up from there.
const LEGACY_KEY = 'scoreline:pins';
const keyFor = (league) => `scoreline:pins:${league}`;
const MAX = 8;
let scope = 'eng.1';
let pins = [];
let initialised = false;
const subs = new Set();

function load(league) {
  try {
    let raw = localStorage.getItem(keyFor(league));
    if (raw == null && league === 'eng.1') raw = localStorage.getItem(LEGACY_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    pins = Array.isArray(parsed) ? parsed : [];
    initialised = Array.isArray(parsed);
  } catch { pins = []; initialised = false; }
}
load(scope);

/** Switch to another league's pins. */
export function usePinScope(league) {
  if (league === scope) return;
  scope = league;
  load(league);
  emit();
}

const save = () => { try { localStorage.setItem(keyFor(scope), JSON.stringify(pins)); } catch { /* ignore */ } };
const emit = () => subs.forEach((fn) => fn(getPins()));

export const MAX_PINS = MAX;
export const getPins = () => pins.slice();
export const isPinned = (id) => pins.some((p) => p.id === id);
export const slotOf = (id) => pins.find((p) => p.id === id)?.slot ?? null;

export function pin(id) {
  if (isPinned(id) || pins.length >= MAX) return false;
  const used = new Set(pins.map((p) => p.slot));
  let slot = 0;
  while (used.has(slot)) slot++;
  pins = [...pins, { id, slot }];
  initialised = true; save(); emit();
  return true;
}
export function unpin(id) { pins = pins.filter((p) => p.id !== id); initialised = true; save(); emit(); }
export function togglePin(id) { return isPinned(id) ? (unpin(id), false) : pin(id); }
export function clearPins() { pins = []; initialised = true; save(); emit(); }

/**
 * Pin a few teams (e.g. the current top 3) so charts aren't all grey.
 *  - first ever visit: seed and save
 *  - later visits: leave the user's pins alone, even if they cleared them all
 *  - a season where *none* of the pinned clubs exist: show the top teams instead, for this session only
 *    (not saved, so the user's own pins return when they switch back)
 */
export function seedPins(ids, n = 3) {
  if (!initialised) {
    pins = ids.slice(0, n).map((id, i) => ({ id, slot: i }));
    initialised = true; save();
  } else if (pins.length && !pins.some((p) => ids.includes(p.id))) {
    pins = ids.slice(0, n).map((id, i) => ({ id, slot: i }));
  }
}
export function onPins(fn) { subs.add(fn); return () => subs.delete(fn); }
