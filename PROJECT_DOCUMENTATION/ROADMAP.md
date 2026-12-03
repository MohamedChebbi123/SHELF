# Shelf — Status and Roadmap

Sections 1–3 describe the **existing state and the project's own plans** (from source, `SHELF/CHANGELOG.md`,
`SHELF/TODO.md`, git history). Section 4 contains **my recommendations**, clearly separated.

## 1. Version history (verified)

| Version | Date (git) | Highlights |
|---|---|---|
| 0.1.0 | before git | Folder library, full-text search, PDF/DOCX/MD/TXT readers, tabs, favorites, tags, collections, bookmarks, progress |
| 0.2.0 | before git | EPUB, highlights and notes, offline OCR, reading statistics, folder browsing; schema v2 |
| 0.3.0 | before git | Appearance Studio, independent reader appearance |
| 0.3.1 | 2026-12-02 (`v0.3.1` → `c4b1eff`) | Split view, tab reordering, Arabic search variants, test suite, CI, many hardening fixes |
| 0.4.0 | 2026-12-02 | Backup/restore, highlight export, "Open with Shelf", reset settings, Linux `.deb` |
| 0.5.0 | 2026-12-02 | Metadata editing, "← Results", Open with…, 5 UI languages, `.shelf.json` tag files, packaging fix |
| 0.5.1 | 2026-12-02 | "Not searchable" markers and filter |
| 0.6.0 | 2026-12-03 (`0c3fade`, HEAD) | Word forms, "Did you mean", French elision, year/description, Write to file |
| **0.7.0** | **committed on `release/0.7.0`, not released** | Author/language/year filters & sorts, search operators, bulk metadata edit, ES/IT/DE word forms, PDF links, moved-file detection, parallel indexing, XMP writing, accent-insensitive sort, code-signing workflow |

The git history starts at "Initial commit" (2026-12-01) with 16 commits; several early commit messages are
placeholders ("your commit message", "md change").

## 2. What works today (verified)
All features listed as ✅ in [FEATURES.md](FEATURES.md). Unit tests 120/120, typecheck and lint pass on the current working
tree. TODO.md records manual/automated verification in the real app for 0.2.0, 0.3.0 and 0.3.1 features
(not re-run during this investigation).

## 3. Open items and plans from the project

### Open (SHELF/TODO.md)
- [ ] **Intermittent indexing stall** (once in ~40 runs under heavy load; diagnostics added; a later suspected repeat
  was a driver bug). Needs `logs/diagnostics.log` from a recurrence.
- [x] ESLint configured (0.7.0, `npm run lint`).
- [ ] **Code-sign the installer** — workflow ready (0.7.0); requires buying a certificate and adding secrets.

### Ideas / later (TODO.md) — not implemented
- Share/import themes with a preview image; theme scheduling (light by day, dark at night).
- Highlights in DOCX/Markdown/TXT.
- Linking notes between documents.
- RTF support; password prompt for protected PDFs.
- ("Export highlights and notes" is listed but already shipped in 0.4.0.)

### Known limitations accepted by the project (README / TODO.md)
Windows + Debian x64 only; highlights PDF/EPUB only and single-page in PDFs; no in-word outlines for OCR matches;
no highlighting of find results in DOCX/MD/TXT; identical files at different paths are separate documents; Arabic
has no morphological stemming; spelling suggestions only for same first letter; EPUB "pages read" not counted;
theme fonts limited to installed fonts; custom CSS cannot use images.

### Unfinished workflow
- 0.7.0 is complete in code and passes tests but is **not committed, versioned in git, or released**. Steps per
  `release.yml`: commit, tag `v0.7.0`, push tag. (Before that, the items in §4.1 are cheap to fix.)

## 4. Recommendations (mine, not the project's)

### 4.1 Quick fixes before releasing 0.7.0
1. Add `author` and `year` to Settings → Default sorting (B1 in SECURITY_AND_QUALITY.md).
2. Translate "Previewing" in `PreviewBar` (B2).
3. Call `applyLanguage(next)` in `resetSettings()` (B3).
4. Decide the intended behavior for removing a document inside a library folder (B4): either keep an exclusion
   list (e.g. an `excluded_paths` table checked by the scanner) or tell the user the file will reappear.
5. Move "Export highlights" out of TODO.md Ideas.
6. Commit 0.7.0 in reviewable pieces (moved-file detection + migration 6; search operators/facets; bulk edit;
   PDF links; signing workflow) rather than one large commit.

### 4.2 Quality
- Done in 0.7.0: ESLint (typescript-eslint, react-hooks rules) in `tools/lint/`.
- Add `"type": "module"` or rename tests to `.mts` to remove the warnings (check the build first).
- Add unit tests for `LibraryScanner` orchestration (stall retry, cancellation, per-folder failure), the OCR queue and
  sidecar writing (temp dirs make this feasible), and a small i18n check that every `t('…')` literal exists in
  each dictionary.
- Run the Playwright driver in CI on a smoke script (launch, add sample library, search, open each reader).

### 4.3 Performance (measure first with `make-sample-library --many`)
- Paginate or window `docs:query` for very large libraries; precompute tag lists/OCR flags if the correlated
  subqueries show up in profiles.
- Stream PDFs to the renderer (range reads via `shelf://` or chunked IPC) instead of whole-file buffers for very large files.

### 4.4 Security hardening
- Resolve real paths (`fs.realpath`) in the `shelf://asset` handler before the confinement check (S2).
- Consider restricting `folders:add`/`docs:addFiles` to paths that came from a native dialog or a drop event token (S1).
- Obtain a code-signing certificate (already planned).

### 4.5 Product ideas consistent with the existing design
- Highlights for flow documents (planned) could reuse `lib/textMatch.ts` text maps the way `pdfAnchors.ts` does.
- Password prompt for PDFs (planned): pdf.js supports `onPassword`; the password must never be stored.
