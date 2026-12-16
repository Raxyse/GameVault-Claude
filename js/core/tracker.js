/**
 * Tracker data layer: which games the user tracks, their status, progress and playtime.
 * Foundation for the progress tracker, statistics and achievements (no UI yet).
 *
 * Storage: its own LocalStorage key (`gamevault:tracker:v1`). It never reads or writes the collections
 * (`gamevault:v1`) or the recently viewed (`gamevault:recent:v1`) data, and nothing here adds or removes
 * a game from those lists (or the other way round).
 *
 * Shape (versioned, so a future migration is possible):
 *   {
 *     version: 1,
 *     games: [ TrackerGame, ... ],                      // in the order they were added
 *     achievements: { gamevault: {}, games: {} },       // reserved, preserved untouched
 *     settings: {}                                      // reserved, preserved untouched
 *   }
 *
 *   TrackerGame = {
 *     gameId, status, progress, playtimeMinutes, startedAt, completedAt, lastPlayedAt, notes,
 *     sources: { status, progress, playtime },          // who supplied each value (see SOURCES)
 *     platforms: [],                                    // free-form labels, for per-platform tracking later
 *     createdAt, updatedAt                              // ISO 8601, UTC
 *   }
 *
 * Return convention (nothing here throws for bad input):
 *   reads     getTrackerGames() -> TrackerGame[] (copies), getTrackedGame(id) -> copy | null, isTracked(id) -> boolean
 *   mutations addToTracker / updateTrackerGame / removeFromTracker ->
 *               { ok: true,  changed: boolean, persisted: boolean, game: copy | null }
 *             | { ok: false, error: { code, message, field? } }
 *             `changed` is false when nothing needed changing (no write, no notification).
 *             `persisted` is false when the change could not be written to LocalStorage: the change still
 *             applies in memory so the app keeps working (same as the rest of GameVault), but it will be lost
 *             on reload, so callers must not present it as saved.
 *
 * Sources: every user edit is stored with source "manual". "steam" and "calculated" are reserved for future
 * synchronisation. A non-manual write may not overwrite a manual value unless the caller explicitly passes
 * `overwriteManual: true`, so a sync can never silently clobber what the user typed.
 */
import { getGame } from '../data/games.js';
import { loadState, saveState } from './storage.js';

export const TRACKER_KEY = 'gamevault:tracker:v1';
export const TRACKER_VERSION = 1;
export const MAX_NOTES_LENGTH = 5000;

export const TRACKER_STATUSES = Object.freeze(['plan-to-play', 'playing', 'on-hold', 'completed', 'dropped']);
export const TRACKER_SOURCES = Object.freeze(['manual', 'steam', 'calculated']);

const DEFAULT_STATUS = 'plan-to-play';
const SOURCE_KEYS = ['status', 'progress', 'playtime'];
/** Tracker field -> key in `sources` (fields without an entry have no source). */
const SOURCE_OF = { status: 'status', progress: 'progress', playtimeMinutes: 'playtime' };
const EDITABLE = ['status', 'progress', 'playtimeMinutes', 'startedAt', 'completedAt', 'lastPlayedAt', 'notes', 'platforms'];
const IMMUTABLE = ['gameId', 'createdAt', 'updatedAt', 'sources'];

const listeners = new Set();

// ---------------------------------------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------------------------------------

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = (value) => JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const ISO_RE =
  /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/;

/** Normalised UTC ISO string (`2026-03-01T00:00:00.000Z`) for a valid ISO 8601 date/datetime, else null. */
function normalizeIso(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const time = Date.parse(value);
  if (Number.isNaN(time)) return null;
  // Date.parse rolls impossible days over (Feb 31 -> Mar 3); reject those.
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return new Date(time).toISOString();
}

const normalizePlatforms = (value) => {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return null;
  return [...new Set(value.map((item) => item.trim()).filter(Boolean))];
};

/** Field validators return the normalised value, or `undefined` when the input is invalid. */
const VALIDATORS = {
  status: (v) => (TRACKER_STATUSES.includes(v) ? v : undefined),
  progress: (v) => (v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) ? v : undefined),
  playtimeMinutes: (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined),
  startedAt: (v) => (v === null ? null : normalizeIso(v) ?? undefined),
  completedAt: (v) => (v === null ? null : normalizeIso(v) ?? undefined),
  lastPlayedAt: (v) => (v === null ? null : normalizeIso(v) ?? undefined),
  notes: (v) => (typeof v === 'string' && v.length <= MAX_NOTES_LENGTH ? v : undefined),
  platforms: (v) => normalizePlatforms(v) ?? undefined,
};

const EXPECTED = {
  status: `one of: ${TRACKER_STATUSES.join(', ')}`,
  progress: 'a number from 0 to 100, or null',
  playtimeMinutes: 'a number that is 0 or more',
  startedAt: 'an ISO 8601 date/time string, or null',
  completedAt: 'an ISO 8601 date/time string, or null',
  lastPlayedAt: 'an ISO 8601 date/time string, or null',
  notes: `a string of at most ${MAX_NOTES_LENGTH} characters`,
  platforms: 'an array of strings',
};

const fail = (code, message, field) => ({ ok: false, error: field ? { code, message, field } : { code, message } });

// ---------------------------------------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------------------------------------

function newRecord(gameId, now) {
  return {
    gameId,
    status: DEFAULT_STATUS,
    progress: null,
    playtimeMinutes: 0,
    startedAt: null,
    completedAt: null,
    lastPlayedAt: null,
    notes: '',
    sources: { status: 'manual', progress: 'manual', playtime: 'manual' },
    platforms: [],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Repair a stored record field by field. Returns null only when the record is unusable (not an object or
 * unknown game id); a bad field falls back to its default instead of discarding the whole record.
 */
function normalizeRecord(raw) {
  if (!isPlainObject(raw) || typeof raw.gameId !== 'string' || !getGame(raw.gameId)) return null;

  let repaired = false;
  const pick = (field, fallback) => {
    if (!has(raw, field) || raw[field] === undefined) return fallback;
    const value = VALIDATORS[field](raw[field]);
    if (value === undefined) {
      repaired = true;
      return fallback;
    }
    return value;
  };

  const record = newRecord(raw.gameId, null);
  record.status = pick('status', DEFAULT_STATUS);
  record.progress = pick('progress', null);
  record.playtimeMinutes = pick('playtimeMinutes', 0);
  record.startedAt = pick('startedAt', null);
  record.completedAt = pick('completedAt', null);
  record.lastPlayedAt = pick('lastPlayedAt', null);
  if (typeof raw.notes === 'string') record.notes = raw.notes; // kept as stored, whatever its length
  else if (has(raw, 'notes') && raw.notes !== undefined) repaired = true;
  record.platforms = pick('platforms', []);

  const sources = isPlainObject(raw.sources) ? raw.sources : {};
  for (const key of SOURCE_KEYS) {
    if (TRACKER_SOURCES.includes(sources[key])) record.sources[key] = sources[key];
    else if (has(sources, key)) repaired = true;
  }

  record.createdAt = has(raw, 'createdAt') ? normalizeIso(raw.createdAt) : null;
  record.updatedAt = has(raw, 'updatedAt') ? normalizeIso(raw.updatedAt) : null;
  if (record.createdAt === null && has(raw, 'createdAt') && raw.createdAt !== null) repaired = true;
  if (record.updatedAt === null && has(raw, 'updatedAt') && raw.updatedAt !== null) repaired = true;

  // Invariant used by statistics: a completed game is at 100%.
  if (record.status === 'completed' && record.progress !== 100) {
    record.progress = 100;
    repaired = true;
  }

  return { record, repaired };
}

function emptyState() {
  return { version: TRACKER_VERSION, games: [], achievements: { gamevault: {}, games: {} }, settings: {} };
}

/** Validate whatever was stored. Never throws. */
function parseStored(saved) {
  const result = { state: emptyState(), readOnly: false, dropped: 0, repaired: 0 };
  if (!isPlainObject(saved)) return result;

  if (Number.isInteger(saved.version) && saved.version > TRACKER_VERSION) {
    // Written by a newer GameVault: don't interpret it and never overwrite it.
    result.readOnly = true;
    return result;
  }

  const seen = new Set();
  for (const raw of Array.isArray(saved.games) ? saved.games : []) {
    const parsed = normalizeRecord(raw);
    if (!parsed || seen.has(parsed.record.gameId)) {
      result.dropped += 1;
      continue;
    }
    seen.add(parsed.record.gameId);
    if (parsed.repaired) result.repaired += 1;
    result.state.games.push(parsed.record);
  }

  const { version, games, achievements, settings, ...extra } = saved; // keep unknown top-level data
  const ach = isPlainObject(achievements) ? achievements : {};
  result.state.achievements = {
    ...(isPlainObject(ach) ? ach : {}),
    gamevault: isPlainObject(ach.gamevault) ? ach.gamevault : {},
    games: isPlainObject(ach.games) ? ach.games : {},
  };
  result.state.settings = isPlainObject(settings) ? settings : {};
  Object.assign(result.state, clone(extra));
  return result;
}

// ---------------------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------------------

const serialize = (value) => JSON.stringify(value);

const initial = parseStored(loadState(TRACKER_KEY));
let state = initial.state;
let readOnly = initial.readOnly;
let dropped = initial.dropped;
let repairedCount = initial.repaired;
/** Serialised state we know LocalStorage holds (or held at load); lets us tell "someone else changed it". */
let persistedSnapshot = serialize(state);
let lastWriteSucceeded = null;

const emit = (change) =>
  listeners.forEach((listener) => {
    try {
      listener(change);
    } catch (error) {
      console.error('Tracker subscriber failed:', error);
    }
  });

function adopt(parsed) {
  state = parsed.state;
  readOnly = parsed.readOnly;
  dropped = parsed.dropped;
  repairedCount = parsed.repaired;
  persistedSnapshot = serialize(state);
}

/**
 * Before changing anything, pick up edits another tab saved that we have not been told about yet, so a
 * stale tab can't overwrite them. Unreadable/missing storage keeps what we have in memory.
 */
function refreshFromStorage() {
  const saved = loadState(TRACKER_KEY);
  if (!saved) return;
  const parsed = parseStored(saved);
  const snapshot = serialize(parsed.state);
  if (snapshot === persistedSnapshot && parsed.readOnly === readOnly) return;
  const changed = snapshot !== serialize(state);
  adopt(parsed);
  if (changed) emit({ type: 'sync', gameId: null });
}

function commit(next, change) {
  state = next;
  const persisted = saveState(state, TRACKER_KEY);
  lastWriteSucceeded = persisted;
  if (persisted) persistedSnapshot = serialize(state);
  emit(change);
  return persisted;
}

const findIndex = (gameId) => state.games.findIndex((record) => record.gameId === gameId);

// ---------------------------------------------------------------------------------------------------------
// Update engine (shared by add and update so both follow the same rules)
// ---------------------------------------------------------------------------------------------------------

/**
 * Validate `updates` and apply them to `record` with the status/date rules.
 * @returns {{ ok: true, next: object, changed: boolean } | { ok: false, error: object }}
 */
function applyUpdates(record, updates, { now, source, overwriteManual, isNew = false }) {
  if (!isPlainObject(updates)) return fail('invalid-input', 'Updates must be an object.');

  for (const key of Object.keys(updates)) {
    if (IMMUTABLE.includes(key)) return fail('immutable-field', `"${key}" cannot be changed.`, key);
    if (!EDITABLE.includes(key)) return fail('unknown-field', `"${key}" is not a tracker field.`, key);
  }

  const values = {};
  for (const key of Object.keys(updates)) {
    const value = VALIDATORS[key](updates[key]);
    if (value === undefined) return fail('invalid-field', `"${key}" must be ${EXPECTED[key]}.`, key);
    values[key] = value;
  }

  // A brand-new record has nothing manual to protect.
  if (source !== 'manual' && !overwriteManual && !isNew) {
    for (const key of Object.keys(values)) {
      const sourceKey = SOURCE_OF[key];
      if (sourceKey && !same(values[key], record[key]) && record.sources[sourceKey] === 'manual') {
        return fail('source-conflict', `"${key}" was set manually; a "${source}" update will not overwrite it.`, key);
      }
    }
  }

  const next = clone(record);
  Object.assign(next, values);
  const given = (key) => has(values, key);

  if (next.status !== record.status && next.status === 'playing' && next.startedAt === null && !given('startedAt')) {
    next.startedAt = now;
  }

  if (next.status === 'completed') {
    if (given('progress') && values.progress !== 100) {
      return fail('conflict', 'A completed game must have progress 100.', 'progress');
    }
    next.progress = 100;
    if (next.status !== record.status && next.completedAt === null && !given('completedAt')) next.completedAt = now;
  }

  // Meaningful activity = progress went up or playtime went up (corrections downwards don't count).
  const progressUp = next.progress !== null && next.progress > (record.progress ?? 0);
  const playtimeUp = next.playtimeMinutes > record.playtimeMinutes;
  if ((progressUp || playtimeUp) && !given('lastPlayedAt')) next.lastPlayedAt = now;

  const changed = !same(next, record);
  if (!changed) return { ok: true, next: record, changed: false };

  for (const [field, sourceKey] of Object.entries(SOURCE_OF)) {
    if (!same(next[field], record[field])) next.sources[sourceKey] = source;
  }
  next.updatedAt = now;
  return { ok: true, next, changed: true };
}

function readOptions(options) {
  const opts = isPlainObject(options) ? options : {};
  const source = opts.source ?? 'manual';
  if (!TRACKER_SOURCES.includes(source)) {
    return fail('invalid-source', `source must be one of: ${TRACKER_SOURCES.join(', ')}.`, 'source');
  }
  return { source, overwriteManual: opts.overwriteManual === true };
}

const unsupported = () =>
  fail('unsupported-version', 'Tracker data was saved by a newer version of GameVault and is read-only here.');

// ---------------------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------------------

/** All tracked games, in the order they were added. Returns copies; mutating them changes nothing. */
export const getTrackerGames = () => clone(state.games);

/** The tracker record for a game, or null. Returns a copy. */
export function getTrackedGame(gameId) {
  const index = findIndex(gameId);
  return index === -1 ? null : clone(state.games[index]);
}

export const isTracked = (gameId) => findIndex(gameId) !== -1;

/**
 * Start tracking a game (it is not added to the Library). Defaults: status "plan-to-play", progress null,
 * playtime 0. `initialData` may set any editable field and follows the same rules as updateTrackerGame.
 * Errors: invalid-game-id, already-tracked, plus the update errors.
 */
export function addToTracker(gameId, initialData = {}, options = {}) {
  if (typeof gameId !== 'string' || !getGame(gameId)) return fail('invalid-game-id', `Unknown game id: ${String(gameId)}.`, 'gameId');
  const opts = readOptions(options);
  if (opts.ok === false) return opts;

  refreshFromStorage();
  if (readOnly) return unsupported();
  if (isTracked(gameId)) return fail('already-tracked', `"${gameId}" is already in the tracker.`, 'gameId');

  const now = new Date().toISOString();
  const result = applyUpdates(newRecord(gameId, now), initialData, { now, ...opts, isNew: true });
  if (result.ok === false) return result;

  const record = { ...result.next, createdAt: now, updatedAt: now };
  const persisted = commit({ ...state, games: [...state.games, record] }, { type: 'add', gameId, game: clone(record) });
  return { ok: true, changed: true, persisted, game: clone(record) };
}

/**
 * Change fields of a tracked game. Only the editable fields may be passed (status, progress, playtimeMinutes,
 * startedAt, completedAt, lastPlayedAt, notes, platforms); gameId, createdAt, updatedAt and sources are fixed.
 * All-or-nothing: if any field is invalid nothing changes. Rules:
 *  - updatedAt moves only when something actually changed.
 *  - lastPlayedAt = now when progress or playtime goes up (unless lastPlayedAt is passed explicitly).
 *  - status -> "playing" sets startedAt if it is still empty; status -> "completed" sets progress 100 and sets
 *    completedAt if it is still empty. completedAt is kept when leaving "completed".
 *  - Reaching 100% never completes a game by itself; a completed game can't be given progress below 100.
 * Errors: invalid-game-id, not-tracked, invalid-field, unknown-field, immutable-field, conflict, source-conflict.
 */
export function updateTrackerGame(gameId, updates, options = {}) {
  if (typeof gameId !== 'string' || !getGame(gameId)) return fail('invalid-game-id', `Unknown game id: ${String(gameId)}.`, 'gameId');
  const opts = readOptions(options);
  if (opts.ok === false) return opts;

  refreshFromStorage();
  if (readOnly) return unsupported();
  const index = findIndex(gameId);
  if (index === -1) return fail('not-tracked', `"${gameId}" is not in the tracker.`, 'gameId');

  const now = new Date().toISOString();
  const result = applyUpdates(state.games[index], updates, { now, ...opts });
  if (result.ok === false) return result;
  if (!result.changed) return { ok: true, changed: false, persisted: lastWriteSucceeded !== false, game: clone(state.games[index]) };

  const games = state.games.map((record, i) => (i === index ? result.next : record));
  const persisted = commit({ ...state, games }, { type: 'update', gameId, game: clone(result.next) });
  return { ok: true, changed: true, persisted, game: clone(result.next) };
}

/**
 * Stop tracking a game. Library, Favorites, Wishlist and Recently Viewed are left alone.
 * Removing a game that isn't tracked succeeds with `changed: false`.
 */
export function removeFromTracker(gameId) {
  if (typeof gameId !== 'string' || !getGame(gameId)) return fail('invalid-game-id', `Unknown game id: ${String(gameId)}.`, 'gameId');

  refreshFromStorage();
  if (readOnly) return unsupported();
  const index = findIndex(gameId);
  if (index === -1) return { ok: true, changed: false, persisted: lastWriteSucceeded !== false, game: null };

  const removed = clone(state.games[index]);
  const persisted = commit(
    { ...state, games: state.games.filter((_, i) => i !== index) },
    { type: 'remove', gameId, game: removed },
  );
  return { ok: true, changed: true, persisted, game: removed };
}

/**
 * Be told after every successful change: callback({ type: 'add' | 'update' | 'remove' | 'sync', gameId, game }).
 * 'sync' (gameId null) means the data was replaced by another tab. Returns an unsubscribe function.
 */
export function subscribeTracker(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/** Health of the stored data, for debugging and a future "couldn't save" notice. */
export const getTrackerDiagnostics = () => ({
  version: TRACKER_VERSION,
  readOnly,
  lastWriteSucceeded, // null = nothing written yet in this page
  droppedRecords: dropped, // unusable records skipped when loading (unknown game id, duplicate, not an object)
  repairedRecords: repairedCount, // records that kept their game but had an invalid field reset
});

// Keep several open tabs in sync.
window.addEventListener('storage', (event) => {
  if (event.key !== TRACKER_KEY && event.key !== null) return; // null = storage was cleared
  const parsed = parseStored(loadState(TRACKER_KEY));
  const changed = serialize(parsed.state) !== serialize(state);
  adopt(parsed);
  if (changed) emit({ type: 'sync', gameId: null });
});
