import { esc, qs } from '../core/dom.js';
import { ALL_GENRES, applyFilters } from '../core/filters.js';
import { ids as libraryIds, subscribe as subscribeLibrary } from '../core/store.js';
import { isTracked, subscribeTracker } from '../core/tracker.js';
import { getGame } from '../data/games.js';
import { createArt } from './art.js';
import { icon } from './icons.js';
import { trackGame } from './tracker-actions.js';

/**
 * "Add Game" dialog: lists the games in the user's Library (never the Wishlist), lets them search by title,
 * shows which are already tracked, and adds the one the user picks.
 */
export function initPicker() {
  const dialog = qs('#tracker-picker');
  const search = qs('[data-picker-search]', dialog);
  const list = qs('[data-picker-list]', dialog);
  const count = qs('[data-picker-count]', dialog);
  const empty = qs('[data-picker-empty]', dialog);
  const emptyTitle = qs('[data-picker-empty-title]', dialog);
  const emptyText = qs('[data-picker-empty-text]', dialog);
  const browse = qs('[data-picker-browse]', dialog);

  const libraryGames = () => libraryIds('library').map(getGame).filter(Boolean);

  function syncItem(item) {
    const { id } = item.dataset;
    const game = getGame(id);
    const button = qs('[data-picker-add]', item);
    const tracked = isTracked(id);
    item.classList.toggle('is-tracked', tracked);
    button.classList.toggle('is-tracked', tracked);
    button.setAttribute('aria-disabled', String(tracked));
    button.setAttribute('aria-label', tracked ? `${game.title} is already in your Tracker` : `Add ${game.title} to Tracker`);
    button.innerHTML = tracked ? `${icon('check', 16)}<span>In Tracker</span>` : `${icon('plus', 16)}<span>Add</span>`;
  }

  function createItem(game) {
    const item = document.createElement('li');
    item.className = 'picker-item';
    item.dataset.id = game.id;
    item.innerHTML = `
      <span class="picker-item__art" data-art></span>
      <span class="picker-item__body">
        <span class="picker-item__title">${esc(game.title)}</span>
        <span class="tag">${esc(game.genre)}</span>
      </span>
      <button class="btn btn--sm btn--ghost picker-item__btn" type="button" data-picker-add></button>
    `;
    qs('[data-art]', item).append(createArt(game));
    syncItem(item);
    return item;
  }

  function render() {
    const all = libraryGames();
    const query = search.value;
    const shown = applyFilters(all, { query, genre: ALL_GENRES, sort: 'trending' });

    list.replaceChildren(...shown.map(createItem));
    list.hidden = shown.length === 0;
    empty.hidden = shown.length > 0;

    if (all.length === 0) {
      emptyTitle.textContent = 'Your Library is empty';
      emptyText.textContent =
        'Add games to your Library from Discover, then pick them here. You can also add any game to the Tracker from its Game Details.';
      browse.hidden = false;
      count.textContent = '';
    } else if (shown.length === 0) {
      emptyTitle.textContent = 'No matching games';
      emptyText.textContent = `None of the games in your Library match “${query.trim()}”.`;
      browse.hidden = true;
      count.textContent = '0 games found';
    } else {
      const noun = (n) => `${n} ${n === 1 ? 'game' : 'games'}`;
      count.textContent = query.trim() ? `${noun(shown.length)} found in your Library` : `${noun(all.length)} in your Library`;
    }
  }

  function open() {
    if (dialog.open) return;
    search.value = '';
    render();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    document.documentElement.classList.add('is-locked');
    (libraryGames().length ? search : qs('[data-picker-done]', dialog)).focus();
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  dialog.addEventListener('close', () => {
    if (!document.querySelector('dialog[open]')) document.documentElement.classList.remove('is-locked');
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  qs('[data-picker-close]', dialog).addEventListener('click', close);
  qs('[data-picker-done]', dialog).addEventListener('click', close);
  browse.addEventListener('click', close); // the link then scrolls to Discover

  search.addEventListener('input', render);

  // One handler for every row. A tracked row is aria-disabled (still focusable) and ignored here, so a game
  // can never be added twice from this dialog.
  list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-picker-add]');
    if (!button) return;
    const item = button.closest('.picker-item');
    if (isTracked(item.dataset.id)) return;
    trackGame(item.dataset.id);
  });

  // Keep the rows in step in place (no rebuild, so keyboard focus stays where it is)...
  subscribeTracker(() => {
    if (dialog.open) list.querySelectorAll('.picker-item').forEach(syncItem);
  });
  // ...and rebuild only if the Library itself changed (e.g. in another tab).
  subscribeLibrary(() => {
    if (dialog.open) render();
  });

  return { open, close };
}
