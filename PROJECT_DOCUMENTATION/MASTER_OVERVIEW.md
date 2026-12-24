# Shelf — Master Overview

## Identity

| | |
|---|---|
| Name | **Shelf** (`productName` Shelf, npm name `shelf`, appId `app.shelf.desktop`) |
| Tagline | "A private, local-first library and reader for PDFs, EPUB books and documents." |
| Version | `0.7.0` in `SHELF/package.json` (branch `release/0.7.0`, unreleased); last tagged release `v0.6.0` |
| License | MIT (`LICENSE`, `SHELF/LICENSE`); third-party notices in `THIRD_PARTY_NOTICES.md` |
| Author | Mohamed Chebbi |
| Repository | `https://github.com/MohamedChebbi123/SHELF` (git remote `origin`) |
| Platforms | Windows 10/11 x64 (primary, NSIS per-user installer), Debian/Ubuntu x64 (`.deb`) |

## Problem and purpose

People accumulate documents (course notes, books, reports, scans) scattered across folders. Shelf indexes those
folders **in place** into one library with full-text search across every file (including OCR for scanned PDFs),
and provides a comfortable reader with tabs, split view, highlights, notes and progress tracking — without moving
files, uploading anything, or requiring an account or internet connection.

**Target audience** (from README and features): students and readers with many local PDFs/e-books ("Made for
people with too many PDFs"); multilingual users (French/Arabic support is prominent: OCR for `fra`/`ara`, Arabic
search, French elision and stemming, French UI).

**Main use cases**
1. Point Shelf at folders and browse everything as one collection or folder by folder.
2. Find a passage across all documents (content search with snippets, opening at the right page).
3. Read PDFs/EPUBs/DOCX/Markdown/TXT with tabs, side-by-side split (e.g. exam + correction).
4. Highlight and annotate, then review or export highlights as Markdown.
5. Make scanned PDFs searchable with offline OCR.
6. Organize with tags, collections, favorites, edited metadata; carry that data via backup or `.shelf.json`.
7. Personalize the UI (themes, custom CSS) and reading appearance.

## Core concepts and terminology

| Term | Meaning in the code |
|---|---|
| **Library folder** (`folders` table, `FolderRecord`) | A root directory the user added; scanned recursively. Nested roots are merged (a parent absorbs child roots). |
| **Standalone document** | A file added directly (Open files, "Open with", drop) outside any library folder: `folder_id IS NULL`. Shown under folder id `0` in queries. |
| **Document** (`documents`, `DocumentRecord`) | One file, identified by numeric id and unique path. `type` ∈ `pdf, docx, txt, md, epub`. |
| **rel_dir** | Directory of a document relative to its library folder, `/`-separated; drives the folder tree. |
| **Index status** | `pending → indexed | empty | failed` (`skipped` exists in the type). "Searchable" = `indexed` or has OCR pages. |
| **doc_pages** | Extracted text rows (one per PDF page / EPUB chapter, one for flow documents), `source` = `text` or `ocr`; mirrored into FTS5 `fts_pages`. |
| **Missing** | File not found at its path; entry and data kept, shown under "Unavailable", can be relinked. |
| **Fingerprint** | SHA-256 of size + first/last 64 KB, used to recognize moved/renamed files (0.7.0). |
| **User metadata** | `user_title/author/publisher/year/language/description` columns; override file values via `COALESCE`. |
| **Write to file** | Persisting user metadata into the actual PDF/EPUB/DOCX (opt-in, confirmed). |
| **Sidecar** | Opt-in `.shelf.json` per directory with tags/favorite/metadata/notes. |
| **Tab / Split** | Reader tabs (`stores/tabs.ts`); a split pairs two tabs side by side. |
| **Reading session** | Active-reading interval recorded for statistics (idle > 90 s excluded, < 10 s discarded). |
| **Appearance state / tokens / preset** | Theme engine: `--shelf-*` CSS custom properties; presets in `src/themes/presets`. |
| **Safe mode** | `--safe-mode` flag or Ctrl+Alt+Shift+R: custom CSS disabled. |

## Technology stack (verified from `SHELF/package.json`)

| Layer | Technology |
|---|---|
| Shell | Electron ^45.5, electron-vite ^6, electron-builder ^26.18 |
| Language | TypeScript ^7.0 (strict), ESM; Node ≥ 22 (CI uses 24) |
| UI | React ^19.3, Zustand ^5.1, Tailwind CSS ^4.3, Radix UI ^1.8, lucide-react, @tanstack/react-virtual, clsx, tailwind-merge, date-fns |
| Data | better-sqlite3 ^13.2 (WAL, FTS5, fts5vocab) |
| Validation | zod ^4.6 |
| PDF | pdfjs-dist ^6.5 (renderer + legacy build in workers), @napi-rs/canvas (thumbnails, OCR rendering) |
| EPUB | epubjs ^0.3.93 (renderer, with a local leak patch), JSZip + @xmldom/xmldom (indexing, metadata writing) |
| DOCX | docx-preview ^0.4 (page view, renderer), mammoth ^1.13 (indexing, fallback view) |
| Markdown | marked ^18.4 + DOMPurify ^3.5 |
| OCR | tesseract.js ^7 + @tesseract.js-data eng/fra/ara (bundled, `4.0.0_best_int`) |
| Tests | Node built-in test runner (`node --test`); Playwright-core for the E2E driver script |
| CI/CD | GitHub Actions (CI on Windows; release on Windows + Ubuntu) |

## Development status (verified 2026-12-03)

- **Active**, mature for its age: first commit 2026-12-01, 16 commits, tags v0.3.1/0.4.0/0.5.0/0.5.1/0.6.0.
  (CHANGELOG describes 0.1.0–0.3.0 which predate the public git history: the initial commit already contained them.)
- Branch `release/0.7.0` holds the **unreleased 0.7.0**. Unit tests 120/120 pass; typecheck and lint clean.
- No TODO/FIXME comments in source. Open items tracked in `SHELF/TODO.md` (see [ROADMAP.md](ROADMAP.md)).
- Local `SHELF/release/` holds old locally built installers (0.2.0–0.4.0 Windows, 0.3.1 `.deb`); whether GitHub
  releases exist for each tag was **not verified** (no network check performed).

## Size

≈ 29,500 lines of hand-written TypeScript/TSX/CSS/MJS (excluding generated pdf.js assets in `src/public/pdfjs`):
`electron/` 6,431 · `src/` 15,295 · `shared/` 5,100 (mostly the four i18n dictionaries) · `tests/` 1,765 ·
`scripts/` 928.

## Where to go next

- What exists and how it works: [FEATURES.md](FEATURES.md), [USER_WORKFLOWS.md](USER_WORKFLOWS.md)
- How it is built: [ARCHITECTURE.md](ARCHITECTURE.md), [CODEBASE_STRUCTURE.md](CODEBASE_STRUCTURE.md),
  [DATABASE.md](DATABASE.md), [API_REFERENCE.md](API_REFERENCE.md)
- How to work on it: [DEVELOPMENT.md](DEVELOPMENT.md), [DEPLOYMENT.md](DEPLOYMENT.md)
- Risks and future: [SECURITY_AND_QUALITY.md](SECURITY_AND_QUALITY.md), [ROADMAP.md](ROADMAP.md)
