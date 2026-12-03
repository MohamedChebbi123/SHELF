# Shelf — Security, Performance and Quality Assessment

Labels: **[Confirmed]** = verified in source (and by tests where stated) · **[Potential]** = risk inferred from
code reading, not exploited or reproduced · **[Unverified]** = could not be checked.

## 1. Threat model
Shelf opens untrusted files (downloaded PDFs, EPUBs, Word, Markdown) and lets users import themes and custom CSS.
The main assets are the user's file system and privacy. There is no network attack surface by design (no server,
no outgoing requests). SECURITY.md lists the areas of interest: renderer sandbox escape, reading files outside the
library through `shelf://` or IPC, script execution from document content, custom-CSS validator bypasses.

## 2. Security mechanisms (all [Confirmed] in source)

| Layer | Mechanism | Location |
|---|---|---|
| Renderer isolation | `sandbox`, `contextIsolation`, `nodeIntegration:false`, `webSecurity`, no insecure content, DevTools disabled when packaged | `electron/main/index.ts` `createWindow` |
| IPC surface | Preload exposes only whitelisted channels; main verifies sender frame origin; zod tuple validation on every channel; strict object schemas for patches | `electron/preload/index.ts`, `ipc/register.ts` |
| File access | Readers fetch by document id; paths resolved in main; `docs:pdfData` etc. check type and existence | `services/content.ts` |
| Protocol | `shelf://app` confined to renderer dir; `thumb` numeric ids; `asset` only for `md` docs, confined to the document's folder, image extensions only | `registerShelfProtocol` |
| CSP (production) | `default-src 'none'`; `script-src 'self' 'wasm-unsafe-eval'`; `object-src 'none'`; `form-action 'none'`; frames `self blob: about:` | `electron.vite.config.ts` |
| Network | `webRequest.onBeforeRequest` cancels everything except `shelf:`, `data:`, `blob:`, `devtools:` (+ dev server) | `hardenWebContents` |
| Navigation | New windows denied; top-level and sub-frame navigations outside the app are cancelled and routed to link confirmation; `<webview>` refused; downloads cancelled | `hardenWebContents` |
| Permissions | Only `fullscreen`, `clipboard-sanitized-write` (requests and checks) | `hardenWebContents` |
| External links | http/https/mailto only; no control chars; ≤ 2048 chars; confirmation shows full punycode URL and warns on credentials; one prompt at a time | `services/links.ts` (+ `tests/links.test.ts`) |
| Document content | EPUB `allowScriptedContent:false`; DOCX/Markdown HTML sanitized by DOMPurify; remote images never load; pdf.js `enableXfa:false` | `EpubReader.tsx`, `FlowReader.tsx`, `pdfjs.ts` |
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
| S1 | `folders:add` and `docs:addFiles` accept absolute paths from the renderer (drag-and-drop). A compromised renderer could add any supported-type file on disk to the library and then read it through `docs:*Data`/`docs:content`. | [Potential] | Requires renderer code execution first (CSP + sandbox make that hard). Restricted to supported extensions. By design for drop import. |
| S2 | `shelf://asset` confinement uses `path.resolve` + prefix check; it does not resolve symlinks/junctions, so a link inside a Markdown document's folder pointing elsewhere could serve an image file from outside. | [Potential] | Image extensions only; scanner itself never follows symlinks. |
| S3 | Production CSP allows `style-src 'unsafe-inline'` (needed for theming and epub.js). | [Confirmed] design trade-off | Mitigated by script restrictions and the CSS guard. |
| S4 | Installers are not code-signed. | [Confirmed] | SmartScreen warning; integrity relies on GitHub + published SHA-256 checksums. |
| S5 | `asar: false`: app files are plain on disk, so other local software can modify them. | [Confirmed] config | Ordinary for per-user installs; mention for hardening. |
| S6 | Parsers of untrusted files (pdf.js, epub.js/JSZip/xmldom, mammoth, tesseract) run in workers/renderer; their vulnerabilities would be exposure points. | [Potential] | Keep dependencies current; CI audit only fails on *high* runtime advisories. |
| S7 | Diagnostics log contains library file paths. | [Confirmed] | Local only; README warns users to review before attaching. |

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
| Library lists | `queryDocuments` returns all matching rows with correlated subqueries (`EXISTS ocr`, `group_concat` tags) per row; no pagination. The list view is virtualized; the SQL is not. | [Potential] bottleneck for very large libraries; `--many 3000` sample exists for testing; no measurements found |
| Name search | `LIKE '%term%'` on name/title/author: full scan per query | [Potential] at large scale |
| Spelling suggestion | Scans up to 200,000 vocab terms with the same first letter, only when there are no hits | [Potential] |
| Reader data | `docs:pdfData`/`docs:epubData` send the whole file (≤ 1 GB) over IPC into renderer memory | [Potential] memory pressure with very large files or many tabs |
| PDF canvases | Released when pages leave the view (fixed 0.3.1 leak) | [Confirmed] |
| EPUB | epub.js listener leaks patched (`epubLeakFix.ts`) | [Confirmed] |
| OCR | One job at a time, one page image in memory, ~200 dpi, max side 3400 px | [Confirmed] |

## 6. Confirmed bugs and inconsistencies (from code)
| # | Issue | Location | Impact |
|---|---|---|---|
| B1 | Settings → "Default sorting" offers 6 sort keys; `author` and `year` (0.7.0) are missing although valid | `src/components/settings/SettingsView.tsx` ~L148 | Cosmetic/feature gap |
| B2 | Theme preview bar text "Previewing" is hard-coded English (not passed through `t()`) | `src/app/App.tsx` `PreviewBar` | i18n gap |
| B3 | `resetSettings()` does not call `applyLanguage()` (unlike `setSettings`), so main-process dialogs may keep the previous language until restart after a reset | `electron/main/services/settings.ts` | Minor; not runtime-tested |
| B4 | "Remove from library" deletes the row, but there is no exclusion list: a removed file inside a library folder will be found again by the next scan and re-added as a new, empty-history document | `services/documents.ts` `removeDocuments`, `library.ts` `scanFolder` | Behavior inferred from code, **not runtime-tested**; the confirmation text does not mention it |
| B5 | TODO.md "Ideas" still lists "Export highlights and notes (Markdown)", which is implemented (0.4.0) | `SHELF/TODO.md` | Docs only |
| B6 | Each test file triggers a `MODULE_TYPELESS_PACKAGE_JSON` warning | `package.json` (no `"type"`) | Noise only |

Known open issue (from TODO.md): intermittent indexing stall seen once in ~40 runs under heavy parallel load,
unreproduced since diagnostics were added. [Unverified]

## 7. Technical debt and quality
- **No linter/formatter** configured (TODO.md). TypeScript strict + tests are the only static checks.
- **No renderer/component tests**; UI behavior relies on manual runs and the Playwright driver script (not in CI).
- **E2E not in CI**; CI does not build installers (only release does) and runs only on Windows.
- Large components (`PdfReader.tsx` 796 lines, `EpubReader.tsx` 782, `LibraryView.tsx` 560, `SettingsView.tsx` 536)
  and `ipc/register.ts` (651) concentrate a lot of logic.
- `shared/i18n` dictionaries are large hand-maintained files (~1,000 lines each); English text is the key, so
  editing an English string silently orphans its translations (fallback to English). `tests/i18n.test.ts` has 4 tests.
- The whole 0.7.0 feature set is uncommitted: a single large commit/PR risk; consider committing in reviewable steps.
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
| Scanner/worker orchestration, OCR queue, sidecar writing, readers, stores, UI | — | **untested by unit tests** (manually/E2E verified per TODO.md) |
