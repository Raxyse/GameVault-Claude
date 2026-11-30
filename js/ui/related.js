import { esc, qs } from '../core/dom.js';
import { recommend } from '../core/recommendations.js';
import { games } from '../data/games.js';
import { createArt } from './art.js';
import { icon } from './icons.js';

/** Compact recommendation card: cover, title, genre and rating. Clicking opens that game's details. */
function createRelatedCard({ game, reasons }) {
  const item = document.createElement('li');
  item.className = 'related-card';
  item.innerHTML = `
    <button class="related-card__open" type="button" data-open-id="${esc(game.id)}"
      aria-label="View details: ${esc(game.title)}, ${esc(game.genre)}, rated ${game.rating.toFixed(1)}">
      <span class="related-card__art" data-art></span>
      <span class="related-card__body">
        <span class="related-card__title">${esc(game.title)}</span>
        <span class="tag">${esc(game.genre)}</span>
      </span>
      <span class="game-card__rating related-card__rating">${icon('star', 12)}${game.rating.toFixed(1)}</span>
    </button>
  `;
  item.querySelector('[data-art]').append(createArt(game));
  if (reasons.length) item.querySelector('button').title = `Why: ${reasons.join(' · ')}`;
  return item;
}

/**
 * Fill the "You May Also Like" section for `game`; hide it when nothing relevant exists.
 * @param {HTMLElement} section
 * @param {object} game
 */
export function renderRelated(section, game) {
  const picks = recommend(game, games);
  qs('[data-modal-related-list]', section).replaceChildren(...picks.map(createRelatedCard));
  section.hidden = picks.length === 0;
  return picks;
}
