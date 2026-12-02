/**
 * Recently viewed games: the ids of the last games whose details were opened, newest first.
 * Persisted under its own LocalStorage key so it can never overwrite favorites/library/wishlist.
 * Components subscribe to changes instead of reading storage directly (same pattern as store.js).
 */
import { games } from '../data/games.js';
import { loadState, saveState } from './storage.js';

export const RECENT_KEY = 'gamevault:recent:v1';
export const MAX_RECENT = 10;

const validIds = new Set(games.map((game) => game.id));
const listeners = new Set();

/** Keep only known ids, drop duplicates (first occurrence wins) and cap the length. */
function clean(list) {
  const seen = new Set();
  const result = [];
  for (const id of Array.isArray(list) ? list : []) {
    if (typeof id !== 'string' || !validIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result.slice(0, MAX_RECENT);
}

let state = clean(loadState(RECENT_KEY));

const emit = (change) => listeners.forEach((listener) => listener(change));

/** Ids, most recently viewed first. */
export const recentIds = () => [...state];

/**
 * Record that a game was viewed: it moves to the front without duplicates.
 * Returns false (and changes nothing) for unknown ids or when it is already first.
 */
export function recordView(id) {
  if (!validIds.has(id) || state[0] === id) return false;
  state = clean([id, ...state.filter((item) => item !== id)]);
  saveState(state, RECENT_KEY); // if storage fails, the in-memory history still works
  emit({ id });
  return true;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Keep several open tabs in sync.
window.addEventListener('storage', (event) => {
  if (event.key !== RECENT_KEY && event.key !== null) return; // null = storage was cleared
  state = clean(loadState(RECENT_KEY));
  emit({ id: null });
});
