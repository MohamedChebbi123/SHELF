# Shelf — User Workflows

Reconstructed from source (`SHELF/`). There is **no authentication**: Shelf is a single-user local app; the only
"authorization" is the main process refusing IPC from untrusted origins (see [ARCHITECTURE.md](ARCHITECTURE.md)).

## 0. Application structure (navigation)

```
┌ Sidebar ───────────────┐ ┌ TopBar: tabs (drag to reorder/split), search, palette, window controls ┐
│ Search everything      │ │ main area: one of                                                       │
│ Library: All, Recently │ │   SplitView            (active tab is in a split)                       │
│  Opened, Favorites,    │ │   ReaderHost           (a document tab is active)                       │
│  Reading Now,          │ │   Settings / Highlights / Statistics / Appearance Studio (views)        │
│  Unavailable           │ │   LibraryView          (default)                                        │
│ Folders (tree)         │ └─────────────────────────────────────────────────────────────────────────┘
│ Collections, Tags      │  Overlays: CommandPalette, SearchOverlay, Dialogs, Toaster, DropOverlay,
│ Highlights, Statistics,│            PreviewBar (theme preview)
│ Settings               │
└────────────────────────┘
```
Routing is state, not URLs: `stores/tabs.ts` (`activeId`, `view`, `split`) chosen in `src/app/App.tsx`.

## 1. First launch

```mermaid
flowchart TD
  A[Launch Shelf.exe] --> B{Single-instance lock?}
  B -- no --> B2[Forward argv to running instance, quit]
  B -- yes --> C[applyPendingRestore if a restore is staged]
  C --> D[openDatabase: WAL, fold(), migrate with backup]
  D -- error --> D2[Error dialog 'Shelf could not start', quit]
  D --> E[Harden sessions, shelf:// protocol, register IPC, create window]
  E --> F[Renderer useBootstrap: settings, appearance, folders, tags, docs]
  F --> G{restoreTabs and saved session?}
  G -- yes --> H[Reopen tabs that still exist]
  G -- no --> I[Library view]
  H --> I
  I --> J[app:takeLaunchDocuments → open 'Open with' files in tabs]
  E --> K[after 1.5 s: rescan all or index pending, watchers, resume OCR]
```
An empty library shows "Bring your documents to Shelf" with **Add a folder** and **Open files**; dropping folders
anywhere also works. Language defaults to the system language when supported; OCR language defaults to fra/ara/eng
from the system locale.

## 2. Add a folder and get it indexed

1. User clicks **Add folder** (or Ctrl+Shift+O / drop a folder / Settings → Library). `folders:pick` shows a
   multi-select directory dialog; drops call `folders:add` with the path (`hooks/useDropImport.ts`).
2. `addFolder()` validates: exists, is a directory, not already added, not inside an existing root. Errors are
   toasts such as "This folder is already included through “X”."
3. Child roots and standalone files inside it are absorbed; scan is queued; a watcher starts (if auto-refresh).
4. Scan phase: `scan:progress` events update the sidebar status; documents appear in batches (`library:changed`).
5. Index phase: documents become searchable as each worker finishes; thumbnails/covers appear.
6. Failures stay visible: list/grid markers ("Unreadable", "No text", "Waiting") and the **Not searchable** filter.

```mermaid
sequenceDiagram
  participant R as Renderer
  participant M as Main (register.ts)
  participant L as LibraryScanner
  participant W as Indexer worker(s)
  R->>M: folders:add(path)
  M->>L: addFolder → enqueueScan
  L->>L: walk dirs (guarded fs) → upsert pending docs
  L-->>R: scan:progress / library:changed
  L->>L: reconcileMoved, importSidecars (if enabled)
  loop up to 3 in parallel
    L->>W: IndexJob {id, path, type}
    W-->>L: beat … IndexResult {pages, metadata, thumb, fingerprint}
    L->>L: store → doc_pages (+FTS triggers), documents
  end
  L-->>R: library:changed(documents)
```

**Edge cases**: unreadable subfolder → skipped, its known documents are *not* marked missing; folder root gone →
folder and all its docs `missing=1`; worker silent 20 s → restarted, job retried once, then "Indexing stalled
repeatedly…"; cancel terminates workers.

## 3. Open and read a document

1. Click/double-click in the library (or a search result, palette entry, bookmark, highlight). `openDoc()` in
   `src/lib/actions.ts` → `tabs.open(docId, opts)`; `docs:opened` sets `last_opened_at`.
2. `ReaderHost` picks the reader by type: PDF → `docs:pdfData`; EPUB → `docs:epubData`; DOCX/MD/TXT → `docs:content`.
   The main process resolves the file **by id**; if the file is gone it marks it missing and returns
   "This file is no longer available… You can relink it or remove it from the library."
3. The reader restores position from `progress:get` (or the tab's saved state), applies reading appearance.
4. While reading: `progress:save` (debounced, fire-and-forget) and `stats:session` updates; Ctrl+D bookmarks;
   Ctrl+F find in document; Ctrl +/−/0 zoom; side panel (outline/TOC, bookmarks, highlights, notes, details).
5. Error states: password-protected PDF, invalid PDF, corrupted DOCX ("…not a valid .docx file"), empty file,
   > 1 GB PDF/EPUB, > 64 MB text — each shown in the reader with **Try again** / **Open with default app**.

## 4. Split view
Ctrl+\\ (or toolbar / context menu "Open in split view" / drag a tab onto the left or right half) → `openSplit()` /
`placeInSplit()`. The empty side shows a picker (open tabs, recent documents, library search). Divider drag
(double-click = 50/50, arrows when focused), swap, close one side (tab stays open), Ctrl+\\ again closes. Split state
is saved in the session.

## 5. Search

```mermaid
flowchart LR
  Q[Ctrl+F / Ctrl+Shift+F / sidebar] --> O[SearchOverlay]
  O -->|debounced| S[search:query q,types,folderId,tagIds]
  S --> P[parseFieldFilters → parseTerms → name LIKE + FTS5 + cross-page]
  P --> H{hits?}
  H -- yes --> L[Result list with snippets, page, OCR flag]
  H -- no --> SUG[suggestion: 'Did you mean …' → click reruns]
  L -->|Enter / click| T[Open tab with intent {search, page}]
  T --> R[Reader jumps to page, runs in-document find]
  R -->|← Results or Ctrl+Shift+F| O
```
Validation: query ≤ 500 chars, ≤ 12 terms; FTS syntax characters are stripped; an FTS error returns
`error: 'Search expression could not be processed.'` instead of throwing. Recent searches are kept (≤ 12).

## 6. Highlight, annotate, export
1. Select text in a PDF (single page) or EPUB → `HighlightToolbar` → pick a color → `highlights:add` with a PDF
   anchor JSON or EPUB CFI range. Multi-page PDF selection → toast "Highlights are limited to one page…".
2. Click a highlight to recolor, annotate or delete; navigate with next/previous.
3. Highlights page: filter by text, document, color, date; edit notes; delete with undo; open at passage.
4. Export: `highlights:export` → save dialog (Markdown or text) → file written; "There is nothing to export." if empty.

## 7. OCR a scanned PDF
1. Open a PDF whose pages have no text → `OcrBanner` offers recognition (language from settings, changeable).
2. `ocr:start` validates: PDF, not missing, indexed (else "Wait until the document has been indexed…"), language
   installed. Returns the existing job if one is queued/running.
3. Worker recognizes page by page; `ocr:progress` events update the banner; text is searchable immediately.
4. Cancel → job `cancelled`, recognized pages kept; quitting leaves the job resumable; failure shows the error.
5. Other languages: Settings → OCR → **Install language file…** (`.traineddata` or `.gz`).

## 8. Organize: tags, collections, favorites, metadata
- Tags/collections from context menus (`DocumentMenu.tsx`), sidebar (+, right-click rename/recolor/delete), drag
  documents onto sidebar items, Settings → Tags. Names: 1–120 chars, unique case-insensitively.
- Metadata: Details → edit fields → `docs:setMetadata`; blank restores file value. Multi-select → selection bar →
  **Edit details** (0.7.0) → only changed fields applied; optional "write to files".
- **Write to file**: Details → Write to file → confirmation listing exactly what changes → `docs:writeMetadataToFile`
  → verify → swap → re-index. On failure: `MetadataWriteError` message; file unchanged.

## 9. Missing and moved files
- File deleted/moved outside library roots → document shown under **Unavailable** → context menu **Relink file…**
  (same type required, path not already in library) or **Remove from library…**.
- File moved/renamed *within* library roots → recognized automatically on the next scan (0.7.0).

## 10. Sidecar tag files
Settings → Library → folder → **Tag file** toggle, or folder context menu. Enabling imports existing Shelf sidecars
(only for documents with no Shelf data), then writes one `.shelf.json` per directory. Returns
`{imported, written, failed}`; disabling leaves files in place.

## 11. Backup and restore
- **Back up…** → save dialog (default `Documents/Shelf backup YYYY-MM-DD.shelfbackup`) → zip written via
  `.partial` then rename → summary toast.
- **Restore…** → open dialog → validation (not a backup / damaged / newer version errors) → staged → confirmation
  showing date, version, counts → **Restore and restart** → app relaunches → swap before DB open → toast
  "Backup restored." Cancel removes the staged copy.

```mermaid
flowchart TD
  A[Restore…] --> B[Pick .shelfbackup]
  B --> C{zip + manifest + shelf.db valid?}
  C -- no --> E[Error toast; nothing changed]
  C -- yes --> D[Stage in userData/restore-pending, quick_check]
  D --> F{User confirms?}
  F -- no --> G[cancelPendingRestore]
  F -- yes --> H[relaunch]
  H --> I[applyPendingRestore: keep shelf.db.before-restore.bak, swap DB, replace thumbnails, merge backgrounds]
  I --> J[openDatabase → migrate if older schema]
```

## 12. Appearance
Appearance Studio (sidebar/Settings/palette) → gallery (click = preview with Apply/Cancel bar) → edit tokens live →
backgrounds → profiles (export/import JSON) → Custom CSS (validated on every change; invalid CSS cannot be saved;
broken UI is auto-reverted). Recovery: Ctrl+Alt+Shift+R or launch with `--safe-mode`.

## 13. Settings and maintenance
Changing a setting calls `settings:set` (strict zod patch). Toggling auto-refresh starts/stops watchers immediately.
Language change re-renders the UI (`TooltipProvider key={language}`) and updates main-process dialogs.
Destructive actions (remove documents/folder, delete tag/note, reset progress/settings, clear stats) go through
`useUi.askConfirm` dialogs.

## Keyboard shortcuts (from `src/hooks/useShortcuts.ts`)
F11 full screen · Esc leave focus mode · Ctrl+Tab / Ctrl+Shift+Tab cycle tabs · Ctrl+W close tab · Ctrl+Shift+T reopen ·
Ctrl+K / Ctrl+P palette · Ctrl+F find (reader) or search (library) · Ctrl+Shift+F search · Ctrl+1…9 tab N ·
Ctrl+\\ split · Ctrl+O open files · Ctrl+Shift+O add folder · Ctrl+B favorite · Ctrl+D bookmark · Ctrl+A select all ·
Ctrl+= / Ctrl+− / Ctrl+0 zoom · Ctrl+, settings · Ctrl+Alt+Shift+R disable custom CSS · F12 DevTools (dev builds only).
