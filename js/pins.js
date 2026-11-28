// Pinned teams for the multi-team charts (points race, position chart…).
// A pin keeps its colour slot until it is removed: colour follows the entity,
// so adding/removing other teams never repaints the survivors.

const KEY = 'scoreline:pins';
const MAX = 8;
let pins = [];
let initialised = false;
const subs = new Set();

try {
  const raw = localStorage.getItem(KEY);
  if (raw) { pins = JSON.parse(raw); initialised = true; }
} catch { /* ignore */ }

const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pins)); } catch { /* ignore */ } };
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

/** First visit only: pin a few teams (e.g. the current top 3) so charts aren't all grey. */
export function seedPins(ids, n = 3) {
  if (initialised) { pins = pins.filter((p) => ids.includes(p.id)); return; }
  pins = ids.slice(0, n).map((id, i) => ({ id, slot: i }));
  initialised = true; save();
}
export function onPins(fn) { subs.add(fn); return () => subs.delete(fn); }
