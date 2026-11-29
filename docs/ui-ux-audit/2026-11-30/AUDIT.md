# Full AI UI/UX Pass — 30 November 2026

## Scope and baseline

This pass builds on the previously merged UI/UX work and covers the dashboard, setlist manager, reader/studio, performance overlay, public repertoire/setlist pages, mobile layouts, accessibility, and empty/error states.

The baseline was captured from the current `main` branch in a real signed-in Chrome session at **1440×1000** and **390×844**. Public pages were also tested in a clean browser context. No production data was modified during the audit.

## Route coverage

| Route / surface | Desktop baseline | Mobile baseline | Desktop final | Mobile final |
|---|---|---|---|---|
| Dashboard — Gigs | [baseline](baseline/current-dashboard-gigs-desktop.png) | [baseline](baseline/current-dashboard-gigs-mobile.png) | [final](final/dashboard-gigs-desktop.png) | [final](final/dashboard-gigs-mobile.png) |
| Dashboard — Repertoire | [baseline](baseline/current-dashboard-repertoire-desktop.png) | [baseline](baseline/current-dashboard-repertoire-mobile.png) | [final](final/dashboard-repertoire-desktop.png) | [final](final/dashboard-repertoire-mobile.png) |
| Sheet reader | [baseline](baseline/current-sheet-reader-desktop.png) | [baseline](baseline/current-sheet-reader-mobile.png) | [final](final/sheet-reader-desktop.png) | [final](final/sheet-reader-mobile.png) |
| Audit reader | [baseline](baseline/current-audit-reader-desktop.png) | [baseline](baseline/current-audit-reader-mobile.png) | [final](final/audit-reader-desktop.png) | [final](final/audit-reader-mobile.png) |
| Song Studio | [baseline](baseline/current-song-studio-desktop.png) | [baseline](baseline/current-song-studio-mobile.png) | [final](final/song-studio-desktop.png) | [final](final/song-studio-mobile.png) |
| Profile / public presence | [baseline](baseline/current-profile-desktop.png) | [baseline](baseline/current-profile-mobile.png) | [final](final/profile-desktop.png) | [final](final/profile-mobile.png) |
| Public repertoire | [baseline](baseline/public-repertoire-desktop.png) | [baseline](baseline/public-repertoire-mobile.png) | [final](final/public-repertoire-desktop.png) | [final](final/public-repertoire-mobile.png) |
| Public setlist alias | n/a — infinite skeleton | n/a — infinite skeleton | [final](final/setlist-alias-desktop.png) | [final](final/setlist-alias-mobile.png) |
| Performance overlay | n/a | n/a | n/a | [final](final/performance-mobile.png) |
| Landing | [baseline](baseline/landing-desktop.png) | [baseline](baseline/landing-mobile.png) | — | — |
| Login | [baseline](baseline/login-desktop.jpg) | [baseline](baseline/login-mobile.jpg) | — | — |
| Gig code entry | [baseline](baseline/gig-entry-desktop.png) | [baseline](baseline/gig-entry-mobile.png) | — | — |
| Missing public repertoire | [baseline](baseline/public-repertoire-missing-desktop.png) | [baseline](baseline/public-repertoire-missing-mobile.png) | — | — |
| Missing gig code | [baseline](baseline/public-gig-missing-desktop.png) | [baseline](baseline/public-gig-missing-mobile.png) | — | — |
| Debug utility | [baseline](baseline/debug-desktop.png) | [baseline](baseline/debug-mobile.png) | [final](final/debug-desktop.png) | [final](final/debug-mobile.png) |
| Emergency cleanup | [baseline](baseline/emergency-cleanup-desktop.png) | [baseline](baseline/emergency-cleanup-mobile.png) | [final](final/emergency-cleanup-desktop.png) | [final](final/emergency-cleanup-mobile.png) |
| 404 | [baseline](baseline/not-found-desktop.png) | [baseline](baseline/not-found-mobile.png) | — | — |

`/dashboard` remains a redirect to `/`. Performance/karaoke/lyrics are overlays rather than separate routes.

## Highest-impact friction found

### P0 — broken stage/public flows

1. **Reader crashed before render.** `showTwoPages` was referenced by three callbacks before its `useMemo` declaration, producing a runtime temporal-dead-zone error and the global error screen.
2. **Public repertoire could be empty despite live songs.** The page trusted stale `readiness_score` values and treated `is_ready_to_sing = false` as a visibility gate. The live profile is configured for 50%+, but almost all checklist-complete songs have a stale cached score.
3. **`/setlist/:id` never finished loading.** `PublicGigView` only read the `{ code }` param and returned early when the alias route supplied `{ id }`.

### P1 — stage speed and clarity

4. **Subset playback was technically one tap but visually ambiguous.** Group actions said “Play Set” without communicating that songs without audio would be omitted. Group headers now show **Play 16/17**-style counts and explicit accessible labels.
5. **Setlist rename was unreachable and sets could not be renamed in place.** The existing rename dialog is now wired into the setlist menu; group names support inline rename with Enter/Escape and save/cancel controls.
6. **Drag reordering used the wrong grouping field.** It compared `set_number` instead of `set_group`, allowing cross-set drops and snap-back after refresh. Dragging is now limited to the current set and disabled while searching, filtering, sorted, or collapsed.
7. **Phone performance mode buried shuffle and duplicated the global player.** Stage mode now has a large footer shuffle button, swipe-left/right song navigation, a high-contrast surface, and a higher stacking context so the global mini-player cannot cover stage controls.
8. **Dense tables and cards used invalid nested button semantics.** Rows/cards no longer pretend to be buttons; song titles are real buttons and child controls stop propagation.

### P2 — consistency and polish

9. **Readiness thresholds disagreed across surfaces.** Shared presentation now consistently treats **90%+ as Ready** in badges, summaries, setlist stats, and reader header.
10. **Profile/public pages were not phone-first.** The profile editor was a fixed 450px pane inside an `h-screen` overflow layout. It now stacks editor and preview on phones.
11. **Empty/error states were generic or missing.** Public pages now distinguish not-found, expired, offline, retryable error, empty setlist, and no matching songs.
12. **Small/low-contrast controls were common.** Touch targets are now 44px+ on phone controls, focus rings are consistent, and the worst contrast failures were removed.

## Design system refresh

The refresh keeps the existing shadcn/Tailwind foundation and dark studio identity, but makes stage semantics explicit:

- **Semantic color tokens:** `studio.play`, `studio.shuffle`, and matching CSS variables for consistent playback actions.
- **Spacing scale:** `tap` (44px), `tap-lg` (56px), and `stage` (72px) for device controls.
- **Reusable utilities:** `studio-focus`, `studio-tap`, `studio-scroll`, and `performance-stage`.
- **Performance theme:** near-black background, white foreground, stronger borders, visible focus rings, and larger transport controls.
- **Typography:** existing compact uppercase studio labels retained; public pages use more readable body sizes and stronger contrast.
- **Readiness language:** one shared score/label/tone mapping across dashboard, reader, and public filtering.

## Implemented improvements

- **Dashboard/setlist:** reachable setlist rename, inline set rename, collapsible groups with persisted state, correct within-set drag/reorder, visible drag handles, playable/total subset counts, sticky group headers, clearer empty states.
- **Reader:** crash fix, keyboard-accessible song title, offscreen sidebar made inert, previous/next no longer disabled for chart-only songs, larger mobile transport, shared readiness colors.
- **Performance:** high-contrast stage theme, 56px previous/next/shuffle, 80px mobile play, swipe navigation, mobile controls sheet above the stage layer, labelled transport buttons, global player no longer covers stage mode.
- **Public/share:** live readiness filtering, junction-based running order, working `/setlist/:id`, expiry handling, native share/clipboard fallback, mobile-first layout, distinct empty/error states.
- **Accessibility:** real song-title buttons, native filter controls, Radix dialog for shortcut legend, accessible progress bars, labels for icon-only controls, improved contrast, inert reader sidebar.
- **Phone dashboard:** oversized play/shuffle remain primary; skeleton no longer flashes desktop metrics; cards use larger play targets and avoid nested interactive containers.

## Automated audit results

### Lighthouse (production build preview)

| Route | Performance | Accessibility | Best practices | SEO |
|---|---:|---:|---:|---:|
| Landing — desktop | 93 | 100 | 100 | 100 |
| Landing — mobile | 64 | 100 | 100 | 100 |
| Public repertoire — desktop | 92 | 100 | 100 | 100 |
| Public repertoire — mobile | 56 | 100 | 100 | 100 |

The accessibility, heading-order, and contrast failures found in the first pass were fixed. Mobile performance remains lower because the initial bundle is still large; see follow-ups below.

### axe-core 4.14.1

The axe CLI’s bundled ChromeDriver did not match the installed Chrome version, so the audit was run with axe-core injected into the connected Chrome session instead.

- Dashboard Gigs (mobile): **0 violations**
- Public repertoire: **0 violations**
- Public setlist alias: **0 violations**

### Tests and static checks

- `pnpm test`: **58 tests passed across 9 files**
- `pnpm build`: **passed**
- Targeted ESLint on changed files: **0 errors**; 11 pre-existing hook/fast-refresh warnings remain
- `git diff --check`: **clean**
- Full `pnpm typecheck`: still fails on pre-existing errors in unrelated files; **no errors remain in the files changed by this pass**

## Before / after highlights

### Dashboard — desktop

| Before | After |
|---|---|
| ![Before dashboard](baseline/current-dashboard-gigs-desktop.png) | ![After dashboard](final/dashboard-gigs-desktop.png) |

### Dashboard — phone

| Before | After |
|---|---|
| ![Before mobile dashboard](baseline/current-dashboard-gigs-mobile.png) | ![After mobile dashboard](final/dashboard-gigs-mobile.png) |

### Reader — crash to working stage surface

| Before | After |
|---|---|
| ![Before reader](baseline/current-sheet-reader-desktop.png) | ![After reader](final/sheet-reader-desktop.png) |

### Public repertoire — empty to live data

| Before | After |
|---|---|
| ![Before public repertoire](baseline/public-repertoire-desktop.png) | ![After public repertoire](final/public-repertoire-desktop.png) |

### Performance — phone

![Final performance mode](final/performance-mobile.png)

## Follow-ups / known limits

1. **Mobile bundle performance:** Lighthouse mobile performance is 56–64. The main bundle is ~1.32 MB minified and the dashboard route chunk is ~454 KB. A separate performance PR should lazy-load heavy Studio/Wizard modals and split Tone/PDF/vendor chunks.
2. **Repository-wide type debt:** full typecheck still reports unrelated pre-existing errors. This pass deliberately removed all errors from touched files without expanding into a repo-wide typing migration.
3. **E2E coverage:** there is still no Playwright suite. This pass used unit tests plus real-browser desktop/mobile QA; route-level E2E tests remain a valuable next step.
4. **Public gig codes:** gig-code pages require an active session. Direct setlist aliases now work under the current public read policies and fail cleanly when unavailable.
