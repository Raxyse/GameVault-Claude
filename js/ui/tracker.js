import { qs, qsa } from '../core/dom.js';
import { getTrackerDiagnostics, getTrackerGames, removeFromTracker, subscribeTracker } from '../core/tracker.js';
import { formatDay, formatPercent, formatPlaytime, statusLabel, summarize } from '../core/tracker-format.js';
import { getGame } from '../data/games.js';
import { createArt } from './art.js';
import { icon } from './icons.js';
import { initEditor } from './tracker-editor.js';
import { initPicker } from './tracker-picker.js';
import { announceSuccess, initTrackerButtons } from './tracker-actions.js';
import { showToast } from './toast.js';

/** Statistics page: summary cards and the Game Tracker list, plus Add Game / Edit / Remove. */
export function initTracker() {
  const section = qs('[data-tracker]');
  const list = qs('[data-tracker-list]', section);
  const empty = qs('[data-tracker-empty]', section);
  const countLabel = qs('[data-tracker-count]', section);
  const warning = qs('[data-tracker-warning]', section);
  const stat = (name) => qs(`[data-stat="${name}"]`, section);

  const editor = initEditor();
  const picker = initPicker();
  initTrackerButtons({ onEdit: (id) => editor.open(id) });

  /* ---------------------------------------------------------------- Entry (built once, updated in place) */

  function createItem(game) {
    const item = document.createElement('li');
    item.className = 'tracker-item';
    item.dataset.trackerId = game.id;
    item.innerHTML = `
      <button class="tracker-item__cover" type="button" data-open-id="${game.id}" tabindex="-1" aria-hidden="true">
        <span data-art></span>
      </button>
      <div class="tracker-item__main">
        <div class="tracker-item__head">
          <button class="tracker-item__title" type="button" data-open-id="${game.id}"></button>
          <span class="tag" data-item-genre></span>
          <span class="status-badge" data-item-status><span class="status-badge__dot" aria-hidden="true"></span><span data-item-status-text></span></span>
        </div>
        <dl class="tracker-item__stats">
          <div class="tracker-item__stat tracker-item__stat--progress">
            <dt>Progress</dt>
            <dd>
              <span class="progress" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" data-item-bar><span data-item-fill></span></span>
              <span data-item-progress></span>
            </dd>
          </div>
          <div class="tracker-item__stat"><dt>Playtime</dt><dd data-item-playtime></dd></div>
          <div class="tracker-item__stat" data-item-played-wrap><dt>Last played</dt><dd data-item-played></dd></div>
        </dl>
      </div>
      <div class="tracker-item__actions">
        <button class="btn btn--ghost btn--sm" type="button" data-tracker-edit="${game.id}" aria-label="Edit progress for ${game.title.replace(/"/g, '&quot;')}">${icon('edit', 16)}<span>Edit</span></button>
        <button class="btn btn--ghost btn--sm btn--danger" type="button" data-tracker-remove="${game.id}" aria-label="Remove ${game.title.replace(/"/g, '&quot;')} from Tracker">${icon('trash', 16)}<span>Remove</span></button>
      </div>
    `;
    qs('[data-art]', item).append(createArt(game));
    qs('.tracker-item__title', item).textContent = game.title;
    qs('[data-item-genre]', item).textContent = game.genre;
    return item;
  }

  function updateItem(item, record, game) {
    item.dataset.status = record.status;
    qs('[data-item-status-text]', item).textContent = statusLabel(record.status);

    const bar = qs('[data-item-bar]', item);
    const progress = qs('[data-item-progress]', item);
    if (record.progress === null) {
      bar.hidden = true;
      progress.textContent = 'Not set';
      progress.className = 'progress__none';
    } else {
      bar.hidden = false;
      bar.setAttribute('aria-valuenow', String(record.progress));
      bar.setAttribute('aria-label', `${game.title} progress`);
      qs('[data-item-fill]', item).style.width = `${record.progress}%`;
      progress.textContent = formatPercent(record.progress);
      progress.className = 'progress__value';
    }

    qs('[data-item-playtime]', item).textContent = formatPlaytime(record.playtimeMinutes);
    const played = formatDay(record.lastPlayedAt);
    qs('[data-item-played-wrap]', item).hidden = !played;
    qs('[data-item-played]', item).textContent = played;
  }

  /* ---------------------------------------------------------------- Render */

  function render() {
    const records = getTrackerGames();
    const summary = summarize(records);

    stat('tracked').textContent = summary.tracked.toLocaleString('en-US');
    stat('playing').textContent = summary.playing.toLocaleString('en-US');
    stat('completed').textContent = summary.completed.toLocaleString('en-US');
    stat('playtime').textContent = formatPlaytime(summary.totalMinutes);
    countLabel.textContent = records.length === 1 ? '1 game tracked' : `${records.length} games tracked`;
    warning.hidden = getTrackerDiagnostics().lastWriteSucceeded !== false;

    // Newest first. Existing rows are updated and only moved when out of place, so keyboard focus survives.
    const existing = new Map(qsa('.tracker-item', list).map((item) => [item.dataset.trackerId, item]));
    const wanted = [];
    for (const record of [...records].reverse()) {
      const game = getGame(record.gameId);
      if (!game) continue;
      const item = existing.get(record.gameId) ?? createItem(game);
      existing.delete(record.gameId);
      updateItem(item, record, game);
      wanted.push(item);
    }
    existing.forEach((item) => item.remove());

    let cursor = list.firstElementChild;
    for (const item of wanted) {
      if (item === cursor) cursor = cursor.nextElementSibling;
      else list.insertBefore(item, cursor);
    }

    list.hidden = wanted.length === 0;
    empty.hidden = wanted.length > 0;
  }

  /* ---------------------------------------------------------------- Removal (with confirmation) */

  const confirmDialog = qs('#tracker-confirm');
  const confirmText = qs('[data-confirm-text]', confirmDialog);
  let confirmed = false;

  function askToRemove(game) {
    confirmed = false;
    confirmText.textContent = `${game.title} will be removed from your Tracker, along with its status, progress, playtime and notes. It stays in your Library, Favorites and Wishlist.`;
    return new Promise((resolve) => {
      confirmDialog.addEventListener('close', () => resolve(confirmed), { once: true });
      if (typeof confirmDialog.showModal === 'function') confirmDialog.showModal();
      else confirmDialog.setAttribute('open', '');
      document.documentElement.classList.add('is-locked');
      qs('[data-confirm-cancel]', confirmDialog).focus(); // the safe choice has focus
    });
  }

  confirmDialog.addEventListener('close', () => {
    if (!document.querySelector('dialog[open]')) document.documentElement.classList.remove('is-locked');
  });
  confirmDialog.addEventListener('click', (event) => {
    if (event.target === confirmDialog) confirmDialog.close(); // backdrop = cancel
  });
  qs('[data-confirm-cancel]', confirmDialog).addEventListener('click', () => confirmDialog.close());
  qs('[data-confirm-ok]', confirmDialog).addEventListener('click', () => {
    confirmed = true;
    confirmDialog.close();
  });

  /** Where focus should go once a row has been removed: the next row, the previous one, or Add Game. */
  function focusAfterRemoval(item) {
    const neighbour = item.nextElementSibling ?? item.previousElementSibling;
    return () => {
      const target = neighbour && neighbour.isConnected ? qs('[data-tracker-remove]', neighbour) : qs('[data-tracker-add-open]', empty.hidden ? section : empty);
      target?.focus({ preventScroll: true });
    };
  }

  async function remove(gameId) {
    const game = getGame(gameId);
    const item = qs(`.tracker-item[data-tracker-id="${gameId}"]`, list);
    if (!game || !item) return;
    const restoreFocus = focusAfterRemoval(item);

    if (!(await askToRemove(game))) return;

    const result = removeFromTracker(gameId);
    if (!result.ok) showToast(result.error.message, { tone: 'warning' });
    else if (!result.changed) showToast(`${game.title} is already removed from the Tracker`, { tone: 'info' });
    else announceSuccess(result, `${game.title} removed from Tracker`);
    restoreFocus();
  }

  /* ---------------------------------------------------------------- Wiring (each listener registered once) */

  list.addEventListener('click', (event) => {
    const edit = event.target.closest('[data-tracker-edit]');
    if (edit) {
      editor.open(edit.dataset.trackerEdit);
      return;
    }
    const removeButton = event.target.closest('[data-tracker-remove]');
    if (removeButton) remove(removeButton.dataset.trackerRemove);
  });

  qsa('[data-tracker-add-open]', section).forEach((button) => button.addEventListener('click', () => picker.open()));

  subscribeTracker(render);
  render();
}
