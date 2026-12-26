# Shelf — Security, Performance and Quality Assessment

Labels: **[Confirmed]** = verified in source (and by tests where stated) · **[Potential]** = risk inferred from
code reading, not exploited or reproduced · **[Unverified]** = could not be checked.

## 1. Threat model
Shelf opens untrusted files (downloaded PDFs, EPUBs, Word, Markdown, and since 0.10.0 web pages, ODT, RTF, FB2,
Kindle books, spreadsheets, slides, pictures and comics) and lets users import themes and custom CSS.
The main assets are the user's file system and privacy. There is no network attack surface by design (no server,
no outgoing requests). SECURITY.md lists the areas of interest: renderer sandbox escape, reading files outside the
library through `shelf://` or IPC, script execution from document content, custom-CSS validator bypasses.

## 2. Security mechanisms (all [Confirmed] in source)

| Layer | Mechanism | Location |
|---|---|---|
| Renderer isolation | `sandbox`, `contextIsolation`, `nodeIntegration:false`, `webSecurity`, no insecure content, DevTools disabled when packaged | `electron/main/index.ts` `createWindow` |
| IPC surface | Preload exposes only whitelisted channels; main verifies sender frame origin; zod tuple validation on every channel; strict object schemas for patches | `electron/preload/index.ts`, `ipc/register.ts` |
| File access | Readers fetch by document id; paths resolved in main; `docs:pdfData` etc. check type and existence | `services/content.ts` |
| Protocol | `shelf://app` confined to renderer dir; `thumb` numeric ids; `asset` only for `md` and (0.10.0) `html` docs, confined to the document's folder, image extensions only | `registerShelfProtocol` |
| CSP (production) | `default-src 'none'`; `script-src 'self' 'wasm-unsafe-eval'`; `object-src 'none'`; `form-action 'none'`; frames `self blob: about:` | `electron.vite.config.ts` |
| Network | `webRequest.onBeforeRequest` cancels everything except `shelf:`, `data:`, `blob:`, `devtools:` (+ dev server) on the default session | `hardenWebContents` |
| Updates (0.9.0) | Off by default; only newer stable versions; GitHub releases of this repository only; runs in separate sessions (`shelf-updates`, electron-updater's), so pages cannot use it; Windows verifies the installer's SHA-512 from `latest.yml` (a mismatch was tested and refused); Linux AppImage (0.11.0) updates like Windows, from `latest-linux.yml`; `.deb`/`.rpm` only open a page under the repository's releases | `services/updater.ts` (+ `tests/updater.test.ts`) |
| Navigation | New windows denied; top-level and sub-frame navigations outside the app are cancelled and routed to link confirmation; `<webview>` refused; downloads cancelled | `hardenWebContents` |
| Permissions | Only `fullscreen`, `clipboard-sanitized-write` (requests and checks) | `hardenWebContents` |
| External links | http/https/mailto only; no control chars; ≤ 2048 chars; confirmation shows full punycode URL and warns on credentials; one prompt at a time | `services/links.ts` (+ `tests/links.test.ts`) |
| Document content | EPUB `allowScriptedContent:false`; DOCX/Markdown HTML and the HTML of every 0.10.0 converter sanitized by DOMPurify (no `style`, no scripts); pictures inside files become `data:` URIs; remote images never load; pdf.js `enableXfa:false` | `EpubReader.tsx`, `FlowReader.tsx`, `pdfjs.ts`, `electron/main/formats/` |
| Converted formats (0.10.0) | Files > 300 MB are refused; text capped at 6,000,000 characters; long sheets show 5,000 rows; Kindle books with DRM are refused from the header, never decrypted; the Kindle parser writes pictures only into a private `mkdtemp` folder that is removed after each conversion, and only files inside it are read back | `formats/index.ts`, `formats/mobi.ts` (+ `tests/formats-*.test.ts`) |
| Custom CSS | Validator blocks resource functions, `@import/@font-face/@namespace/@charset`, `javascript:`, `expression`, escapes/markup, locked properties on root/protected hooks, size limit; normalized selectors defeat quoting/case/`:is()` tricks (fixed bypass in 0.3.1); inserted as text into `<style>`; health check auto-revert; safe mode | `src/themes/engine/css-guard.ts`, `runtime.ts` (+ `tests/css-guard.test.ts`) |
| Theme import | Data only, sanitized against the token registry (`appearanceSchema`: known keys, ≤ 80 tokens) | `services/appearance.ts`, `theme-package.ts` (+ `tests/appearance.test.ts`) |
| Backups | Manifest/format/schema checks, `quick_check`, read-only open; zip entry names restricted to `^[\w.-]{1,128}$` (no path traversal); staged then applied before DB open | `services/backup.ts` (+ `tests/backup.test.ts`) |
| Sidecars | Only files with Shelf's `format` are read/written; size ≤ 8 MB; entry names without slashes; values bounded; atomic writes | `services/sidecar.ts` |
| Write to file | Build in memory, verify by re-reading, write temp file, rename; refuse encrypted PDFs/DRM EPUBs; PDF incremental update | `services/fileMetadata.ts` (+ `tests/file-metadata.test.ts`) |
| OCR language files | Name regex, ≤ 200 MB, ≥ 10 KB, never downloaded | `services/ocr.ts` |
| Dependencies | Vulnerable transitive `@xmldom/xmldom` (via epub.js) overridden; CI runs `npm audit --omit=dev --audit-level=high` | `package.json` `overrides`, `ci.yml` |
| Supply chain at install | `ignore-scripts=true` | `.npmrc` |

**Authentication/authorization**: not applicable (single local user, no accounts). The OS user account is the boundary.

## 3. Potential vulnerabilities and risks

| # | Finding | Label | Notes |
|---|---|---|---|
| S1 | `folders:add` and `docs:addFiles` accept absolute paths from the renderer (drag-and-drop). A compromised renderer could add any supported-type file on disk to the library and then read it through `docs:*Data`/`docs:content`. | **Fixed in 0.7.0** | Paths must now be granted by the preload's `pathForFile` (a real drop) over `paths:grant`; grants are single-use, expire after 60 s, all-or-nothing (`electron/main/pathGrants.ts`, `tests/path-grants.test.ts`). Verified in Electron: direct `invoke` calls are refused, a real drop still imports. A renderer that runs code could still grant a path by calling the preload with a forged `File`, but Electron returns `''` for files that did not come from the OS. |
| S2 | `shelf://asset` confinement uses `path.resolve` + prefix check; it does not resolve symlinks/junctions, so a link inside a Markdown document's folder pointing elsewhere could serve an image file from outside. | **Fixed in 0.7.0** | `resolveAsset` (`electron/main/assetPath.ts`) checks the lexical path, then the real paths of both the document folder and the file, and the image extension (`tests/asset-path.test.ts`). |
| S3 | Production CSP allows `style-src 'unsafe-inline'` (needed for theming and epub.js). | [Confirmed] design trade-off | Mitigated by script restrictions and the CSS guard. |
| S4 | Installers are not code-signed. | [Confirmed] | SmartScreen warning; integrity relies on GitHub + published SHA-256 checksums. |
| S5 | `asar: false`: app files are plain on disk, so other local software can modify them. | [Confirmed] config | Ordinary for per-user installs; mention for hardening. |
| S6 | Parsers of untrusted files (pdf.js, epub.js/JSZip/xmldom, mammoth, docx-preview, tesseract; 0.10.0: htmlparser2, utif2, @lingo-reader/mobi-parser, Shelf's own RTF/ODT/FB2/XLSX/PPTX readers, PPTX slide layout whose styled HTML is sanitized like docx-preview's) run in workers/renderer; their vulnerabilities would be exposure points. | [Potential] | Keep dependencies current; CI audit only fails on *high* runtime advisories. |
| S7 | Diagnostics log contains library file paths. | [Confirmed] | Local only; README warns users to review before attaching. |
| S8 | On systems that block unprivileged user namespaces (Ubuntu 24.04+ AppArmor), the AppImage starts with `--no-sandbox`: no Chromium OS-level sandbox for the renderer. | [Confirmed] design trade-off (0.11.0) | Otherwise it does not start. Electron's `sandbox`/`contextIsolation`, the CSP, IPC validation and DOMPurify still apply. The `.deb` installs an AppArmor profile and keeps the sandbox; README recommends it on Ubuntu. |

No secrets, credentials or API keys exist in the repository's source. `.gitignore` excludes `.env*`, `*.pfx`,
`*.pem`, `*.key`, `*.p12`, databases and language files.

## 4. Error handling and logging
- [Confirmed] User-facing errors are complete translated sentences; raw zod output is never shown.
- [Confirmed] Scanner isolates failures per folder; unreadable directories do not mark documents missing; indexing
  errors are stored per document (`index_error`) and shown as markers.
- [Confirmed] Startup DB failure → error dialog and quit; failed restore → current library kept.
- [Confirmed] Fire-and-forget channels log rejected payloads with `console.warn`.
- Logging is minimal: console in dev, `diagnostics.log` only for stalls. No crash reporting (by design: no telemetry).

## 5. Performance and resource usage
| Aspect | Behavior | Label |
|---|---|---|
| Indexing | Up to `min(3, cores−1)` worker threads; recent/small documents first; 6 M char and 300 MB caps; workers stopped after 30 s idle | [Confirmed] |
| Scan | Batched upserts (100), throttled progress events (120 ms), coalesced change events (700 ms) | [Confirmed] |
| Library lists | `queryDocuments` returns all matching rows with correlated subqueries (`EXISTS ocr`, `group_concat` tags) per row; no pagination. The list view is virtualized; the SQL is not. | [Measured] fine at 3,000 documents (below) |
| Name search | `LIKE '%term%'` on name/title/author: full scan per query | [Measured] 29 ms at 3,000 documents |
| Spelling suggestion | Scans up to 200,000 vocab terms with the same first letter, only when there are no hits | [Potential] |
| Reader data | `docs:pdfData`/`docs:epubData` send the whole file (≤ 1 GB) over IPC into renderer memory | [Potential] memory pressure with very large files or many tabs |
| PDF canvases | Released when pages leave the view (fixed 0.3.1 leak) | [Confirmed] |
| EPUB | epub.js listener leaks patched (`epubLeakFix.ts`) | [Confirmed] |
| OCR | One job at a time, one page image in memory, ~200 dpi, max side 3400 px | [Confirmed] |

### Measurements (0.7.0, December 2026)
Windows 11, development build (`npm run dev` output run by Electron), library = `seed-sample.mjs --many 3000`
(3,023 documents, all indexed). Times are the median of 7 `window.shelf.invoke` round trips from the renderer,
including IPC and JSON serialization.

| Query | Rows | Payload | Median |
|---|---|---|---|
| `docs:query` All documents (any sort: added, name, author, year, size) | 3,023 | 1.73 MB | 26–30 ms |
| `docs:query` Type = Markdown | | | 15 ms |
| `docs:query` other filters (PDF, author, language, decade, not searchable) | 0–few | | 1–2 ms |
| `docs:query` name filter "note" (library search box) | | | 29 ms |
| `search:query` "note" / "cloud" (full text) | | | 28 ms / 17 ms |
| `docs:facets` | | | 1.6 ms |

The sample has no author, language or year metadata, so those filters return no rows; their cost with real
metadata is not measured. Indexing 3,023 documents from scratch with 3 workers took 6–6.5 s (stress runs below).

**Memory** (working set of all processes, `app.getAppMetrics()`), opening five 41 MB, 1,000-page PDFs at once
with an image every 20 pages, then visiting and scrolling each tab: 620 MB before, peak about 1,415 MB while the
index workers read the new PDFs (main process ≈ 790 MB, renderer peak 428 MB), 666 MB after settling. No leak seen;
no change made.

**Scanner stress** (Phase 4): 5 cold runs of the 3,023-document sample through the real Electron app: every run
reached idle in 5.9–6.4 s with the same result (3,021 indexed, 1 failed = the deliberately corrupted PDF, 1 empty).
With `SHELF_TEST_STALL_ONCE` (a worker hangs once), the watchdog replaced the worker and the retry succeeded (21 s).
The intermittent stall in TODO.md did not reproduce; `diagnostics.log` was never written.

## 6. Confirmed bugs and inconsistencies (from code)
| # | Issue | Location | Impact |
|---|---|---|---|
All six were fixed in 0.7.0.

| # | Issue | Status |
|---|---|---|
| B1 | Settings → "Default sorting" was missing `author` and `year` | **Fixed**: options come from `SORT_KEYS` / `SORT_LABELS` (`shared/types.ts`), shared with the library view |
| B2 | Theme preview bar text "Previewing" was hard-coded English | **Fixed**: `tx('Previewing')`, translated in fr/es/it/de |
| B3 | `resetSettings()` did not call `applyLanguage()` | **Fixed**, with `tests/settings.test.ts` |
| B4 | "Remove from library" did not stick: the next scan re-added the file | **Fixed**: confirmed by a failing test first; `excluded_paths` (migration 7), skipped by scans and moved-file detection, restorable in Settings → Folders (`tests/exclusions.test.ts`). The confirmation text now says scans will skip the files and that Settings → Library can restore them. |
| B5 | TODO.md listed an implemented idea | **Fixed** |
| B6 | `MODULE_TYPELESS_PACKAGE_JSON` warning per test file | **Fixed**: the test loader hook (`tests/support/hooks.mjs`) gives `.ts` files the `module-typescript` format |

Also fixed while testing the scanner (Phase 4): a worker that failed to start rejected the whole pool; a result
for a document that was relinked or modified while it was being indexed overwrote the newer state (now discarded
and re-queued); a Refresh requested during a cancel was lost; the fingerprint backfill was not rescheduled when
stopped mid-pass; the OCR progress timer could fire after quit.

Known open issue (from TODO.md): intermittent indexing stall seen once in ~40 runs under heavy parallel load. Not
reproduced in the Phase 4 stress runs; the watchdog recovers from a forced stall. [Unverified]

## 7. Technical debt and quality
- **Linter**: ESLint (`npm run lint`, zero warnings allowed; run in CI). It lives in its own package `tools/lint/`
  (`npm run lint:install`) because typescript-eslint does not support TypeScript 7 yet; it brings its own
  TypeScript 5.9. No formatter.
- **No renderer/component tests**; UI behavior relies on manual runs and the Playwright driver script (not in CI).
- **E2E not in CI**; CI does not build installers (only release does). CI runs typecheck, lint, tests and the
  build on Windows and Ubuntu (the Ubuntu job was added in 0.7.0 and has not run yet).
- Large components (`PdfReader.tsx` 796 lines, `EpubReader.tsx` 782, `LibraryView.tsx` 560, `SettingsView.tsx` 536)
  and `ipc/register.ts` (651) concentrate a lot of logic.
- `shared/i18n` dictionaries are large hand-maintained files (~1,000 lines each); English text is the key, so
  editing an English string silently orphans its translations (fallback to English). `tests/i18n-keys.test.ts`
  now fails when a `t()`/`tx()` text or `plural()` noun is missing from any dictionary.
- Indexing errors (`index_error`) from the workers are stored in English and not all are in the dictionaries.
- Zero TODO/FIXME comments in source (open items are tracked in TODO.md instead).

## 8. Test coverage map
| Area | Covered by | Gaps |
|---|---|---|
| Migrations, integrity, upgrades | `database.test.ts` | – |
| Search parsing, stemming, Arabic, suggestions, operators | `database.test.ts`, `metadata-filters.test.ts` | ranking quality |
| Metadata write (PDF/EPUB/DOCX, XMP) | `file-metadata.test.ts` | very large / unusual PDFs |
| Moved files | `moved.test.ts` | multi-folder moves |
| CSS guard, theme import | `css-guard.test.ts`, `appearance.test.ts` | – |
| fs guard, backup, links, open files, export, text decoding, IPC whitelist, i18n, search badge | respective tests | – |
| Scanner pool: stall recovery, heartbeats, cancel, failing folder, exactly-once indexing, worker start failure, relink during indexing, refresh during cancel | `scanner.test.ts` (fake workers) | real worker threads (covered by the stress run only) |
| Remove from library / restore | `exclusions.test.ts` | – |
| Fingerprint backfill | `fingerprint-backfill.test.ts` | – |
| Path grants, asset confinement | `path-grants.test.ts`, `asset-path.test.ts` | – |
| OCR queue | `ocr-queue.test.ts` (fake worker) | tesseract itself |
| Sidecar writing | `sidecar-writing.test.ts` | – |
| Translations complete | `i18n-keys.test.ts` | dynamic keys |
| Readers, stores, UI | — | **untested by unit tests** (manually/E2E verified per TODO.md) |

Test count: 78 before 0.7.0 fixes, 120 after (`npm test`).
