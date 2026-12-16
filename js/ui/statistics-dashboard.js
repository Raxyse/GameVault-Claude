import { qs } from '../core/dom.js';
import { computeStatistics, ACTIVITY_LIMIT } from '../core/statistics.js';
import { formatDay, formatPercent, formatPlaytime } from '../core/tracker-format.js';
import { getTrackerGames, subscribeTracker } from '../core/tracker.js';
import { getGame } from '../data/games.js';
import { esc } from '../core/dom.js';
import { createArt } from './art.js';
import { icon } from './icons.js';

const count = (n) => n.toLocaleString('en-US');
const games = (n) => (n === 1 ? '1 game' : `${count(n)} games`);

const ACTIVITY_ICONS = { added: 'plus', started: 'play', completed: 'check', 'last-played': 'clock' };

/** Donut geometry: r = 48 in a 120 box, stroke 16. */
const RADIUS = 48;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const empty = (iconName, title, text) => `
  <div class="dash-empty">
    <span class="dash-empty__icon">${icon(iconName, 22)}</span>
    <p class="dash-empty__title">${esc(title)}</p>
    <p class="dash-empty__text">${esc(text)}</p>
  </div>`;

/* ------------------------------------------------------------------------------------------ Panels (HTML) */

function statusPanel(model) {
  const total = model.overview.tracked;
  if (!total) return empty('chart', 'No data yet', 'Add a game to the Tracker to see how your games are split across statuses.');

  const shown = model.status.filter((entry) => entry.count > 0);
  const gap = shown.length > 1 ? 2.5 : 0;
  let offset = 0;
  const segments = shown
    .map((entry) => {
      const length = (entry.percent / 100) * CIRCUMFERENCE;
      const segment = `<circle class="donut__seg" data-status="${entry.status}" cx="60" cy="60" r="${RADIUS}"
        stroke-dasharray="${Math.max(length - gap, 0.01).toFixed(3)} ${(CIRCUMFERENCE - Math.max(length - gap, 0.01)).toFixed(3)}"
        stroke-dashoffset="${(-offset).toFixed(3)}"/>`;
      offset += length;
      return segment;
    })
    .join('');

  const summary = model.status.map((entry) => `${entry.count} ${entry.label} (${formatPercent(entry.percent)})`).join(', ');
  const legend = model.status
    .map(
      (entry) => `
      <li class="legend__item${entry.count === 0 ? ' is-zero' : ''}" data-status="${entry.status}">
        <span class="status-badge__dot legend__dot" aria-hidden="true"></span>
        <span class="legend__name">${esc(entry.label)}</span>
        <span class="legend__count">${count(entry.count)}</span>
        <span class="legend__pct">${formatPercent(entry.percent)}</span>
      </li>`,
    )
    .join('');

  return `
    <div class="donut-wrap">
      <svg class="donut" viewBox="0 0 120 120" role="img" aria-label="Status distribution of ${games(total)}: ${esc(summary)}">
        <circle class="donut__track" cx="60" cy="60" r="${RADIUS}"/>
        <g transform="rotate(-90 60 60)">${segments}</g>
        <text class="donut__total" x="60" y="59" text-anchor="middle">${count(total)}</text>
        <text class="donut__label" x="60" y="75" text-anchor="middle">${total === 1 ? 'game' : 'games'}</text>
      </svg>
      <ul class="legend" aria-label="Games per status">${legend}</ul>
    </div>`;
}

function averageProgressPanel(model) {
  const { average, counted, total } = model.averageProgress;
  if (average === null) {
    return `
      <p class="metric metric--none">Not available</p>
      <p class="dash-note">${total ? 'None of your tracked games has a progress value yet. Set progress when editing a game.' : 'Add a game to the Tracker and set its progress to see an average.'}</p>`;
  }
  return `
    <p class="metric">${formatPercent(average)}</p>
    <span class="progress progress--lg" role="progressbar" aria-label="Average progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Number(average.toFixed(1))}"><span style="width:${Math.min(Math.max(average, 0), 100)}%"></span></span>
    <p class="dash-note">Based on ${counted} of ${games(total)} with progress set. Games without progress are not counted as 0%.</p>`;
}

const gameCell = (game) => `<span class="mini-cover" data-art-slot="${esc(game.id)}"></span>`;

function progressPanel(model) {
  if (!model.progress.length) return empty('chart', 'No games yet', 'Each tracked game and its progress will be listed here.');
  return `<ul class="prog-list">${model.progress
    .map((entry) => {
      const game = getGame(entry.gameId);
      const has = entry.progress !== null;
      return `
      <li class="prog-row" data-status="${entry.status}" data-prog-id="${esc(entry.gameId)}">
        ${game ? gameCell(game) : ''}
        <div class="prog-row__main">
          <div class="prog-row__head">
            <button class="link-title" type="button" data-open-id="${esc(entry.gameId)}">${esc(entry.title)}</button>
            <span class="status-badge"><span class="status-badge__dot" aria-hidden="true"></span>${esc(model.status.find((s) => s.status === entry.status)?.label ?? entry.status)}</span>
          </div>
          <div class="prog-row__bar">
            ${has ? `<span class="progress" role="progressbar" aria-label="${esc(entry.title)} progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${entry.progress}"><span style="width:${Math.min(Math.max(entry.progress, 0), 100)}%"></span></span><span class="progress__value">${formatPercent(entry.progress)}</span>` : '<span class="progress__none">Not set</span>'}
          </div>
        </div>
      </li>`;
    })
    .join('')}</ul>`;
}

function mostPlayedPanel(model) {
  if (!model.mostPlayed.length) {
    return empty('clock', 'No playtime logged', model.overview.tracked ? 'Log playtime when editing a game and your most played games will appear here.' : 'Track a game and log its playtime to see your most played games.');
  }
  const top = model.mostPlayed[0].minutes;
  return `<ol class="rank-list">${model.mostPlayed
    .map((entry, index) => {
      const game = getGame(entry.gameId);
      return `
      <li class="rank-row" data-rank-id="${esc(entry.gameId)}">
        <span class="rank-row__n" aria-hidden="true">${index + 1}</span>
        ${game ? gameCell(game) : ''}
        <div class="rank-row__main">
          <button class="link-title" type="button" data-open-id="${esc(entry.gameId)}">${esc(entry.title)}</button>
          <span class="bar" aria-hidden="true"><span style="width:${((entry.minutes / top) * 100).toFixed(1)}%"></span></span>
        </div>
        <span class="rank-row__time">${formatPlaytime(entry.minutes)}</span>
      </li>`;
    })
    .join('')}</ol>`;
}

function genrePanel(model) {
  if (!model.genres.length) return empty('chart', 'No genres yet', 'Genres of the games in your Tracker will be counted here.');
  return `<ul class="genre-list">${model.genres
    .map(
      (entry) => `
      <li class="genre-row">
        <div class="genre-row__head">
          <span class="genre-row__name">${esc(entry.genre)}</span>
          <span class="genre-row__meta">${games(entry.count)} · ${formatPercent(entry.percent)}</span>
        </div>
        <span class="bar" aria-hidden="true"><span style="width:${entry.percent.toFixed(1)}%"></span></span>
      </li>`,
    )
    .join('')}</ul>`;
}

function averagePlaytimePanel(model) {
  const { averageMinutes, totalMinutes, games: n } = model.averagePlaytime;
  if (!n) {
    return `<p class="metric">0h</p><p class="dash-note">No tracked games yet. Average playtime is total playtime divided by all tracked games.</p>`;
  }
  return `
    <p class="metric">${formatPlaytime(averageMinutes)}</p>
    <p class="dash-note">Per tracked game: ${formatPlaytime(totalMinutes)} total ÷ ${games(n)}, including games with no playtime.</p>`;
}

function activityPanel(events, expanded) {
  if (!events.length) {
    return empty('clock', 'No activity yet', 'When you add, start or complete games, those dates will show up here.');
  }
  const shown = expanded ? events : events.slice(0, ACTIVITY_LIMIT);
  return `<ol class="timeline">${shown
    .map(
      (event) => `
      <li class="timeline__item" data-kind="${event.kind}">
        <span class="timeline__mark" aria-hidden="true">${icon(ACTIVITY_ICONS[event.kind], 16)}</span>
        <div class="timeline__body">
          <p class="timeline__what"><strong>${esc(event.label)}</strong> <span class="timeline__sep" aria-hidden="true">·</span> <button class="link-title" type="button" data-open-id="${esc(event.gameId)}">${esc(event.title)}</button></p>
          <time class="timeline__when" datetime="${esc(event.at)}">${esc(formatDay(event.at))}</time>
        </div>
      </li>`,
    )
    .join('')}</ol>`;
}

/* ------------------------------------------------------------------------------------------ Controller */

/**
 * Statistics dashboard. Reads the Tracker through getTrackerGames() and re-renders from subscribeTracker();
 * all calculations live in core/statistics.js. A panel is only touched when what it shows changed, so keyboard
 * focus on a game title is not lost by an unrelated update (for example from another tab).
 */
export function initStatisticsDashboard() {
  const root = qs('[data-dashboard]');
  if (!root) return;
  const section = root.closest('[data-tracker]') ?? document;
  const slot = (name) => qs(`[data-dash="${name}"]`, root);
  const more = qs('[data-dash-more]', root);
  const completionCard = qs('[data-stat="completion"]', section);
  let expanded = false;
  const painted = new Map();

  /** Replace a panel's HTML only when it changed; keep focus on the same game title if it was inside. */
  function paint(name, html, hydrate) {
    if (painted.get(name) === html) return;
    painted.set(name, html);
    const panel = slot(name);
    const focused = panel.contains(document.activeElement) ? document.activeElement : null;
    const key = focused ? { id: focused.dataset.openId, text: focused.textContent, inRow: focused.closest('li')?.className } : null;
    panel.innerHTML = html;
    panel.querySelectorAll('[data-art-slot]').forEach((cell) => {
      const game = getGame(cell.dataset.artSlot);
      if (game) cell.append(createArt(game));
    });
    if (key?.id) {
      const again = [...panel.querySelectorAll(`[data-open-id="${CSS.escape(key.id)}"]`)].find((el) => el.closest('li')?.className === key.inRow);
      again?.focus({ preventScroll: true });
    }
    hydrate?.(panel);
  }

  function render() {
    const model = computeStatistics(getTrackerGames(), getGame);

    completionCard.textContent = formatPercent(model.overview.completionRate);
    completionCard.closest('.stat-card').setAttribute('aria-label', `Completion Rate: ${formatPercent(model.overview.completionRate)} (${model.overview.completed} of ${model.overview.tracked} tracked games completed)`);

    paint('status', statusPanel(model));
    paint('avg-progress', averageProgressPanel(model));
    paint('progress', progressPanel(model));
    paint('most-played', mostPlayedPanel(model));
    paint('genres', genrePanel(model));
    paint('avg-playtime', averagePlaytimePanel(model));

    const total = model.activity.length;
    if (total <= ACTIVITY_LIMIT) expanded = false;
    paint('activity', activityPanel(model.activity, expanded));
    more.hidden = total <= ACTIVITY_LIMIT;
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? 'Show fewer' : `Show all ${count(total)} activities`;
  }

  more.addEventListener('click', () => {
    expanded = !expanded;
    render();
  });

  subscribeTracker(render);
  render();
}
