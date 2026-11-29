# Changelog

All notable changes to Gig Studio Pro are documented here.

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
