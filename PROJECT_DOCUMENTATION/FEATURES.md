# Shelf — Feature Inventory

Status legend: **✅ Implemented** (verified in source) · **🟡 Partial** · **📋 Planned** (in TODO/CHANGELOG ideas only) ·
**⚪ Unused**. "0.7.0" marks features new in the unreleased 0.7.0 (branch `release/0.7.0`).
Paths are relative to `SHELF/`. IPC channel details: [API_REFERENCE.md](API_REFERENCE.md). Tables: [DATABASE.md](DATABASE.md).

Summary: **35 user-facing features implemented** (sections A–F), plus developer tooling (G). **2** have partial
aspects (C5 find highlighting in flow documents; C8 highlights limited to PDF/EPUB). **6** planned items, 0
deprecated. Wholly new in the unreleased 0.7.0: A3 (moved files) and B5 (field operators); 0.7.0 also extends
A2, A5, A8, A9, B2 and C3.

---

## A. Library

### A1. Library folders — ✅
- **Users**: add folders (button, Ctrl+Shift+O, drag a folder onto the window, Settings → Library), remove, refresh,
  open in Explorer, browse subfolders in the sidebar tree.
- **How**: `services/library.ts` `addFolder()` normalizes the path, refuses duplicates and folders already inside
  a root, and **absorbs** existing child roots (re-parents their documents) and standalone files inside the new
  root. Then it queues a scan and starts a watcher. `removeFolder()` deletes only DB rows (cascade) and thumbnails.
  Subfolder navigation is derived from `documents.rel_dir` (`folderTree`, `folderChildren`), with no disk access.
- **UI**: `components/sidebar/Sidebar.tsx`, `FolderTree.tsx`, `components/library/FolderTile.tsx`, `SettingsView.tsx`.
- **IPC**: `folders:list|pick|add|remove|refresh|refreshAll|tree|children|open`.
- **Limits**: symlinks are never followed; dot-folders and `node_modules`, `$recycle.bin`, `system volume information`,
  `__pycache__`, `.git`, `.svn` are skipped. Office lock files (`~$…`) are ignored.

### A2. Scanning, incremental indexing, watching — ✅
- **How**: `LibraryScanner` (singleton `scanner`) runs a queue: per folder, an iterative directory walk through a
  **guarded FS** (`services/fsGuard.ts`: every call has a 15 s timeout; a probe detects a blocked libuv pool and
  switches to synchronous calls for 60 s). New/changed files (size or mtime differ) are upserted in batches of 100
  with `index_status='pending'`. Vanished files get `missing=1` unless their directory was unreadable. Then
  `indexPending()` dispatches pending documents (recently opened first, then smallest) to **up to
  `min(3, cores−1)` worker threads** (0.7.0; previously one), each with a 20 s heartbeat stall watchdog (one retry)
  and a 10 min cap. Results are stored in `doc_pages` (FTS triggers keep `fts_pages` in sync).
- **Watching**: `fs.watch(recursive)` per root when Settings → "Automatic folder refresh" is on; debounced 4 s
  rescans; Windows access-time "change" events are filtered by comparing size/mtime.
- **At startup** (1.5 s after window): full rescan if auto-refresh, otherwise only pending indexing.
- **Diagnostics**: a scan with no progress for 30 s writes `logs/diagnostics.log` (`electron/main/diagnostics.ts`).
- **UI**: `components/sidebar/LibraryStatus.tsx` (progress), cancel via `scan:cancel`.
- **Limits**: 300 MB per file for indexing; text capped at 6,000,000 characters (`truncated` warning).

### A3. Moved / renamed file detection — ✅ (0.7.0)
- After each folder scan `reconcileMoved()` (`services/moved.ts`) matches newly found, never-indexed files to old
  entries whose files are gone: same type and size, and same **fingerprint** (`services/fingerprint.ts`) or, for
  entries without one, the same mtime. Exactly one match → the old entry takes the new path (keeps tags, notes,
  highlights, progress, index); several → nothing merged.
- **Limits**: only within library folders; works whether the move happened while Shelf ran or was closed.

### A4. Standalone files and "Open with Shelf" — ✅
- Open files dialog (Ctrl+O), drop files on the window, or OS "Open with" / double-click (file associations in
  `package.json` → `build`). `electron/main/openFiles.ts` parses argv (paths or `file://` URLs), `addFiles()` upserts,
  and IDs are delivered via `app:takeLaunchDocuments` (startup) or `app:openDocuments` (second instance; single-instance lock).

### A5. Library views, sorting, filtering — ✅
- Navs: All Documents, Recently Opened, Favorites, Reading Now (0.5%–98.5% progress), Unavailable (missing),
  plus per-folder, per-tag, per-collection views. Grid (thumbnails/covers) and list (virtualized) views.
- Sort keys (`SORT_KEYS`): name A–Z/Z–A, added, opened, modified, size, **author, year (0.7.0)**. Name sorting is
  accent-insensitive via the SQL function `fold()` (0.7.0, registered in `db/database.ts`).
- Filters: file type, tags (all selected), favorites only, **not searchable** (0.5.1), **author, language, decade (0.7.0,
  `docs:facets`)**, name filter (matches name, title, author).
- **Code**: `services/documents.ts` `queryDocuments()`, `getFacets()`; `components/library/LibraryView.tsx`,
  `GridView.tsx`, `ListView.tsx`, `SearchBadge.tsx`; `stores/library.ts`.

### A6. "Not searchable" markers — ✅ (0.5.1)
- Badges "No text", "Unreadable", "Waiting" on documents without searchable text; the rule matches the SQL filter
  (tested in `tests/search-state.test.ts`).

### A7. Favorites, tags, collections — ✅
- Favorites (Ctrl+B), colored tags (create/rename/recolor/delete, assign many), collections (create/rename/delete,
  add/remove documents, drag documents onto a sidebar tag/collection). `services/organize.ts`.

### A8. Document details and metadata editing — ✅
- Details dialog (`components/dialogs/DetailsDialog.tsx`) shows file info, index state, text/OCR page counts, tags,
  collections, progress, and editable **title, author, publisher, year, language, description**. Edits go to
  `user_*` columns; empty value restores the file's value. Edited titles/authors are used by filters and search.
- **Bulk edit (0.7.0)**: `BulkMetadataDialog.tsx` from the selection bar (`BulkBar.tsx`) edits author, publisher,
  year, language for many documents (`docs:setMetadataMany`), optionally writing them into files.
- Metadata read from files: PDF Title/Author/Subject (placeholders like "Administrator" ignored, `indexer/meta.ts`);
  EPUB OPF (title, creator, language, publisher, date, description); DOCX `docProps/core.xml`; Markdown first `# heading`.

### A9. Write metadata to file — ✅ (0.6.0; XMP + bulk in 0.7.0)
- `services/fileMetadata.ts`. Fields per type (`FILE_WRITABLE_FIELDS`): **EPUB** all six; **PDF** title, author,
  description (Subject) + XMP; **DOCX** title, author, language, description.
- PDF: **incremental update** appended (new Info dict, new XMP stream copy, xref section); original bytes untouched.
  EPUB: only the OPF changes (mimetype stays first, uncompressed). DOCX: only `docProps/core.xml`.
- The new file is built in memory, re-read and verified (`verifyWritten`), written beside the original, then renamed
  over it. Encrypted PDFs, DRM EPUBs, files > 300 MB, and PDFs whose XMP cannot be safely located are refused.

### A10. `.shelf.json` sidecar files — ✅ (0.5.0)
- Per folder opt-in (`folders.sidecar`). `services/sidecar.ts` writes `{format:"shelf-sidecar",version:1,documents:{name:{tags,favorite,title,author,publisher,year,language,description,notes}}}`
  per directory, debounced 1.5 s after changes and flushed on quit. Imported only for documents with no Shelf data.
  A `.shelf.json` not written by Shelf ("foreign") is never read, rewritten or deleted. Atomic write via temp + rename.

### A11. Relink, re-index, remove — ✅
- Relink a missing document to a same-type file (`docs:relink`); re-index one/all; rebuild FTS (`search:rebuild`);
  remove documents (DB only; originals untouched).

## B. Search

### B1. Full-text search — ✅
- `services/search.ts` `search()`: (1) name/title/author `LIKE` match for every term, (2) FTS5 match with all terms
  on one page (best page per document, BM25), (3) terms spread across pages of the same document, (4) merge, filter
  (type, folder, tags), rank name matches first. Snippets use `\u0002…\u0003` markers rendered safely by `Snippet`.
- Syntax: `"phrases"`, implicit prefix on the last term, AND/OR/NOT/NEAR words are dropped, max 12 terms.
- Tokenizer `unicode61 remove_diacritics 2` with prefix indexes 2 and 3 → accent- and case-insensitive.
- **UI**: `components/search/SearchOverlay.tsx` (Ctrl+F outside reader / Ctrl+Shift+F) with type/folder/tag
  filters, recent searches (`settings.recentSearches`), "← Results" button to return (0.5.0).

### B2. Word forms — ✅ (EN/FR 0.6.0; ES/IT/DE 0.7.0)
- `services/wordForms.ts` light stemmers (`stemEn`, `stemFr`, `stemEs`, `stemIt`, `stemDe`), inflection only.
  Variants are looked up in the existing index via a temp `fts5vocab` table; up to 24 forms ORed in. ES/IT/DE are
  enabled only when a document language or the UI language matches (cached 30 s).

### B3. Spelling suggestion ("Did you mean") — ✅ (0.6.0)
- When nothing is found, each single-word term is replaced by the closest index word with the same first letter
  within an allowed edit distance (`allowedTypos`, `editDistance`).

### B4. French elision and Arabic clitics — ✅
- `l'école` → `école` (`stripElision`). Arabic words expand to article/preposition-prefixed variants (`arabicVariants`).

### B5. Field operators — ✅ (0.7.0)
- `author:`, `year:N` / `year:A-B`, `lang:` and localized aliases (`auteur:`, `année:`, `langue:`, `autor:`, `año:`,
  `idioma:`, `autore:`, `anno:`, `lingua:`, `jahr:`, `sprache:`). Alone, they list all matching documents.

### B6. Command palette — ✅
- `components/search/CommandPalette.tsx` (Ctrl+K / Ctrl+P): commands (add folder, open, refresh, views, themes,
  light/dark, split view, reopen closed tab, full screen, new tag/collection…) and document/tag/collection jump.

## C. Reading

### C1. Tabs and session restore — ✅
- `stores/tabs.ts`: open in new/current tab, background tabs, close/close others/close right, reopen closed
  (Ctrl+Shift+T), cycle (Ctrl+Tab), Ctrl+1…9, drag to reorder (0.3.1). Session (`tabs`, `activeTabId`, `split`) is
  persisted through `session:set` and restored when "Restore tabs on launch" is on.

### C2. Split view — ✅ (0.3.1)
- Two tabs side by side (`SplitView.tsx`): Ctrl+\\, toolbar, context menus, palette, or drop a tab on a half
  (`TabDropZones`). Resizable divider (20–80 %), swap, close side, empty side shows a picker. Focused side receives
  shortcuts and counts reading time.

### C3. PDF reader — ✅
- `PdfReader.tsx` + `PdfPage.tsx` (pdf.js, `enableXfa:false`): continuous or single page, zoom/fit width/fit page/
  actual, page input, outline, text layer selection, in-document find (FindBar), **link annotations (0.7.0)**:
  internal destinations jump, web/mail links go through the confirmation. Canvases released when pages leave view.
  OCR text can be searched in-document (jumps to page, no word outlines). Page tone (original/warm/dark) and canvas color.

### C4. EPUB reader — ✅
- `EpubReader.tsx` (epub.js, `allowScriptedContent:false`): paginated or scrolled, TOC, CFI positions, themes,
  fonts, spacing, RTL books, in-book search, highlights via CFI ranges. `epubLeakFix.ts` patches two epub.js
  listener leaks without modifying the package.

### C5. Flow reader (DOCX, Markdown, TXT) — ✅
- `FlowReader.tsx`: DOCX laid out as pages by docx-preview in the renderer (`docxRender.ts`: document fonts,
  colours, alignment, spacing, table borders and shading, numbering, headers/footers, footnotes; bytes from
  `docs:docxData`). Its HTML is sanitized with DOMPurify keeping styles; its stylesheet is re-parsed by the browser and
  rebuilt from safe declarations, every selector confined to `.shelf-docx` (`src/lib/docxStyle.ts`), and the container
  clips what it paints. Heading styles become `role="heading"` paragraphs for the outline. If docx-preview fails, the
  mammoth HTML (main process) is shown instead. Zoom scales the pages; only the reading theme applies to them.
  Markdown from `marked` (GFM) is sanitized with DOMPurify; relative Markdown images are rewritten to `shelf://asset/<docId>/<path>` (confined to the document's
  folder; remote images never load). Text decoding: UTF-8 (BOM or not), UTF-16 LE/BE (BOM), Windows-1252 fallback.
  Font size, width, line height, reading theme, find bar, bookmarks at scroll fraction.
- **🟡 Partial**: find in DOCX/MD/TXT has no in-text match highlighting (TODO.md "Known limitations").
- **0.10.0**: also shows the converted formats — web pages (`.html/.htm/.xhtml`, pictures next to the page through
  `shelf://asset`), ODT, RTF, FB2, Kindle without DRM (`.mobi/.azw3/.azw`), CSV/TSV, XLSX (one heading per sheet,
  5,000 rows shown) and PPTX (one section per slide, speaker notes; the reader shows positioned slides from `formats/pptxSlides.ts`, falling back to these sections). Converters: `electron/main/formats/*`
  (`convertFile`), shared by the indexer worker and `services/content.ts`.

### C5b. Picture reader (pictures, comics) — ✅ (0.10.0)
- `ImageReader.tsx`: `.jpg/.png/.gif/.webp/.bmp/.tif` (multi-page TIFF decoded with utif2 and sent as PNG) and
  `.cbz` comics (pages in natural name order, metadata from `ComicInfo.xml`). Fit to window, zoom, arrow keys,
  Home/End. IPC `docs:images` / `docs:image`.
- Folder scans skip web pages, CSV files and pictures unless they are turned on in Settings → Library
  (`scanOptionalTypes`); opening or dropping them always works.

### C6. Reading appearance — ✅ (0.3.0)
- Reader theme independent of app theme (follow/light/sepia/dark), reader font (theme/book/sans/serif/mono),
  paragraph spacing, alignment; settings in Appearance Studio → Reader (`readerAppearance.ts`).

### C7. Reading progress and bookmarks — ✅
- Progress saved continuously via fire-and-forget `progress:save` (page, scroll, percent, EPUB location) when
  "Remember reading position" is on (`useProgressSaver.ts`). Bookmarks (Ctrl+D) with rename/delete in the side panel.

### C8. Highlights and notes — ✅ (PDF/EPUB only)
- Four colors (yellow, blue, green, pink), notes on highlights, recolor/delete, next/previous navigation
  (`HighlightToolbar.tsx`, `SidePanel.tsx`, `useHighlights.ts`). PDF anchors = character offsets in the page text
  plus quote and context (`pdfAnchors.ts`) → survive zoom and re-indexing. Per-document notes (free text).
- **Highlights page** (`components/highlights/HighlightsView.tsx`): search, filter by document, color, date; edit
  notes; delete with undo; open at passage.
- **🟡 Partial**: no highlights in DOCX/Markdown/TXT; OCR-only pages cannot be highlighted. Since 0.8.0 a PDF
  highlight can span up to 50 pages (`PdfAnchor.parts`, one anchor per page).

### C9. Export highlights and notes — ✅ (0.4.0)
- `highlights:export` writes Markdown (`services/exportNotes.ts` `highlightsToMarkdown`) following the Highlights
  page filters, grouped by document in reading order, optionally with document notes.

### C10. Reading statistics — ✅ (0.2.0)
- `useReadingSession.ts`: 5 s ticks, idle after 90 s without input, sessions split after 5 min gaps, sessions
  < 10 s ignored, a PDF page counts as read after 10 s, flush every 30 s. `services/stats.ts`: totals, 30-day chart,
  streak (days with ≥ 1 min), top 8 documents, last 12 sessions, completed at ≥ 98 %. EPUB "pages read" not counted.
  UI `components/stats/StatsView.tsx`; "Clear" resets sessions and completion dates.

### C11. External links — ✅
- `services/links.ts`: only `http`, `https`, `mailto`; control characters, >2048 chars, `javascript:`/`file:`/app
  protocols rejected; confirmation dialog shows the full punycode address and warns about embedded credentials;
  "Do not ask again" toggles `confirmExternalLinks`. One prompt at a time.

### C12. Focus / full screen — ✅
- F11 toggles full screen and hides sidebar/top bar (focus mode); Esc exits.

## D. OCR — ✅ (0.2.0)
- Manual start from the PDF reader banner (`OcrBanner.tsx`) for PDFs with pages lacking native text, and (0.10.0)
  from the picture reader for pictures (`OcrStart.source: 'image'`).
  `services/ocr.ts` runs **one job at a time** in `ocr/worker.ts` (pdf.js render ~200 dpi, max side 3400 px →
  tesseract.js LSTM). Each recognized page is stored immediately (`source='ocr'`), so jobs resume after restart;
  cancel; no duplicate jobs. Bundled languages: eng, fra, ara; others installed from a local `.traineddata(.gz)` file
  (≤ 200 MB, never downloaded). Language combos up to 4 (`eng+fra`). OCR text is discarded if the file changes.
- Default OCR language on first run follows the system language (fra/ara/eng).

## E. Settings, data and portability

### E1. Settings — ✅
- `components/settings/SettingsView.tsx` sections: Language, Appearance, Library (default view/sort, auto refresh,
  restore tabs, remember position, folders with "Tag file" toggle), Reader (ask before opening links), Tags, OCR,
  Backup, Storage (DB path, sizes, refresh, rebuild index, re-index all, clear recent, reset progress, reset
  settings), Keyboard shortcuts, About. Stored as one JSON row (`settings.key='settings'`), validated by
  `settingsPatchSchema`; invalid stored fields are dropped individually.

### E2. Backup and restore — ✅ (0.4.0)
- `services/backup.ts`. Backup = zip `.shelfbackup` with `manifest.json`, a `VACUUM INTO` snapshot of `shelf.db`,
  `thumbnails/*`, `backgrounds/*` (documents never included). Restore validates (manifest, format, schema version,
  `quick_check`), stages to `<userData>/restore-pending`, asks for confirmation, relaunches, and swaps the DB before it
  is opened (`applyPendingRestore`), keeping `shelf.db.before-restore.bak`.

### E3. Interface languages — ✅ (0.5.0)
- en, fr, es, it, de; "System language" default. `shared/i18n/index.ts` (`t`, `plural`, `getLocale`), shared by main
  and renderer; dates/numbers follow the locale. Documents are never translated.

### E4. Storage maintenance — ✅
- Stats (`app:stats`), reset progress, clear recent history, rebuild FTS, re-index all.

## F. Appearance Studio — ✅ (0.3.0)
- `components/appearance/*`, `src/themes/*`, `services/appearance.ts`, `shared/appearance.ts`.
- 11 presets: Classic (light/dark, 6 accents), Frutiger Aero, Windows XP, Anime Nights, Sakura, Y2K Chrome, Dark
  Academia, Nordic, Retro Terminal, Cozy Library, OLED Midnight.
- Preview-before-apply, live token editing (colors, typography, layout, effects) with per-token/category/theme
  reset, contrast warnings (`engine/contrast.ts`), backgrounds (theme art, solid, 8 gradients, local image PNG/JPEG/WebP
  ≤ 12 MB copied into `backgrounds/`), profiles (save/duplicate/rename/delete/export/import `shelf-theme` JSON, sanitized).
- **Custom CSS** editor with validation (`engine/css-guard.ts`): no `url()`/`image-set()`/`@import`/`@font-face`/
  `@namespace`, no `javascript:`/`expression()`, no escapes or markup, ≤ size limit, no hiding root/app/dialogs.
  Health check reverts CSS that breaks the UI (`interfaceHealthy`); Ctrl+Alt+Shift+R and `--safe-mode` disable it.

## G. Developer tooling (not user features) — ✅
- `scripts/drive.mjs` Playwright E2E driver; sample-data generators (`make-sample-library.mjs`, `make-test-epubs.mjs`,
  `make-test-pdfs.mjs`); `make-icon.mjs`; `third-party-notices.mjs`. Test hooks: `SHELF_USER_DATA`,
  `SHELF_TEST_STALL_ONCE`, `SHELF_TEST_FS_STALL`.

---

## Planned, not implemented (from `SHELF/TODO.md` "Ideas / later")

| Item | Notes |
|---|---|
| 📋 Theme sharing with preview image; theme scheduling (light by day) | Ideas list |
| 📋 Highlights in DOCX/Markdown/TXT | Ideas list |
| 📋 Linking notes between documents | Ideas list |
| 📋 RTF support | Ideas list |
| 📋 Password prompt for protected PDFs | Ideas list |
| 📋 Code-signed Windows installer | Workflow ready (0.7.0); needs a certificate and secrets |

"Export highlights and notes (Markdown)" is still listed under Ideas in TODO.md but is **implemented** (0.4.0, C9).

## Not supported by design (README "Known limitations")
Password-protected PDFs, DRM EPUBs, `.doc`, `.rtf`; macOS builds; network features of any kind.
