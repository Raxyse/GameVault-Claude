# GameVault — Discover. Collect. Play.

A modern video game catalog built with plain HTML5, CSS3 and vanilla JavaScript (ES modules).
No frameworks, no build step, no npm dependencies. Personal collections are saved in `localStorage`.

## Run it

ES modules require HTTP (opening `index.html` via `file://` will not work). From the project root:

```bash
python3 -m http.server 8080      # or: npx serve .
```

Then open <http://localhost:8080>.

## Features

| Area | What it does |
| --- | --- |
| Navigation | Sticky header with Home / Discover / Library / Wishlist, live count badges, active-section highlight, mobile menu |
| Hero | Headline, search form, popular-genre shortcuts, featured artwork (opens details) |
| Statistics Dashboard | `#statistics` section: 5 summary cards (Tracked, Currently Playing, Completed, Total Playtime, Completion Rate), Progress Analytics (status donut, average progress, per-game progress), Gaming Insights (most played, genre distribution, average playtime), an Activity Overview timeline, plus the Game Tracker: a list of tracked games with status, progress, playtime, Edit and Remove, an Add Game picker (Library games) and "Add to Tracker" in Game Details. Updates live and across tabs |
| Recently Viewed | A compact, horizontally scrollable row between the hero and Discover with the last 10 games whose details you opened (newest first, no duplicates). Hidden until you have opened a game; saved in `localStorage` |
| Trending | 12 game cards with cover, title, genre, year, rating and hover effects |
| Search & filter | Title search (accent-insensitive), sort by trending / rating / year / title, and one **Filters** button that opens a panel with genre, platform (All / PC / PlayStation / Xbox / Nintendo), rating min–max and release-year min–max; active-filter count badge, removable pills, Apply / Reset / Clear filters |
| Details | Native `<dialog>`: framed cover poster, genre + platform badges, rating score, release date/year, developer, publisher, description, Library / Wishlist / Favorites buttons, contextual "Back to …" button (Esc, ✕ and outside-click also close), and a **You May Also Like** section of up to 4 recommended games |
| Collections | Favorites (heart), Library and Wishlist; persisted in `localStorage`, synced across tabs |
| Resilience | Image failure falls back to a generated title card; storage failure falls back to memory |

Accessibility: semantic landmarks, skip link, labelled controls, `aria-pressed` toggles, accessible
tabs (arrow keys / Home / End), focus-visible rings, focus trap + Esc in the dialog, reduced-motion support.

## Project structure

```
index.html                  Page markup (semantic, no inline JS/CSS)
css/
  base.css                  Design tokens, reset, typography, ambient background
  layout.css                Header/nav, hero, sections, grid, footer
  components.css            Buttons, forms, chips, cards, tabs, modal, filters drawer, toast
  responsive.css            Tablet/mobile rules + prefers-reduced-motion
js/
  main.js                   Entry point — wires modules together
  data/games.js             Static catalog (12 games) + genre list
  core/
    dom.js                  qs/qsa, HTML escape, debounce, scroll helper
    storage.js              Guarded localStorage read/write
    store.js                Favorites/library/wishlist state + subscribe()
    filters.js              Pure search / filter (genre, platform, rating, year) / sort logic + validation
    tracker.js              Tracker data layer (status, progress, playtime per game): validation, storage, subscribe (used by the Statistics UI, unchanged)
    statistics.js           Pure dashboard calculations (completion rate, distributions, averages, timeline); no DOM or storage
    tracker-format.js       Pure helpers for the Tracker UI: labels, playtime/date conversion, summary numbers
    history.js              Recently viewed ids: record / list / subscribe, own storage key (pure, no DOM)
    recommendations.js      Eligibility + similarity scoring behind "You May Also Like" (pure, no DOM)
    genre-compatibility.js  Explicit genre compatibility rules for recommendations
  ui/
    icons.js                Inline SVG icon set
    art.js                  Cover image with graceful fallback
    actions.js              Toggle buttons (one factory, one delegated handler)
    card.js                 Game card component
    modal.js                Details dialog
    related.js              "You May Also Like" cards inside the details dialog
    statistics-dashboard.js Dashboard panels (SVG donut, bars, timeline); re-renders from subscribeTracker()
    tracker.js              Statistics section: summary cards, list, remove confirmation, live updates
    tracker-actions.js      "Add to Tracker" button (Game Details) + shared add / success / unsaved-warning handling
    tracker-editor.js       Edit dialog (status, progress, playtime, dates, notes); sends only changed fields
    tracker-picker.js       Add Game dialog (Library games only, title search)
    recent.js               "Recently Viewed" row (reuses game cards; refocuses the card after the dialog closes)
    toast.js                Feedback toasts
    nav.js                  Header, mobile menu, active link
    hero.js                 Featured art, hero search, genre shortcuts
    discover.js             Trending grid, toolbar, active-filter badge and pills
    filters-panel.js        Filters drawer (draft → Apply), validation, live result count
    collections.js          Library / Favorites / Wishlist grids and tabs
assets/img/
  logo.svg, favicon.svg     Branding
  covers/*.svg              Original generated cover art (local = always reliable)
docs/
  README.md                 This file
  generate-covers.mjs       Regenerates covers from js/data/games.js
```

## Adding a game

1. Add an entry to `js/data/games.js` (`id`, `title`, `genre`, `year`, `rating`, `developer`,
   `releaseDate` (ISO, must match `year`), `publisher`, `platforms` (array), `description`,
   `palette`, `motif`).
2. Run `node docs/generate-covers.mjs` to create `assets/img/covers/<id>.svg`
   (or drop in your own image at that path).

New genres automatically appear in the Filters panel.

### Filters panel

`Filters` (toolbar) opens a drawer on desktop/tablet and a bottom sheet on mobile. Search and sort stay in the toolbar.

- **Draft → Apply:** the panel edits a draft; the grid changes only on **Apply Filters**. Closing (✕, Esc, outside click)
  discards unapplied edits, and reopening always shows the currently applied filters. **Reset** clears the draft;
  the toolbar's **Clear filters** (or a pill's ✕) clears applied filters immediately.
- **Live count:** the panel shows how many games match the draft (combined with the current search) before you apply.
- **Active filters:** the badge counts active groups (genre, platform, rating, year — search and sort aren't counted);
  each group also appears as a removable pill.
- **Platform** filters by *family* (`PLATFORM_FILTERS` in `js/core/filters.js`, e.g. PlayStation = `PS3`, `PS4`, `PS5`).
  A game matches when any of its `platforms` is in the family, so multi-platform games show under each family.
  macOS / Linux / Mobile appear in game details but have no filter option.
- **Rating / year ranges:** both bounds are optional (empty = no limit) and inclusive. Rating uses at most one decimal
  (0–10); years are whole numbers (1950–2100). Invalid ranges show an inline message and disable Apply.
- Hero search and genre shortcuts clear all filters first (sort is kept), so a lingering filter can't hide results.

## Recommendations ("You May Also Like")

`recommend(game, catalog)` in `js/core/recommendations.js` works in two steps.

**1. Eligibility (mandatory): primary genre.** Rules live in `js/core/genre-compatibility.js`.
Genres are compared as whole labels, never by substring or word, so "Action RPG" is *not* "RPG" and "Roguelike" is
not "Action RPG". The same genre is always compatible; any other pair must be listed in `GENRE_COMPATIBILITY`
with a reason:

| Pair | Condition |
| --- | --- |
| Action RPG ↔ Action | must also share at least one `gameplay` tag |
| Metroidvania ↔ Platformer | must also share at least one `gameplay` tag |

Keep that list short and only add pairs that genuinely play alike. Gameplay, platform and rating can never make a
game of an incompatible genre eligible.

**2. Ranking (eligible games only)**, a weighted sum where each overlap is a Jaccard value (shared ÷ distinct, 0–1):

| Factor | Weight | How it is measured |
| --- | --- | --- |
| Genre | 45 | 1 for the same genre, 0.5 for an explicitly compatible one |
| Gameplay | 30 | Overlap of the game's `gameplay` tags (case-insensitive), e.g. Melee Combat, Exploration |
| Platform | 15 | Overlap of `platforms`; a 6-platform game is only a partial match for a 3-platform one |
| Rating | 10 | Quality bonus, 0 at 5.0 → full at 10 |

The open game never appears, a game appears once, and at most 4 are shown — results are never padded; with none
eligible the section is hidden. Ties are broken by rating, then title (A–Z). A card's tooltip shows why it was suggested.

Catalog tip: give every game one primary `genre` label and a few `gameplay` tags drawn from a consistent vocabulary.

## Recently Viewed

- **Recording:** `open()` in `js/ui/modal.js` calls `recordView(id)` once the dialog is showing, so every way of opening
  details counts (cards, hero, recommendations inside the dialog). The game moves to the front; any older copy is removed
  first, ids are validated against the catalog and the list is capped at 10 (`MAX_RECENT` in `js/core/history.js`).
  Re-opening the game that is already first changes nothing.
- **Storage:** its own key, `gamevault:recent:v1` → `["hades", "celeste", …]`, newest first. It never touches
  `gamevault:v1`. `js/core/storage.js` helpers take an optional key (default unchanged). Corrupt data, unknown ids,
  duplicates and over-long lists are cleaned on load; if storage is blocked the history still works in memory.
- **UI:** `js/ui/recent.js` renders with `createGameCard()` and subscribes to `history.js` (same subscribe/emit pattern as
  `store.js`), so the row updates immediately and in other tabs. The section is `hidden` while the history is empty.
  Cards opened from it show "Back to Home" (`recent: 'Home'` in `ORIGINS`).
- **Focus:** opening a card moves it to the front, which re-creates the button behind the open dialog, so the browser
  cannot return focus to it. `recent.js` focuses the new card when the dialog closes.

## Tracker data layer (Phase 1, no UI yet)

`js/core/tracker.js` stores which games the user tracks. It is not imported by the app yet; later features
(progress tracker, statistics, achievements, platform sync) build on it.

- **Storage:** its own key `gamevault:tracker:v1` → `{ version: 1, games: [], achievements: { gamevault: {}, games: {} }, settings: {} }`.
  It never reads or writes `gamevault:v1` or `gamevault:recent:v1`, and tracking a game never adds it to (or removes it
  from) Library, Favorites or Wishlist.
- **Record:** `gameId` (must exist in the catalog), `status` (`plan-to-play` | `playing` | `on-hold` | `completed` |
  `dropped`), `progress` (0–100 or `null`), `playtimeMinutes` (≥ 0), `startedAt` / `completedAt` / `lastPlayedAt`
  (ISO 8601 or `null`, normalised to UTC), `notes`, `platforms`, `sources`, `createdAt`, `updatedAt`.
- **API:** `getTrackerGames()`, `getTrackedGame(id)`, `isTracked(id)`, `addToTracker(id, initialData?, options?)`,
  `updateTrackerGame(id, updates, options?)`, `removeFromTracker(id)`, `subscribeTracker(cb)`, `getTrackerDiagnostics()`.
  Reads return copies. Mutations never throw; they return `{ ok: true, changed, persisted, game }` or
  `{ ok: false, error: { code, message, field? } }`. `changed: false` means nothing needed changing (no write, no
  notification). `persisted: false` means LocalStorage refused the write: the change still works in memory but will be lost
  on reload, so show it as unsaved.
- **Rules:** updates are all-or-nothing; `gameId`, `createdAt`, `updatedAt` and `sources` can't be edited. `updatedAt` moves
  only on a real change. `lastPlayedAt` is set when progress or playtime goes *up*. Status → `playing` sets `startedAt` if
  empty; status → `completed` sets progress 100 and `completedAt` if empty; `completedAt` is kept when leaving
  `completed`. Reaching 100% never completes a game, and a completed game can't be given progress below 100.
- **Sources:** `sources.status|progress|playtime` is `manual` (all user edits), or `steam` / `calculated` (reserved). A
  non-manual write cannot overwrite a manual value unless the caller passes `overwriteManual: true`.
- **Integrity:** on load each record is validated on its own — unusable ones (unknown game, duplicate, not an object) are
  skipped, invalid fields are reset to defaults, and valid records are kept (see `getTrackerDiagnostics()`). Loading never
  writes. Data saved by a newer version (`version` > 1) is read-only and never overwritten. Before each change the module
  picks up edits made by another tab, and `storage` events keep open tabs in sync.

## Tracker UI (Phase 2)

The UI only calls the Phase 1 API (`js/core/tracker.js`, unchanged); it has no storage or validation of its own.

- **Add to Tracker:** a button in Game Details (every origin: Discover, Library, Wishlist, Recent, recommendations). Adds with defaults
  (Plan to Play), shows a toast, then reads "Tracked · Edit progress" and opens the editor. Never adds to Library/Favorites/Wishlist.
- **Add Game (Statistics):** picker listing only Library games, title search, tracked games marked and not re-addable.
- **Edit:** only fields you changed are sent; the core decides what is valid (inline errors, input kept on failure, closes only on success).
  If storage is unavailable (`persisted: false`) a warning toast and a banner say the change will not survive a reload.
- **Remove:** asks for confirmation; Library, Favorites, Wishlist and Recently Viewed are untouched.
- **Live updates:** one `subscribeTracker` subscription per component (no polling); other tabs update through the core's storage listener.
- Dates are shown and entered in the viewer's local time zone; "Completed At earlier than Started At" is checked in the editor only.

## Statistics dashboard (Phase 3)

Everything comes from the saved Tracker (`getTrackerGames()`), never from the whole catalog and never from sample data.
Calculations are in `js/core/statistics.js` (pure, unit-tested); `js/ui/statistics-dashboard.js` only renders, and re-renders
through `subscribeTracker()` (so Add / Edit / Remove and changes from other tabs show up without a reload).

| Statistic | Rule |
|---|---|
| Completion Rate | games with status `completed` ÷ tracked games × 100 (0% when nothing is tracked). Progress 100% without the Completed status does not count |
| Total Playtime | sum of `playtimeMinutes` of every tracked game (shown with `formatPlaytime`) |
| Status Distribution | count and share of tracked games for each of the five statuses (donut + legend with counts and %) |
| Average Progress | mean of the `progress` values that are set; `null` is left out (not 0). Shows how many games were used. "Not available" when none |
| Individual Progress | each tracked game with cover, status, bar and % or "Not set" |
| Most Played | up to 5 tracked games with playtime > 0, highest first (ties by title) |
| Genre Distribution | tracked games grouped by catalog genre (`getGame`), count and % of tracked games |
| Average Playtime | total playtime ÷ **all** tracked games (not only those with playtime) |
| Recent Activity | events proven by saved timestamps: *Added to Tracker* (`createdAt`), *Started playing* (`startedAt`), *Completed* (`completedAt`, only while the status is Completed), *Last played* (`lastPlayedAt`). Invalid or empty timestamps are skipped. First 10 shown, "Show all" for the rest. **It is not a play-session history** (the Tracker does not record sessions) |

## Notes

- Ratings, descriptions and publisher/platform details are illustrative demo catalog data; there is no external API yet.
- Cover art is original and generated locally; game titles belong to their respective owners.
- LocalStorage key: `gamevault:v1` → `{ favorites: [], library: [], wishlist: [] }` (game ids).
  Unknown ids and corrupt data are discarded on load.
- A natural next step is replacing `js/data/games.js` with an API client that returns the same shape.
