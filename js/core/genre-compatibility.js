/**
 * Which primary genres may recommend each other.
 *
 * Genres are compared as whole labels (never as substrings or words), so "Action RPG" does not match
 * "RPG" and "Roguelike" does not match "Action RPG". The same genre is always compatible. Any other
 * pairing must be listed here, with a reason, and is symmetric.
 *
 * Keep this list short: add a rule only when the two genres genuinely play alike. A rule with
 * `requireSharedGameplay: true` only applies when the two games also share at least one `gameplay` tag.
 */
export const GENRE_COMPATIBILITY = Object.freeze([
  {
    genres: ['Action RPG', 'Action'],
    requireSharedGameplay: true,
    reason: 'Both centre on real-time combat; Action RPGs add character progression.',
  },
  {
    genres: ['Metroidvania', 'Platformer'],
    requireSharedGameplay: true,
    reason: 'Both are built on 2D platforming movement.',
  },
]);

/** Canonical form of a genre label: trimmed, single-spaced, case-insensitive. */
export const normalizeGenre = (genre) => String(genre ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const RULES = GENRE_COMPATIBILITY.map((rule) => ({
  pair: new Set(rule.genres.map(normalizeGenre)),
  requireSharedGameplay: Boolean(rule.requireSharedGameplay),
}));

/**
 * Relationship between two primary genres.
 * @returns {{kind:'same'|'compatible'|'none', requireSharedGameplay:boolean}}
 */
export function genreRelation(a, b) {
  const left = normalizeGenre(a);
  const right = normalizeGenre(b);
  if (!left || !right) return { kind: 'none', requireSharedGameplay: false };
  if (left === right) return { kind: 'same', requireSharedGameplay: false };

  const rule = RULES.find(({ pair }) => pair.has(left) && pair.has(right));
  return rule
    ? { kind: 'compatible', requireSharedGameplay: rule.requireSharedGameplay }
    : { kind: 'none', requireSharedGameplay: false };
}
