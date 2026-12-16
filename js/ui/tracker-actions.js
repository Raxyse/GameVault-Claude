/**
 * Shared Tracker UI actions: report results to the user, add a game, and the "Add to Tracker" button used
 * in Game Details. The data rules all live in core/tracker.js; this file only turns its results into feedback.
 */
import { addToTracker, isTracked, subscribeTracker } from '../core/tracker.js';
import { getGame } from '../data/games.js';
import { icon } from './icons.js';
import { showToast } from './toast.js';

export const UNSAVED_NOTE = "It isn't saved: your browser is blocking storage, so it will be lost when you reload.";

/**
 * Announce a successful mutation. Nothing is announced when nothing changed, and a change that could not
 * be written to storage is a warning, never a success.
 */
export function announceSuccess(result, message) {
  if (!result.changed) return;
  if (result.persisted === false) showToast(`${message}. ${UNSAVED_NOTE}`, { tone: 'warning' });
  else showToast(message);
}

/** Add a game to the Tracker (defaults only) and tell the user what happened. Never touches Library etc. */
export function trackGame(gameId) {
  const game = getGame(gameId);
  const result = addToTracker(gameId);
  if (result.ok) {
    announceSuccess(result, `${game.title} added to Tracker`);
  } else if (result.error.code === 'already-tracked') {
    showToast(`${game.title} is already in your Tracker`, { tone: 'info' });
  } else {
    showToast(result.error.message, { tone: 'warning' });
  }
  return result;
}

/* ------------------------------------------------------------------ "Add to Tracker" button (Game Details) */

/** Button for the details dialog: adds the game, or opens its progress editor once it is tracked. */
export function createTrackerButton(game) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'action-btn action-btn--labeled tracker-btn';
  button.dataset.trackerBtn = '';
  button.dataset.id = game.id;
  button.innerHTML = '<span data-tracker-icon></span><span data-tracker-label></span>';
  syncTrackerButton(button);
  return button;
}

function syncTrackerButton(button) {
  const game = getGame(button.dataset.id);
  const tracked = isTracked(button.dataset.id);
  button.classList.toggle('is-active', tracked);
  button.querySelector('[data-tracker-icon]').innerHTML = icon(tracked ? 'check' : 'chart', 18);
  button.querySelector('[data-tracker-label]').textContent = tracked ? 'Tracked · Edit progress' : 'Add to Tracker';
  button.setAttribute('aria-label', tracked ? `Tracked: ${game.title}. Edit progress` : `Add ${game.title} to Tracker`);
  button.title = tracked ? 'Open the progress editor' : 'Add to Tracker';
}

let started = false;

/**
 * Wire every `[data-tracker-btn]` once: one delegated click handler and one Tracker subscription, so buttons
 * created later (each time the details dialog opens) work and are kept in step with the Tracker.
 * @param {{ onEdit: (gameId: string) => void }} handlers
 */
export function initTrackerButtons({ onEdit }) {
  if (started) return;
  started = true;

  let lastAdded = { id: null, at: 0 };

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tracker-btn]');
    if (!button) return;
    const { id } = button.dataset;

    if (!isTracked(id)) {
      if (trackGame(id).ok) lastAdded = { id, at: Date.now() };
      return;
    }
    // A double-click on "Add to Tracker" should add once, not add and then pop the editor open.
    if (lastAdded.id === id && Date.now() - lastAdded.at < 500) return;
    onEdit(id);
  });

  subscribeTracker(() => document.querySelectorAll('[data-tracker-btn]').forEach(syncTrackerButton));
}
