# Shelf — status

## Pre-release audit and stabilization (December 2026)

Done: scanner hardening (bounded file-system calls, blocked-pool fallback, per-folder isolation, unreadable folders
no longer mark documents missing, no self-triggered rescans, diagnostics log), EPUB listener leak, link
confirmation and EPUB link handling, responsive library toolbar. See CHANGELOG.md.

Open items:

- [ ] Intermittent indexing stall: reproduced once (1 of ~40 runs, under heavy parallel load) with the document
  stuck at "Indexing …" and neither watchdog firing. Not reproduced since the diagnostics were added (12 + further
  runs). If it happens again, `logs/diagnostics.log` and the driver's `scanner diagnostics` output show the scanner
  state and the worker/job event trail — that is what is needed to find the cause.
  Note (2026-12-03): a suspected repeat during 0.6.0 testing was a driver bug, not a stall — a bare `idle`
  command in scripts/drive.mjs got a timeout of 0 and gave up after its first poll while indexing was running
  normally (fixed). If an earlier report came from a bare `idle`, it may have been the same thing.
  0.7.0 (2026-12-03): the worker pool now has unit tests (stall/retry, cancellation, per-folder failures, three
  workers) and three races were fixed (pool rejected by one failing slot, stale results after a relink, refresh
  lost during cancel). Stress runs with 3,000 documents: 7 fresh indexings (one with SHELF_TEST_STALL_ONCE), all
  complete in ~6 s (21 s with the forced stall), no diagnostics.log written.
- [x] ESLint configured (0.7.0): `npm run lint:install` once, then `npm run lint`; runs in CI.
- [x] "Remove from library" sticks (0.7.0): exclusion list, restorable in Settings → Library.
- [ ] Stored indexing errors (`index_error`, e.g. "Indexing stalled repeatedly…") are English sentences shown as
  is; they are not translated in the interface.
- [ ] Code-sign the installer before wide distribution (SmartScreen). The release workflow is ready (0.7.0): add the
  `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` secrets once a certificate is bought (see CONTRIBUTING.md).
- [x] PDF link annotations are rendered (0.7.0): internal links, named actions, web/email links via the confirmation.

## 0.11.1 — Small fixes (done)

- [x] Empty library folders explain what they hold; new installs follow the system theme; AppImage renamed
  `Shelf-<version>-x86_64.AppImage` (suggestions from the AppImage catalog test, PR AppImage/appimage.github.io#13203).
- [ ] Optional: open source-code files (`.java`, `.py`, `.js`…) as plain text, off by default like pictures.
- [ ] AppImage catalog: embedded `.zsync` update information was suggested; not needed for Shelf's own updater.

## 0.11.0 — Linux AppImage and RPM (done)

- [x] AppImage (self-updating, static runtime: no libfuse2) and `.rpm` next to the `.deb`; release job that starts
  the AppImage and `.deb` on Ubuntu 24.04.
- [ ] Install and start the `.rpm` on Fedora before announcing it.
- [ ] Watch the first release run of the `linux-check` job: it is the first test on a real Ubuntu 24.04 with its
  AppArmor rules (WSL does not have them).
- [ ] `toolsets.appimage` is `1.0.3`, which electron-builder 26.18 still calls a beta. Move to the stable one when
  it is released.

## 0.10.0 — More formats (done)

- [x] Web pages, ODT, RTF, FictionBook, Kindle (MOBI/AZW3 without DRM), CSV/TSV, XLSX, PPTX, pictures (with OCR),
  multi-page TIFF and CBZ comics. Migration 8; optional scan types (web pages, CSV, pictures) in Settings → Library.
- Verified in the real app: every new format opened by drop, indexed with its metadata, thumbnail where the file
  has one, and found by search; picture OCR; DRM message for a locked Kindle book.
- [ ] AZW3 (KF8) books were not tested with a real file: the tests build a MOBI 6 book. Try a few DRM-free AZW3
  books (for example from Standard Ebooks) before the release.
- [ ] Not supported yet: `.doc`, `.xls`, `.ppt`, `.ods`, `.odp`, `.cbr`, `.fb2.zip`, RTF pictures other than PNG/JPEG.
- [ ] Highlights in the new formats (they are PDF/EPUB only); search hits in slides and sheets do not jump to the
  slide or sheet.

## 0.3.1 — Split view and movable tabs (done)

- [x] Two documents side by side (any mix of PDF, EPUB, DOCX, Markdown, text): toolbar button, Ctrl+\ (Ctrl+AltGr+8 on AZERTY), tab and library context menus, command palette, or drag a tab onto a half of the reading area. Empty side shows a picker (open tabs, recent documents, library search).
- [x] Draggable divider (double-click = 50/50, arrow keys when focused), swap sides, close one side (its tab stays open), close split. The pair stays together and adjacent in the tab strip; other tabs show full width.
- [x] Focus model: the focused side receives keyboard shortcuts (page keys, Ctrl+F, zoom, bookmarks) and counts reading time; clicking anywhere in a side — including inside an EPUB — focuses it.
- [x] Tabs reorder by drag and drop (insertion marker). Split state persists across restarts (session schema extended, older sessions still load).
- Verified in the real app: picker, PDF+PDF, DOCX+PDF, EPUB+EPUB, per-side page keys and Ctrl+F, resize, reorder, drop-to-side, swap, close side, Ctrl+\ toggle (also from the picker), open from the library, closing a paired tab, restart.


## 0.3.0 — Appearance Studio (done)

- [x] Phase 1 — Theme engine: `--shelf-*` design tokens on `:root`, derived tokens via `color-mix()`, Tailwind mapped to tokens, stable `data-shelf` hooks on every major component, density/spacing via tokens, base font size via zoom factor, titlebar overlay colors follow the theme.
- [x] Phase 2 — Ten built-in themes + Classic (light/dark/system, six accents), each with its own tokens, reading palette, backdrop art and scoped skin (`src/themes/skins.css`).
- [x] Phase 3 — Appearance Studio: gallery with real miniature previews, preview-before-apply (Apply/Cancel bar), live editing of colors / typography / layout / effects with reset per token, per category and per theme; live preview panel; contrast warnings.
- [x] Phase 4 — Backgrounds: theme art, solid, gradient (8 built-in), local image (PNG/JPEG/WebP ≤ 12 MB, copied into the data folder, unused files pruned), fit, opacity, overlay, blur, panel opacity.
- [x] Phase 5 — Custom CSS: highlighted editor with line numbers, live preview, problems list, example, import/export, last-working restore; security guard; health check with automatic revert; Ctrl+Alt+Shift+R recovery; `--safe-mode`.
- [x] Phase 6 — Profiles: save current, duplicate built-in, rename, delete, activate, export/import versioned `shelf-theme` JSON (sanitized, never executed).
- [x] Phase 7 — Reader appearance independent of the app theme: unified reading theme (follow app / light / sepia / dark) for EPUB, DOCX, Markdown and text; reader fonts (theme/book/sans/serif/mono), paragraph spacing, alignment; PDF page tone (original/warm/dark) and canvas. 0.2.0 reader settings are migrated.
- [x] Phase 8 — Testing, docs, installer.
- [x] Fixes found while testing: unreadable sidebar search on tinted sidebars (Aero, XP, Cozy Library); faint item counts on active nav items; Retro Terminal glow tinted PDF text and its scanlines covered open documents (both now excluded from reader content); Studio header let content show through.

## Verified for 0.3.0 (automated driving of the real app)

All 11 themes applied in the real app and screenshotted on library, PDF reader and command palette (0 console errors) · preview/cancel/apply · token edits (accent, text, font, base size → zoom, heading scale, radius, shadow) · reset token / category / theme · persistence across restart · scanlines + decor toggles · contrast warnings · custom CSS: valid CSS applied; @import, url() (remote and data:), escapes, HTML/script, @font-face, expression(), image-set(), javascript:, @namespace, root hiding, body opacity, dialog restyling, unclosed block, unknown property and > 100 KB all reported; invalid CSS cannot be saved; CSS that hides `main` is reverted with a message; Ctrl+Alt+Shift+R; `--safe-mode`; CSS import/export · profiles: create, duplicate, rename, activate, export, delete, import (valid, wrong format, not JSON, unsafe values dropped) · backgrounds: solid, gradient, image (non-image rejected), blur/overlay, restart · reader independence: PDF warm tone + gray canvas, DOCX sepia under a dark theme and "follow app", EPUB light reading theme under Dark Academia with position restored · upgrade of a 0.2.0 profile (settings kept, reader theme migrated, Classic by default) · full 0.1/0.2 regression suites (import, search, readers, highlights, OCR, EPUB, security/CSP/IPC).


## 0.2.0 — Universal reading experience (done)

- [x] Schema migration 2 (documents rebuilt to allow EPUB; OCR source column; EPUB locations; highlights, document_notes, reading_sessions, ocr_jobs). Backup + FK check; tested on a real 0.1.0 database (all data preserved).
- [x] EPUB: import, metadata (title/author/language/publisher), covers, reader (paginated/scrolled), TOC, chapter navigation, search, bookmarks, themes (auto/light/sepia/dark), font size, line spacing, progress + position restore, malformed/DRM/garbage handling.
- [x] PDF highlights (4 colors) with zoom-independent text anchors, edit/recolor/delete, navigation, persistence.
- [x] EPUB highlights (CFI ranges).
- [x] Highlight annotations and document notes (side panel).
- [x] Central Highlights page: search, filter by document/color/date, edit notes, delete (with undo), open at the passage.
- [x] OCR: manual start, local Tesseract worker, page-by-page storage as searchable text (marked OCR), progress, cancel, resume after restart, no duplicate jobs, bundled eng/fra/ara, install-from-file for other languages.
- [x] Reading statistics: active-time sessions (idle/background excluded, < 10 s ignored), pages read (PDF, ≥ 10 s per page), finished books, 30-day chart, most read, recent sessions.
- [x] Indexer stall watchdog (heartbeats + one automatic retry).
- [x] Fixed: PDFs with fewer than 3 pages crashed the reader (0.1.0 bug found while testing).

## Verified (automated driving of the real app, dev build and packaged installer)

Migration on a 0.1.0 database · EPUB fixtures (valid, minimal metadata, cover, multi-chapter, malformed, DRM, garbage) · EPUB progress/theme/bookmark persistence across restarts · OCR on scanned, mixed, multi-page, empty and corrupted PDFs · OCR cancel/resume, restart mid-job, duplicate requests, global + in-document search of OCR text · PDF highlight create/recolor/annotate/delete, zoom, restart · EPUB highlight + restart · document notes add/edit/delete · Highlights page search + open · statistics session recording · full 0.1.0 regression (import, duplicates, removal without deleting originals, PDF/DOCX/MD/TXT, search, tags, collections, favorites, missing files, security/CSP/IPC).

## Known limitations

- Theme fonts are limited to fonts installed with Windows (no font files are bundled or downloaded); custom CSS can use any installed font by name.
- Custom CSS cannot use images (`url()` is blocked by design); use the Background settings for local images.
- Scanlines and other app effects are intentionally not drawn over open documents.
- During one regression run (while other Shelf instances were running) a folder rescan waited on the file system for over two minutes; it did not reproduce in five further runs and the scanner was not changed in 0.3.0.

- PDF highlights must lie within a single page; scanned (OCR-only) pages have no selectable text, so they can be searched but not highlighted.
- In-document search on OCR text jumps to the page but cannot outline the words (no text positions are stored).
- EPUB "pages read" is not counted (pagination depends on window size); time and completion are.
- EPUB in-book search highlights each result as you step through; DOCX/Markdown/TXT have no highlighting yet.
- The installer is unsigned until a certificate is configured (SmartScreen warning on first run).

## Ideas / later

- [ ] Share/import themes with a preview image; theme scheduling (light by day, dark at night).

- [ ] Highlights in DOCX/Markdown/TXT.
- [ ] Linking notes between documents (knowledge features).
- [ ] RTF support.
- [ ] Updates on Linux: install the new .deb from Shelf (today Shelf only opens the download page).
- [ ] Sign the Windows installer: automatic updates are then protected by the signature, not only by the GitHub
  account and the SHA-512 in latest.yml.
- [ ] Search inside password-protected PDFs (would need the password or the extracted text to be kept).
