# Changelog

All notable changes to Gig Studio Pro are documented here.

## General uplift — health, UI/UX/IA

### Round 3 — bundle diet + reader split

- Dashboard chunk halved again (323 kB → 160 kB): the 14 dashboard modals and the repertoire tab (with its charts) are now lazy-loaded, mounting only after first use. GlobalPlayer is lazy too, so framer-motion no longer loads for visitors who never play a song. Vendor chunk split by owner: Tone's `standardized-audio-context`, drag-and-drop, dropzone, motion and router/query deps each load only with the features that use them (`vendor` 527 kB → 190 kB).
- SheetReaderMode's loading/error/empty states and set-transition dialog extracted to `components/reader/ReaderEmptyStates.tsx` with explicit props; the reader component keeps the queue/gesture logic (the tested state machine stays in `utils/readerSession.ts`).
- Known follow-up, deliberately not done: Lighthouse could not paint the local preview in headless Chrome on the dev machine, so no scores are claimed. The landing/public pages still download the Tone audio chunk because the single root `PlaybackProvider` (which is what lets music keep playing while navigating between dashboard and reader) statically imports the engine. Deferring it needs the audio hook refactored to dynamic-import Tone on first use — worth doing as its own tested change.

### Round 2

- Lint is now completely clean (0 errors, 0 warnings, enforced with `--max-warnings 0` and in CI). The 36 remaining warnings were fixed properly rather than suppressed: auth and playback contexts/hooks moved out of their provider files into `auth-context.ts`/`playback-context.ts`, `FilterState`/`DEFAULT_FILTERS` moved from the SetlistFilters component into `utils/setlistFilterState.ts`, fetch-on-mount callbacks wrapped in `useCallback` keyed on the ids their effects already depended on, pure helpers hoisted to module level, and the few genuinely intentional omissions (fetch-on-open, mount-only summary, metronome restart, audio load on tab entry) documented at the site. The auth provider value is now memoised so consumers stop re-rendering on unrelated provider renders.
- Profile header tokenised (was hardcoded dark slate, unreadable contrast in light mode); queue items in the full-screen player now announce "Play <song> by <artist>" and mark the current track.

### Health

- Typecheck is clean again: Sentry v11 removed `sendDefaultPii`, replaced with `dataCollection` (no user info, cookies, headers or bodies collected automatically).
- Lint errors fixed (11 `any`s in the gig planner, audit reader and audio initializer replaced with real types); 0 errors, 36 warnings remain (shadcn fast-refresh notices and a few hook-dependency warnings left intentionally — fixing those changes behaviour).
- Entry bundle split into cached vendor chunks (react, supabase, radix, audio, pdf): the entry chunk dropped from 1.3 MB to ~50 kB.
- Removed the unused, render-blocking iframe-resizer CDN script from `index.html`.
- `supabase/.temp/` gitignored (it was tracked and churned on every CLI run).

### UI/UX/IA

- Dashboard: the redundant "Welcome Back + date" block above the header is gone, and the Reader — the primary stage surface — is now a prominent button in the header instead of being buried in the repertoire tab and floating dock.
- Light mode fixes: the dashboard title was hardcoded white, the setlist dialogs were hardcoded dark slate, and the landing page's main CTA was a white button on a white background. All now use the studio theme tokens.
- The `xs:` breakpoint never actually existed (it was defined under `container.screens`, which creates no variants), so every `xs:` class was dead; it is now a real screen.
- Landing and login: Privacy/Terms are now linked from the nav, footer and under the sign-in card, where people actually look for them; landing section padding tightened on phones.
- `color-scheme: light/dark` set from the theme so native controls and scrollbars match.

## Launch prep (market readiness)

- Admin and maintenance tools (the admin panel, /debug, /emergency-cleanup and bulk audio refresh) are hidden from everyone except the owner.
- Storage-wide edge functions now refuse non-admins (`ADMIN_USER_IDS` secret). A migration locks the storage purge RPC to the service role.
- The personal branding footer is replaced with a configurable product footer. The support link, business name and contact are set via env vars.
- The lyrics pages only serve on the lyrics subdomain.
- Draft privacy policy and terms at /privacy and /terms, marked as drafts until published.
- Optional Sentry error monitoring, loaded only when `VITE_SENTRY_DSN` is set.
- Fixed all 83 TypeScript errors. CI now runs the typecheck.
- Pro Sync search calls iTunes directly instead of through a third-party proxy.
- See `docs/LAUNCH_CHECKLIST.md` for the steps that need you.

## [Unreleased] — 2026-12-04 · Reader-first uplift (iPad Pro)

The reader is now the front end for gigs; the dashboard is the studio for prep.

### Follow-up (same day)

- The reader menu remembers where you were: tab, search, open setlist/set and scroll position, across closing it and across reloads. The new ☰ Menu button reopens it exactly as you left it (Setlists/Library buttons still jump to those tabs).
- "Has chart" now counts any PDF score, lead sheet or chord chart. A preferred reader is no longer required.
- Readiness filter: 0–25%, 25–50%, 50–75%, 75–100% (pick any combination), shown as removable chips.
- "Show charts: Auto · All PDFs · All chords" switch at the top of the menu (also in ⋯). If a song lacks the forced type it shows what it has, with a small note.
- Empty-list screen names the filters responsible and clears them all.

### Added

- ForScore-style reader navigation: Setlists, Library and Search buttons top-left; song, position ("3/16 · Gig · Set 1") and shuffle state in the centre.
- Song browser panel with Now / Setlists / Library / Played tabs. Pick any setlist and set (or whole gig) from inside the reader.
- Search always looks through the whole library, whatever filters are on. Songs outside your guardrails are labelled, not hidden.
- Requests: a song opened from search that isn't in the current list shows a "Back to …" button. Next/Prev also return you to where you were.
- Active filters appear as removable chips: in the reader's search bar and under the dashboard gig and repertoire searches ("Clear all").
- Tap zones: tap the left or right ~28% of a PDF to turn pages, tap the middle for full-screen with no chrome. Can be turned off in the ⋯ menu.
- Undo for in-reader changes (key, rating, chart choice): header button, toast action, ⌘Z.
- Played log: songs you stay on for 20s+ are recorded per night (a gig past midnight counts as one night), with "Copy list".
- Option to open the app straight into the reader ("Open the app in the reader").
- iPad keyboard and Bluetooth page-turner support: ←/→, PageUp/PageDown, ↑/↓ on PDFs, / or ⌘K search, L setlists, S shuffle, Esc back/close.

### Fixed

- Shuffle is saved: Next/Prev, search jumps, trips to the dashboard and iOS reloads keep the same shuffled order and song. Shuffle keeps the current song first; unshuffle restores the original order.
- Search ignores punctuation: "love" finds "L.O.V.E", "dont" finds "Don't", "rock n roll" finds "Rock-n-Roll"; words can match across title and artist.
- The reader no longer silently inherits the dashboard's search text and filters.
- "PDFs first / Chords first" now prefers a chart type instead of hiding songs without it.
- A chosen setlist is never filtered by guardrails; guardrails apply to library browsing only.
- Whole-gig order now sorts by set, then running order (previously sets could interleave).
- The set-break dialog no longer fires on every song while shuffled.
- Less twitchy taps and swipes: a drag, scroll or long press no longer toggles full-screen; swipes need ~70px; double-fired page turns are debounced.
- PDF text layer removed in the reader (stopped iPad long-press selection), pages fit above the audio player and keep their size between songs.
- Full height uses `100dvh` and respects iPad safe areas.

## [Unreleased] — 2026-11-30

### Added

- Collapsible set groups with persisted state and inline set renaming.
- Reachable setlist rename action in the setlist menu.
- Public repertoire/setlist sharing with native share-sheet fallback.
- Public setlist alias support at `/setlist/:id`.
- Distinct public not-found, expired, offline, retryable-error, and empty-setlist states.
- High-contrast performance theme, large phone shuffle control, and swipe song navigation.
- Shared `studio.play`, `studio.shuffle`, touch-target, focus, scroll, and stage utilities.
- Audit report and desktop/mobile screenshots under `docs/ui-ux-audit/2026-11-30/`.

### Fixed

- Sheet reader crash caused by `showTwoPages` being used before declaration.
- Public repertoire filtering now uses live checklist readiness instead of stale cached scores.
- Public gig running order now loads current `setlist_songs` junctions and repertoire metadata.
- `/setlist/:id` no longer hangs on the loading skeleton.
- Drag reordering now stays within the current set and is disabled for filtered/sorted/collapsed views.
- Phone performance controls no longer sit beneath the global mini-player.
- Chart-only songs no longer disable reader previous/next navigation.
- Readiness summaries now consistently treat 90%+ as Ready.
- Profile editor and public preview now stack correctly on phones.
- Invalid nested button semantics in repertoire/setlist rows and cards.
- Missing accessible names on icon-only controls and progress bars.
- Low-contrast public/footer and dashboard text identified by Lighthouse/axe.

### Verification

- 58 unit tests pass.
- Production build passes.
- Lighthouse accessibility score: 100 on audited landing and public repertoire routes.
- axe-core: 0 violations on dashboard Gigs, public repertoire, and public setlist alias.
