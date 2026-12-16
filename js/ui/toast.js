import { esc, qs } from '../core/dom.js';
import { icon } from './icons.js';

const VISIBLE_MS = 2600;
const WARNING_MS = 7000; // warnings (e.g. "not saved") stay long enough to read
const TONE_ICONS = { success: 'check', info: 'info', warning: 'alert' };
let region;

// The region is a manual popover so toasts render above an open <dialog>.
function openRegion() {
  region.classList.add('is-open');
  try {
    if (region.matches(':popover-open')) region.hidePopover();
    region.showPopover();
  } catch {
    /* Popover API unavailable: the .is-open class still shows the region. */
  }
}

function closeRegion() {
  region.classList.remove('is-open');
  try {
    region.hidePopover();
  } catch {
    /* ignore */
  }
}

function dismiss(toast) {
  toast.classList.add('is-leaving');
  setTimeout(() => {
    toast.remove();
    if (!region.children.length) closeRegion();
  }, 300);
}

/**
 * @param {string} message
 * @param {{tone?: 'success'|'info'|'warning', duration?: number}} options  success is the default
 */
export function showToast(message, { tone = 'success', duration } = {}) {
  region ??= qs('[data-toast-region]');
  if (!region) return;

  const toast = document.createElement('div');
  toast.className = `toast toast--${tone}`;
  if (tone === 'warning') toast.setAttribute('role', 'alert');
  toast.innerHTML = `${icon(TONE_ICONS[tone] ?? 'check', 18)}<span>${esc(message)}</span>`;
  region.append(toast);
  while (region.children.length > 3) region.firstElementChild.remove();

  openRegion();
  setTimeout(() => dismiss(toast), duration ?? (tone === 'warning' ? WARNING_MS : VISIBLE_MS));
}
