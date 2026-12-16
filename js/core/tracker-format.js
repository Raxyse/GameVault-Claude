/**
 * Pure helpers for the Tracker UI: labels, playtime and date conversion, and the summary numbers.
 * No DOM and no storage here, so every function can be tested on its own.
 *
 * What is *not* here on purpose: the Tracker rules (status/date behaviour, value ranges). Those live in
 * core/tracker.js and the UI always lets that module decide. These helpers only turn what a person typed
 * into the values the Tracker expects, and the stored values back into readable text.
 */

/** UI labels for the internal status values (same order as TRACKER_STATUSES). */
export const STATUS_OPTIONS = Object.freeze([
  { value: 'plan-to-play', label: 'Plan to Play' },
  { value: 'playing', label: 'Playing' },
  { value: 'on-hold', label: 'On Hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'dropped', label: 'Dropped' },
]);

export const statusLabel = (status) => STATUS_OPTIONS.find((option) => option.value === status)?.label ?? String(status);

/* ---------------------------------------------------------------------------------------------- Playtime */

export const MAX_PLAYTIME_HOURS = 99999;

/** Minutes -> { hours, minutes } (whole numbers; fractions are rounded to the nearest minute). */
export function splitPlaytime(totalMinutes) {
  const total = Math.max(0, Math.round(Number(totalMinutes) || 0));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** "0h", "45m", "2h 30m", "24h 15m". The stored unit stays minutes; this is display only. */
export function formatPlaytime(totalMinutes) {
  const { hours, minutes } = splitPlaytime(totalMinutes);
  const h = hours.toLocaleString('en-US');
  if (hours === 0 && minutes === 0) return '0h';
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${h}h`;
  return `${h}h ${minutes}m`;
}

/**
 * Hours + minutes text -> total minutes. Empty means 0. Both parts must be whole, non-negative numbers
 * and minutes must be 0–59.
 * @returns {{ ok: true, minutes: number } | { ok: false, errors: { hours?: string, minutes?: string } }}
 */
export function parsePlaytime(hoursText, minutesText) {
  const errors = {};
  const read = (text, label, limit, limitMessage) => {
    const value = String(text ?? '').trim();
    if (value === '') return 0;
    if (/^-/.test(value)) {
      errors[label] = `${label === 'hours' ? 'Hours' : 'Minutes'} can't be negative.`;
      return 0;
    }
    if (!/^\d+$/.test(value)) {
      errors[label] = `Enter a whole number of ${label}.`;
      return 0;
    }
    const number = Number(value);
    if (number > limit) errors[label] = limitMessage;
    return number;
  };

  const hours = read(hoursText, 'hours', MAX_PLAYTIME_HOURS, `Hours must be ${MAX_PLAYTIME_HOURS.toLocaleString('en-US')} or less.`);
  const minutes = read(minutesText, 'minutes', 59, 'Minutes must be between 0 and 59.');
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, minutes: hours * 60 + minutes };
}

/**
 * Progress text -> number | null. Empty means "not set". Only the *format* is checked here; whether the
 * number is inside 0–100 is the Tracker's decision.
 * @returns {{ ok: true, value: number | null } | { ok: false, error: string }}
 */
export function parseProgress(text) {
  const value = String(text ?? '').trim();
  if (value === '') return { ok: true, value: null };
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(value)) return { ok: false, error: 'Enter a number, or leave it empty.' };
  return { ok: true, value: Number(value) };
}

/* ---------------------------------------------------------------------------------------------- Dates */

const pad = (number) => String(number).padStart(2, '0');

/** ISO timestamp -> `YYYY-MM-DD` in the viewer's local time zone (the value of an <input type="date">), or ''. */
export function toDateInputValue(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * `YYYY-MM-DD` -> ISO timestamp of that day's local midnight (so it shows as the same day again when reopened,
 * in any time zone). '' -> null. Impossible dates and years before 1000 -> `undefined`.
 */
export function fromDateInputValue(value) {
  const text = String(value ?? '').trim();
  if (text === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return undefined;
  const [year, month, day] = match.slice(1).map(Number);
  if (year < 1000) return undefined;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  return date.toISOString();
}

const dayFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

/** "Dec 5, 2026" in the viewer's local time zone, or '' for a missing/invalid value. */
export function formatDay(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dayFormat.format(date);
}

/* ---------------------------------------------------------------------------------------------- Percent */

/** 53.1 -> "53.1%", 40 -> "40%", 16.666… -> "16.7%" (one decimal at most, no trailing zero). */
export const formatPercent = (value) => `${Number((Number(value) || 0).toFixed(1))}%`;

/* ---------------------------------------------------------------------------------------------- Summary */

/** The four summary numbers, computed only from the tracker records that are passed in. */
export function summarize(records) {
  const list = Array.isArray(records) ? records : [];
  return {
    tracked: list.length,
    playing: list.filter((record) => record.status === 'playing').length,
    completed: list.filter((record) => record.status === 'completed').length,
    totalMinutes: list.reduce((sum, record) => sum + (Number.isFinite(record.playtimeMinutes) ? record.playtimeMinutes : 0), 0),
  };
}
