/**
 * Safe LocalStorage wrapper. Storage can be unavailable (private mode,
 * blocked cookies) or contain corrupt data, so every call is guarded and the
 * app keeps working in memory when persistence fails.
 *
 * Both helpers default to the collections key; other features pass their own key
 * (e.g. recently viewed uses 'gamevault:recent:v1') so their data never overwrites each other.
 */
export const STORAGE_KEY = 'gamevault:v1';

export function loadState(key = STORAGE_KEY) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveState(state, key = STORAGE_KEY) {
  try {
    localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
