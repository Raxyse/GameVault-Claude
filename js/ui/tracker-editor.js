import { esc, qs, qsa } from '../core/dom.js';
import { MAX_NOTES_LENGTH, getTrackedGame, isTracked, subscribeTracker, updateTrackerGame } from '../core/tracker.js';
import {
  STATUS_OPTIONS,
  fromDateInputValue,
  parsePlaytime,
  parseProgress,
  splitPlaytime,
  toDateInputValue,
} from '../core/tracker-format.js';
import { getGame } from '../data/games.js';
import { announceSuccess } from './tracker-actions.js';
import { showToast } from './toast.js';

const STATUS_HINTS = {
  playing: 'The start date is filled in the first time a game is set to Playing.',
  completed: 'Completed also sets progress to 100% and records a completion date if there is none yet.',
};

/** Which form control an error for a Tracker field belongs to. */
const FIELD_TARGET = {
  status: 'status',
  progress: 'progress',
  playtimeMinutes: 'playtime',
  startedAt: 'startedAt',
  completedAt: 'completedAt',
  notes: 'notes',
};

/**
 * "Edit progress" dialog. It shows the stored values, sends only what the user changed to
 * updateTrackerGame(), and lets core/tracker.js decide what is valid and which side effects apply.
 * The dialog closes only after a successful save; on a failure everything typed is kept.
 */
export function initEditor() {
  const dialog = qs('#tracker-editor');
  const form = qs('#tracker-editor-form');
  const statusRow = qs('[data-editor-statuses]', dialog);
  const statusHint = qs('[data-editor-status-hint]', dialog);
  const formError = qs('[data-editor-error]', dialog);
  const notesCount = qs('[data-editor-notes-count]', dialog);
  const eyebrow = qs('[data-editor-game]', dialog);
  const field = (name) => form.elements[name];
  const fieldError = (name) => qs(`[data-editor-field-error="${name}"]`, dialog);

  statusRow.innerHTML = STATUS_OPTIONS.map(
    ({ value, label }) => `
      <label class="choice">
        <input type="radio" name="status" value="${esc(value)}">
        <span class="chip">${esc(label)}</span>
      </label>`,
  ).join('');
  field('notes').maxLength = MAX_NOTES_LENGTH;
  formError.tabIndex = -1; // lets a save error that has no matching field take focus

  /** What the form showed when it was opened: both the baseline for "what changed" and the game being edited. */
  let session = null;

  const selectedStatus = () => form.querySelector('input[name="status"]:checked')?.value;

  function updateStatusHint() {
    statusHint.textContent = STATUS_HINTS[selectedStatus()] ?? '';
  }

  function updateNotesCount() {
    notesCount.textContent = `${field('notes').value.length.toLocaleString('en-US')} / ${MAX_NOTES_LENGTH.toLocaleString('en-US')} characters`;
  }

  function clearErrors() {
    formError.hidden = true;
    formError.textContent = '';
    qsa('[data-editor-field-error]', dialog).forEach((el) => {
      el.hidden = true;
      el.textContent = '';
    });
    qsa('input, textarea', form).forEach((input) => input.removeAttribute('aria-invalid'));
  }

  /** Show an error under a field group and mark its inputs; returns the first input to focus. */
  function showFieldError(target, message) {
    const el = fieldError(target);
    el.textContent = message;
    el.hidden = false;
    const inputs = { playtime: ['hours', 'minutes'], status: [] }[target] ?? [target];
    inputs.forEach((name) => field(name)?.setAttribute('aria-invalid', 'true'));
    return field(inputs[0]) ?? form.querySelector('input[name="status"]:checked');
  }

  function showFormError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }

  function fill(record, game) {
    clearErrors();
    eyebrow.textContent = game.title;
    form.querySelectorAll('input[name="status"]').forEach((radio) => {
      radio.checked = radio.value === record.status;
    });
    const { hours, minutes } = splitPlaytime(record.playtimeMinutes);
    field('progress').value = record.progress === null ? '' : String(record.progress);
    field('hours').value = String(hours);
    field('minutes').value = String(minutes);
    field('startedAt').value = toDateInputValue(record.startedAt);
    field('completedAt').value = toDateInputValue(record.completedAt);
    field('notes').value = record.notes;
    updateStatusHint();
    updateNotesCount();
    // The baseline is what the inputs now hold, so an untouched field is never sent back.
    session = {
      gameId: record.gameId,
      title: game.title,
      baseline: {
        status: record.status,
        progress: field('progress').value,
        hours: field('hours').value,
        minutes: field('minutes').value,
        startedAt: field('startedAt').value,
        completedAt: field('completedAt').value,
        notes: record.notes,
      },
    };
  }

  /**
   * Read the form. Only the *format* of what was typed is checked here (numbers, whole hours, real dates);
   * the Tracker validates the values themselves.
   * @returns {{ updates: object, errors: Array<[string, string]> }}
   */
  function collect() {
    const { baseline } = session;
    const updates = {};
    const errors = [];

    const status = selectedStatus();
    if (status !== baseline.status) updates.status = status;

    const progressInput = field('progress');
    if (progressInput.value !== baseline.progress || progressInput.validity.badInput) {
      const parsed = progressInput.validity.badInput ? { ok: false, error: 'Enter a number, or leave it empty.' } : parseProgress(progressInput.value);
      if (parsed.ok) updates.progress = parsed.value;
      else errors.push(['progress', parsed.error]);
    }

    const hoursInput = field('hours');
    const minutesInput = field('minutes');
    if (hoursInput.value !== baseline.hours || minutesInput.value !== baseline.minutes || hoursInput.validity.badInput || minutesInput.validity.badInput) {
      const bad = hoursInput.validity.badInput ? 'hours' : minutesInput.validity.badInput ? 'minutes' : null;
      const parsed = bad ? { ok: false, errors: { [bad]: `Enter a whole number of ${bad}.` } } : parsePlaytime(hoursInput.value, minutesInput.value);
      if (parsed.ok) updates.playtimeMinutes = parsed.minutes;
      else errors.push(['playtime', Object.values(parsed.errors)[0]]);
    }

    for (const name of ['startedAt', 'completedAt']) {
      const input = field(name);
      if (input.value === baseline[name] && !input.validity.badInput) continue;
      const iso = input.validity.badInput ? undefined : fromDateInputValue(input.value);
      if (iso === undefined) errors.push([name, 'Enter a valid date.']);
      else updates[name] = iso;
    }

    // A completion date before the start date is almost certainly a typo.
    if (!errors.some(([name]) => name === 'startedAt' || name === 'completedAt')) {
      const started = field('startedAt').value;
      const completed = field('completedAt').value;
      if (started && completed && completed < started) errors.push(['completedAt', "The completed date can't be before the start date."]);
    }

    if (field('notes').value !== baseline.notes) updates.notes = field('notes').value;
    return { updates, errors };
  }

  function showErrors(errors) {
    let first = null;
    for (const [target, message] of errors) first ??= showFieldError(target, message);
    showFormError(errors.length === 1 ? 'Please fix the field below.' : `Please fix the ${errors.length} fields below.`);
    first?.focus();
  }

  function onSubmit(event) {
    event.preventDefault();
    if (!session) return;
    clearErrors();

    const { updates, errors } = collect();
    if (errors.length) {
      showErrors(errors);
      return;
    }

    const result = updateTrackerGame(session.gameId, updates);

    if (!result.ok) {
      if (result.error.code === 'not-tracked') {
        close();
        showToast(`${session.title} is no longer in your Tracker`, { tone: 'info' });
        return;
      }
      const target = FIELD_TARGET[result.error.field];
      const focusTarget = target ? showFieldError(target, result.error.message) : null;
      showFormError(`Couldn't save: ${result.error.message}`);
      (focusTarget ?? formError).focus?.();
      return;
    }

    const title = session.title;
    close();
    if (!result.changed) showToast(`No changes to save for ${title}`, { tone: 'info' });
    else announceSuccess(result, `${title} updated`);
  }

  function open(gameId) {
    const record = getTrackedGame(gameId);
    const game = getGame(gameId);
    if (!record || !game || dialog.open) return false;
    fill(record, game);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    document.documentElement.classList.add('is-locked');
    form.querySelector('input[name="status"]:checked')?.focus();
    return true;
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  dialog.addEventListener('close', () => {
    session = null;
    // Keep scrolling locked while another dialog (e.g. Game Details) is still open underneath.
    if (!document.querySelector('dialog[open]')) document.documentElement.classList.remove('is-locked');
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close(); // backdrop
  });
  qs('[data-editor-close]', dialog).addEventListener('click', close);
  qs('[data-editor-cancel]', dialog).addEventListener('click', close);
  form.addEventListener('submit', onSubmit);
  form.addEventListener('change', (event) => {
    if (event.target.name === 'status') updateStatusHint();
  });
  field('notes').addEventListener('input', updateNotesCount);

  // If the game disappears while the editor is open (e.g. removed in another tab), don't leave it dangling.
  subscribeTracker(() => {
    if (!dialog.open || !session || isTracked(session.gameId)) return;
    const { title } = session;
    close();
    showToast(`${title} was removed from the Tracker`, { tone: 'info' });
  });

  return { open, close, isOpen: () => dialog.open };
}
