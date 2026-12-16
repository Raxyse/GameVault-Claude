/**
 * Statistics for the dashboard, computed only from the Tracker records that are passed in.
 * Pure: no DOM, no storage, no clock. The catalog lookup (for genres) is passed in as a function.
 *
 * Nothing here is estimated or invented: every number is a count, sum or mean of stored values, and the
 * activity list only uses timestamps that are really saved on a record.
 */
import { STATUS_OPTIONS, summarize } from './tracker-format.js';

export const MOST_PLAYED_LIMIT = 5;
export const ACTIVITY_LIMIT = 10;
export const UNKNOWN_GENRE = 'Unknown';

/** Part / whole as a percentage; 0 when there is no whole. */
const share = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0);

const records = (list) => (Array.isArray(list) ? list.filter((record) => record && typeof record === 'object') : []);
const minutesOf = (record) => (Number.isFinite(record.playtimeMinutes) && record.playtimeMinutes > 0 ? record.playtimeMinutes : 0);
const timeOf = (iso) => {
  if (typeof iso !== 'string' || iso === '') return NaN;
  return new Date(iso).getTime();
};
const byTitle = (a, b) => a.title.localeCompare(b.title, 'en');

/** Tracked / Playing / Completed / Total playtime (reuses summarize()) plus the completion rate. */
export function overview(list) {
  const items = records(list);
  const base = summarize(items);
  return { ...base, completionRate: share(base.completed, base.tracked) };
}

/** One entry per Tracker status (always all five, in the Tracker's order) with count and share of tracked games. */
export function statusDistribution(list) {
  const items = records(list);
  return STATUS_OPTIONS.map(({ value, label }) => {
    const count = items.filter((record) => record.status === value).length;
    return { status: value, label, count, percent: share(count, items.length) };
  });
}

/**
 * Mean of the progress values that are set. A game without progress (null) is left out entirely, it is not a 0.
 * @returns {{ average: number | null, counted: number, total: number }}
 */
export function averageProgress(list) {
  const items = records(list);
  const values = items.map((record) => record.progress).filter((value) => typeof value === 'number' && Number.isFinite(value));
  const sum = values.reduce((total, value) => total + value, 0);
  return { average: values.length ? sum / values.length : null, counted: values.length, total: items.length };
}

/** Total playtime / ALL tracked games (not only the ones with playtime). */
export function averagePlaytime(list) {
  const items = records(list);
  const totalMinutes = items.reduce((sum, record) => sum + minutesOf(record), 0);
  return { averageMinutes: items.length ? totalMinutes / items.length : 0, totalMinutes, games: items.length };
}

/**
 * Tracked games grouped by catalog genre (case/space-insensitive grouping, first spelling kept).
 * A record whose game is not in the catalog counts under "Unknown" so the shares still add up.
 * @param {(id: string) => ({ genre?: string } | undefined)} lookup
 */
export function genreDistribution(list, lookup) {
  const items = records(list);
  const groups = new Map();
  for (const record of items) {
    const raw = String(lookup?.(record.gameId)?.genre ?? '').trim().replace(/\s+/g, ' ');
    const genre = raw || UNKNOWN_GENRE;
    const key = genre.toLowerCase();
    const group = groups.get(key) ?? { genre, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, percent: share(group.count, items.length) }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre, 'en'));
}

/**
 * Games with the most playtime, highest first (ties by title). Games with no playtime are not listed.
 * @param {(id: string) => ({ title?: string } | undefined)} lookup
 */
export function mostPlayed(list, lookup, limit = MOST_PLAYED_LIMIT) {
  return records(list)
    .map((record) => ({ gameId: record.gameId, title: lookup?.(record.gameId)?.title ?? record.gameId, minutes: minutesOf(record) }))
    .filter((entry) => entry.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes || byTitle(a, b))
    .slice(0, Math.max(0, limit));
}

/** Progress of each tracked game: set values first (highest first), then games without progress; ties by title. */
export function individualProgress(list, lookup) {
  return records(list)
    .map((record) => ({
      gameId: record.gameId,
      title: lookup?.(record.gameId)?.title ?? record.gameId,
      status: record.status,
      progress: typeof record.progress === 'number' && Number.isFinite(record.progress) ? record.progress : null,
    }))
    .sort((a, b) => (b.progress ?? -1) - (a.progress ?? -1) || byTitle(a, b));
}

/* ------------------------------------------------------------------------------------------ Activity */

/** Ranking when two events of one game have the same timestamp: later lifecycle step first. */
const KIND_ORDER = { completed: 0, 'last-played': 1, started: 2, added: 3 };

export const ACTIVITY_LABELS = Object.freeze({
  added: 'Added to Tracker',
  started: 'Started playing',
  completed: 'Completed',
  'last-played': 'Last played',
});

/**
 * Events that the saved timestamps can prove, newest first:
 *  - added        createdAt
 *  - started      startedAt
 *  - completed    completedAt, only while the status is still "completed" (the date is kept after leaving it)
 *  - last-played  lastPlayedAt
 * Missing or unparseable timestamps produce nothing. This is not a play-session history.
 * @returns {{ gameId: string, title: string, kind: keyof typeof ACTIVITY_LABELS, label: string, at: string, time: number }[]}
 */
export function activityTimeline(list, lookup, limit = Infinity) {
  const events = [];
  for (const record of records(list)) {
    const title = lookup?.(record.gameId)?.title ?? record.gameId;
    const add = (kind, at) => {
      const time = timeOf(at);
      if (Number.isFinite(time)) events.push({ gameId: record.gameId, title, kind, label: ACTIVITY_LABELS[kind], at, time });
    };
    add('added', record.createdAt);
    add('started', record.startedAt);
    if (record.status === 'completed') add('completed', record.completedAt);
    add('last-played', record.lastPlayedAt);
  }
  events.sort((a, b) => b.time - a.time || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || byTitle(a, b));
  return Number.isFinite(limit) ? events.slice(0, Math.max(0, limit)) : events;
}

/** Everything the dashboard shows, from one list of tracker records. */
export function computeStatistics(list, lookup) {
  return {
    overview: overview(list),
    status: statusDistribution(list),
    averageProgress: averageProgress(list),
    progress: individualProgress(list, lookup),
    mostPlayed: mostPlayed(list, lookup),
    genres: genreDistribution(list, lookup),
    averagePlaytime: averagePlaytime(list),
    activity: activityTimeline(list, lookup),
  };
}
