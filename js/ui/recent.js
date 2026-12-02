import { qs } from '../core/dom.js';
import { getGame } from '../data/games.js';
import { recentIds, subscribe } from '../core/history.js';
import { createGameCard } from './card.js';

/**
 * "Recently Viewed" row on the Home page. Hidden while the history is empty.
 * Cards are the regular game cards, so clicking one opens its details through the
 * document-level [data-open-id] handler in modal.js.
 */
export function initRecent() {
  const section = qs('[data-recent]');
  const row = qs('[data-grid="recent"]', section);
  const counter = qs('[data-recent-count]', section);
  const dialog = qs('#game-modal');

  /** Game the user opened from this row; focus returns to its (re-created) card on close. */
  let restoreId = null;

  function render() {
    const items = recentIds().map(getGame).filter(Boolean);
    row.replaceChildren(...items.map((game, index) => createGameCard(game, index)));
    counter.textContent = items.length === 1 ? '1 game' : `${items.length} games`;
    section.hidden = items.length === 0;
    if (items.length) row.scrollTo({ left: 0 }); // newest game is always at the start
  }

  // Opening a game moves it to the front, which re-creates its card behind the open dialog.
  // The browser can't restore focus to a removed button, so we do it once the dialog closes.
  row.addEventListener('click', (event) => {
    restoreId = event.target.closest('[data-open-id]')?.dataset.openId ?? null;
  });

  dialog.addEventListener('close', () => {
    const id = restoreId;
    restoreId = null;
    if (!id) return;
    // At 'close' time focus may still be on a (now hidden) dialog control rather than <body>.
    const active = document.activeElement;
    const lost = !active || active === document.body || dialog.contains(active);
    if (lost) qs(`[data-open-id="${id}"]`, row)?.focus({ preventScroll: true });
  });

  subscribe(render);
  render();
}
