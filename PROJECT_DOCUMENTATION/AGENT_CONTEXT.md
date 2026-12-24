# Shelf — Agent Context

> Read this first. It is the condensed, verified context for working on this repository. Details live in the
> other files of `PROJECT_DOCUMENTATION/` (index at the end). Investigated on 2026-12-03; updated the same day after
> the 0.7.0 work was committed on branch `release/0.7.0` — see "Current state".

## What it is

**Shelf** is a desktop application (Electron + React + SQLite) that turns folders of documents into one private,
searchable library and reader. Formats: **PDF, EPUB, DOCX, Markdown, TXT**, and since 0.10.0 web pages, ODT, RTF,
FB2, Kindle (MOBI/AZW3 without DRM), CSV/TSV, XLSX, PPTX, pictures and CBZ comics. It runs fully offline: no account, no
cloud, no telemetry, and it blocks every non-local network request itself (the one exception: the opt-in update
check, 0.9.0, in its own sessions). It never moves, renames or deletes the
user's files; it writes into user folders only for two opt-in features (`.shelf.json` tag files, "Write to file").

- Repository: `https://github.com/MohamedChebbi123/SHELF` (MIT). Author: Mohamed Chebbi.
- Platforms: Windows 10/11 x64 (NSIS installer, primary), Linux x64 (`.deb`; since 0.11.0 also a self-updating
  AppImage and an `.rpm`).
- The app lives in **`SHELF/`**; the repo root holds README, CONTRIBUTING, SECURITY, LICENSE, `.github/`.

## Feature set (all implemented unless noted)

Library of folders (recursive scan, watcher, moved/renamed-file detection) · standalone files · grid/list views,
sort (8 keys), filter (type, tag, folder, author, language, decade, favorites, "not searchable") · favorites, tags,
collections · full-text search (SQLite FTS5) with word forms (EN/FR always; ES/IT/DE conditional), French elision,
Arabic clitics, spelling suggestions, `author:`/`year:`/`lang:` operators · readers for PDF (pdf.js), EPUB (epub.js),
DOCX (docx-preview pages with scoped, sanitized styles; mammoth for indexing and as fallback), Markdown (marked → DOMPurify), TXT (UTF-8/16/1252), the 0.10.0 formats
(`electron/main/formats/*` → HTML in FlowReader; pictures and comics in ImageReader) · tabs (restored, reorderable),
split view · highlights (PDF/EPUB, 4 colors) and notes, Highlights page, Markdown export · bookmarks, reading
progress, reading statistics (active time only) · offline OCR (Tesseract, eng/fra/ara bundled) for scanned PDFs ·
metadata editing (single + bulk) and **Write to file** (PDF incremental update incl. XMP, EPUB OPF, DOCX core.xml) ·
`.shelf.json` sidecars · backup/restore (`.shelfbackup`) · 5 UI languages (en/fr/es/it/de) · Appearance Studio
(11 themes, token editing, backgrounds, profiles, guarded custom CSS, safe mode) · "Open with Shelf" OS integration ·
command palette. Full inventory: [FEATURES.md](FEATURES.md).

## Architecture in one picture

```
Renderer (React 19, Zustand, Tailwind 4, Radix)  sandboxed, contextIsolation, no Node, strict CSP, shelf://app
   │ window.shelf.invoke/send/on  — preload whitelist (shared/ipc.ts INVOKE/SEND/EVENT_CHANNELS)
   ▼
Main process (electron/main)  ipc/register.ts: sender-origin check + zod validation for every channel
   ├─ services/*   library scanner, documents, search, organize, annotations, sidecar, backup, fileMetadata, ocr…
   ├─ db/          better-sqlite3, WAL, numbered migrations (8), PRAGMA user_version
   ├─ worker thread pool: indexer/worker.ts (≤3 workers; text, metadata, thumbnails, fingerprint)
   └─ worker thread:      ocr/worker.ts (one job at a time; pdf.js render + tesseract.js)
Data: <userData>/shelf.db, thumbnails/, backgrounds/, tessdata/, logs/diagnostics.log
      (%APPDATA%\Shelf on Windows, ~/.config/Shelf on Linux; override with SHELF_USER_DATA)
```

Main → renderer events: `scan:progress`, `library:changed` (scoped, coalesced 700 ms), `app:toast`, `ocr:progress`,
`app:fullscreen`, `app:openDocuments`. Details: [ARCHITECTURE.md](ARCHITECTURE.md).

## Key files

| Path (under `SHELF/`) | Why it matters |
|---|---|
| `electron/main/index.ts` | Startup order, window, security hardening, `shelf://` protocol (`app`, `thumb`, `asset`, `bg`) |
| `shared/ipc.ts` | **The IPC contract** (types + channel whitelists). Add a channel here *and* in `register.ts` |
| `electron/main/ipc/register.ts` | Every handler, zod schemas, `notifyChanged` and sidecar dirty-marking |
| `electron/main/db/migrations.ts` | Schema. Append-only array; never edit an existing migration |
| `electron/main/services/library.ts` | Folder CRUD, `LibraryScanner` (scan → index queue → worker slots, watchdogs), watchers |
| `electron/main/services/search.ts` + `wordForms.ts` | Search pipeline, stemming, suggestions, field operators |
| `electron/main/services/fileMetadata.ts` | The only code that changes user documents (Write to file) |
| `electron/main/formats/` | 0.10.0 converters (`convertFile` → `Converted`: HTML, search pages, metadata, cover), used by the indexer worker and `content.ts`; `images.ts` for pictures/comics |
| `shared/types.ts` | All shared types, `DEFAULT_SETTINGS`, `SORT_KEYS`, `METADATA_FIELDS`, `FILE_WRITABLE_FIELDS` |
| `shared/i18n/` | English-text-as-key translation; `fr.ts`/`fr-ui.ts`, `es.ts`, `it.ts`, `de.ts` |
| `src/app/App.tsx`, `src/hooks/useBootstrap.ts` | Renderer shell and startup/event wiring |
| `src/stores/*.ts` | Zustand stores: `app`, `library`, `tabs`, `ui`, `appearance` |
| `src/components/reader/*` | PdfReader/PdfPage, EpubReader, FlowReader, SplitView, SidePanel, reading-session hooks |
| `src/themes/engine/css-guard.ts` | Security validator for custom CSS |

## Conventions and decisions (follow these)

- **Local-first is a hard rule**: no network access, accounts, telemetry, remote fonts/images (CONTRIBUTING.md).
  Sole exception: `services/updater.ts` (off by default; GitHub releases only; sessions `shelf-updates` and
  electron-updater's). Never route anything else through it.
- **Never touch user files** except via the opt-in sidecar and Write-to-file paths. Removing from Shelf only deletes DB rows.
- Renderer gets **no Node access**; every capability is a validated IPC channel. Documents are resolved **by id**, never by renderer path (exception: `folders:add` / `docs:addFiles` accept absolute paths from drag-and-drop, and only paths the preload granted when the file was dropped: `electron/main/pathGrants.ts`).
- User edits live in `user_*` columns; effective value = `COALESCE(user_x, x)`. Re-indexing never overwrites edits.
- Main-process error messages are **English sentences ending with a period** and are passed through `t()`; zod
  messages that do not end with "." are replaced by a generic "Invalid request" message.
- i18n: `t('English text', {placeholders})`; missing translations fall back to English. Add strings to all four dictionaries.
- Schema change = new entry at the end of `MIGRATIONS` + a data-preserving test in `tests/database.test.ts`.
- Strict TypeScript and ESLint (`npm run lint`, after `npm run lint:install`; the linter lives in `tools/lint/`
  because typescript-eslint does not support TypeScript 7). Small focused changes; user-facing errors say what to do next.
- New interface texts must be in every dictionary: `tests/i18n-keys.test.ts` fails otherwise.
- Git commits in this repository must **not** carry a `Co-Authored-By: Claude` trailer (owner's preference).

## Run and test

```bash
cd SHELF
npm ci              # install scripts are disabled by .npmrc (prebuilt native modules)
npm run dev         # electron-vite dev with HMR; F12 = DevTools (dev only)
npm run typecheck   # tsc for main (tsconfig.node.json) and renderer (tsconfig.web.json)
npm test            # node --test with tests/support/register.mjs (electron stub + path aliases)
npm run lint        # ESLint, zero warnings (run npm run lint:install once)
npm run build       # → out/
npm run dist        # Windows NSIS installer → release/ ; dist:linux → .deb, .AppImage, .rpm (Linux only)
node scripts/drive.mjs steps.txt --fresh   # Playwright E2E driver against the built app
```

Verified 2026-12-03: `npm test` **120/120 pass** (78 before the 0.7.0 fixes); `npm run typecheck` and
`npm run lint` **clean**. The scanner was stress-tested in Electron (SECURITY_AND_QUALITY.md §5); dist was not run.

## Current state

- Released tags: v0.3.1 → **v0.6.0** (HEAD commit `0c3fade`, 2026-12-03). 16 commits total.
- Branch `release/0.7.0` (committed locally, not pushed or tagged): the whole **0.7.0** feature set (`package.json`
  says 0.7.0; CHANGELOG has a 0.7.0 section): author/language/year filters & sorts, search operators, bulk metadata edit
  (`BulkMetadataDialog.tsx`), ES/IT/DE word forms, PDF link annotations, moved-file detection
  (`services/moved.ts`, `services/fingerprint.ts`, migration 6), parallel indexing (≤3 workers), XMP writing,
  accent-insensitive sorting (`fold()` SQL function), code-signing support in `release.yml`; then bugs B1–B6 and
  security findings S1–S2 fixed, "Remove from library" made permanent (`excluded_paths`, migration 7), fingerprint
  backfill in the background, scanner race fixes, ESLint, an Ubuntu CI job.
- Open items (SHELF/TODO.md): intermittent indexing stall (seen once, not reproduced in stress runs), unsigned
  installer, some indexing error texts not translated.

## Known issues / constraints (details: [SECURITY_AND_QUALITY.md](SECURITY_AND_QUALITY.md))

- New format = a converter in `formats/` returning `Converted`, an entry in `SUPPORTED_EXT` (shared/types.ts), the
  type in `DocType` (needs a migration: the `documents.type` CHECK lists the types), a test in `tests/formats-*.test.ts`.
  Converters throw `FormatError` with a translated sentence for files they cannot read.
- Highlights only in PDF/EPUB; a PDF highlight may span up to 50 pages (0.8.0); OCR-only pages searchable but not highlightable.
- Password-protected PDFs open in the reader (password kept in renderer memory only, 0.8.0) but are not indexed.
  No DRM EPUB/Kindle books, `.doc`, `.xls`, `.ppt`, `.cbr`. Identical files at different paths = separate documents.
- The bugs found in the first review (B1–B6) and S1/S2 are fixed in 0.7.0; see SECURITY_AND_QUALITY.md §3 and §6.
- "Remove from library" records the path in `excluded_paths`; scans skip it until the user restores it in
  Settings → Library.

## Documentation index

[MASTER_OVERVIEW](MASTER_OVERVIEW.md) · [FEATURES](FEATURES.md) · [USER_WORKFLOWS](USER_WORKFLOWS.md) ·
[ARCHITECTURE](ARCHITECTURE.md) · [CODEBASE_STRUCTURE](CODEBASE_STRUCTURE.md) · [DATABASE](DATABASE.md) ·
[API_REFERENCE](API_REFERENCE.md) (IPC + `shelf://`) · [DEVELOPMENT](DEVELOPMENT.md) · [DEPLOYMENT](DEPLOYMENT.md) ·
[SECURITY_AND_QUALITY](SECURITY_AND_QUALITY.md) · [ROADMAP](ROADMAP.md)
