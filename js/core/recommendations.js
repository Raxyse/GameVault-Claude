import { genreRelation } from './genre-compatibility.js';

/**
 * "You May Also Like": content-based recommendations computed from catalog data only.
 *
 * 1. Eligibility (mandatory): the primary genres must be compatible (see genre-compatibility.js):
 *    the identical genre label, or an explicitly listed pair. Genres are never matched by substring
 *    or by word, so "Action RPG" is not "RPG". Some cross-genre rules additionally need a shared
 *    gameplay tag. Gameplay, platform and rating can never make an ineligible game eligible.
 * 2. Ranking (eligible games only): weighted sum, each overlap a Jaccard value (shared / distinct, 0..1):
 *
 *   genre     45  — 1 for the same genre, CROSS_GENRE_FACTOR for an explicitly compatible one
 *   gameplay  30  — overlap of `gameplay` tags (e.g. "Melee Combat", "Exploration")
 *   platform  15  — overlap of platform lists, so multi-platform games are compared fairly
 *   rating    10  — quality bonus scaled from 5 to 10; it only orders eligible games
 *
 * Nothing is padded: fewer than four eligible games means fewer cards, none means the UI hides the section.
 */
export const WEIGHTS = Object.freeze({ genre: 45, gameplay: 30, platform: 15, rating: 10 });
export const MAX_RECOMMENDATIONS = 4;
/** Genre credit for an explicit cross-genre match (same genre = 1). */
export const CROSS_GENRE_FACTOR = 0.5;

const normalizeList = (list) => (Array.isArray(list) ? list.map((item) => String(item).trim().toLowerCase()).filter(Boolean) : []);

/** Jaccard similarity of two collections, ignoring duplicates. 0 when either is empty. */
export function jaccard(a, b) {
  const left = new Set(a);
  const right = new Set(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  left.forEach((item) => {
    if (right.has(item)) shared += 1;
  });
  return shared / (left.size + right.size - shared);
}

/** Rating bonus: 0 at 5.0 or below, 1 at 10, linear in between. */
const ratingBonus = (rating) => Math.min(Math.max((rating - 5) / 5, 0), 1);

/**
 * Score one candidate against the base game.
 * @returns {{score:number, similarity:number, relevant:boolean, parts:object, reasons:string[]}}
 */
export function scoreSimilarity(base, candidate) {
  const relation = genreRelation(base.genre, candidate.genre);
  const parts = {
    genre: relation.kind === 'same' ? 1 : relation.kind === 'compatible' ? CROSS_GENRE_FACTOR : 0,
    gameplay: jaccard(normalizeList(base.gameplay), normalizeList(candidate.gameplay)),
    platform: jaccard(normalizeList(base.platforms), normalizeList(candidate.platforms)),
    rating: ratingBonus(candidate.rating),
  };

  const similarity =
    parts.genre * WEIGHTS.genre + parts.gameplay * WEIGHTS.gameplay + parts.platform * WEIGHTS.platform;
  const score = similarity + parts.rating * WEIGHTS.rating;

  const reasons = [];
  if (relation.kind === 'same') reasons.push('Same genre');
  else if (relation.kind === 'compatible') reasons.push('Related genre');
  if (parts.gameplay > 0) reasons.push('Similar gameplay');
  if (parts.platform > 0) reasons.push('Shared platforms');

  const relevant = relation.kind !== 'none' && (!relation.requireSharedGameplay || parts.gameplay > 0);

  return { score, similarity, relevant, parts, reasons };
}

/**
 * Up to `limit` recommendations for `base`, best first.
 * Never includes the base game itself or the same game twice; returns fewer
 * (or none) when the catalog has fewer relevant matches.
 * @returns {Array<{game:object, score:number, similarity:number, relevant:boolean, parts:object, reasons:string[]}>}
 */
export function recommend(base, catalog, { limit = MAX_RECOMMENDATIONS } = {}) {
  const seen = new Set([base.id]);
  const ranked = [];

  for (const candidate of catalog) {
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);

    const result = scoreSimilarity(base, candidate);
    if (!result.relevant) continue;
    ranked.push({ game: candidate, ...result });
  }

  return ranked
    .sort(
      (a, b) =>
        b.score - a.score || b.game.rating - a.game.rating || a.game.title.localeCompare(b.game.title),
    )
    .slice(0, limit);
}
