# Shelf — Technical Architecture

Shelf is a **single-process-tree desktop app**: there is no server, no HTTP API and no network. "Backend" means the
Electron **main process** (Node.js) plus its **worker threads**; "frontend" is the sandboxed **renderer** (React).
They communicate only through a typed, whitelisted IPC contract (`SHELF/shared/ipc.ts`).

## 1. Component diagram

```mermaid
flowchart TB
  subgraph Renderer["Renderer (Chromium, sandbox, contextIsolation, no Node) — src/"]
    UI[React components] --> ST[Zustand stores: app, library, tabs, ui, appearance]
    ST --> API["lib/api.ts api(channel, …args)"]
    UI --> PDFJS[pdf.js + worker]
    UI --> EPUBJS[epub.js iframes, no scripts]
    UI --> THEME[themes/engine runtime + css-guard]
  end
  API -->|window.shelf.invoke / send| PRE["Preload (electron/preload/index.ts) channel whitelist"]
  PRE -->|ipcRenderer| REG
  subgraph Main["Main process — electron/main/"]
    REG["ipc/register.ts: verify sender origin + zod"] --> SVC[services/*]
    SVC --> DB[(SQLite shelf.db WAL + FTS5)]
    SVC --> SCN[LibraryScanner]
    SCN --> IW1[[indexer worker 1]]
    SCN --> IW2[[indexer worker 2]]
    SCN --> IW3[[indexer worker 3]]
    SVC --> OCRQ[OCR queue] --> OW[[ocr worker: pdf.js + tesseract.js]]
    PROT["shelf:// protocol: app / thumb / asset / bg"]
    HARD["Session hardening: block non-local requests, deny downloads/permissions/new windows"]
    EV["events.ts broadcast / notifyChanged"]
  end
  EV -->|webContents.send| PRE
  PROT -.serves.-> Renderer
  SVC --> FS[(User document folders — read; write only for sidecars & Write to file)]
  SVC --> UD[(userData: thumbnails, backgrounds, tessdata, logs, restore-pending)]
```

## 2. Process model and startup

`electron/main/index.ts` (in order):
1. Register `shelf:` as a privileged standard/secure scheme; honour `SHELF_USER_DATA`.
2. Single-instance lock; second instances forward argv (`openFromOperatingSystem`).
3. On `ready`: set language from system locale → `applyPendingRestore()` → `openDatabase()` (+ migrate) →
   `applyLanguage()` → `setTrustedOrigin` → `hardenWebContents()` → `Menu.setApplicationMenu(null)` →
   `registerShelfProtocol()` → `registerIpc()` → `createWindow()` → open argv documents.
4. After 1.5 s: `scanner.enqueueAll()` (if `autoRefresh`) or `kickIndexing()`, `applyWatchSetting()`,
   `resumeOcrJobs()`, toast if a backup was restored.
5. `before-quit`: flush sidecars, stop OCR, stop scanner workers, close watchers. `will-quit`: WAL checkpoint, close DB.

Window: frameless with `titleBarOverlay` (colors follow the theme via `app:titlebar`), min 880×560, bounds persisted
in `settings.key='window'` and validated against current displays.

Build outputs (`electron.vite.config.ts`): main bundle `out/main/index.js` plus separate entries
`out/main/indexer.js` and `out/main/ocr.js` (loaded with `new Worker(join(__dirname, 'indexer.js'))`), preload
`out/preload/index.js`, renderer `out/renderer/`.

## 3. Renderer architecture

- Entry `src/main.tsx` → `App` (`src/app/App.tsx`). Global hooks: `useBootstrap` (initial loads, session restore,
  event subscriptions), `useAppearanceRuntime` (applies tokens/CSS outside React), `useShortcuts`, `useDropImport`.
- **State**: Zustand stores; no router.
  - `stores/app.ts`: settings, folders, tags, collections, scan progress, fullscreen, `ready`.
  - `stores/library.ts`: current query (nav/filters/sort/view), `docs`, a `cache` of `DocumentRecord` by id, selection.
  - `stores/tabs.ts`: tabs, active tab/view, closed-tab stack, split; `startSessionPersistence()` writes `session:set`.
  - `stores/ui.ts`: dialogs, confirm prompts, search overlay state (+ `lastSearch`), palette, toasts, focus mode, drag-over.
  - `stores/appearance.ts`: appearance state, preview, safe mode.
- **Reader bus** (`lib/readerBus.ts`): the focused reader registers commands (find, zoom, bookmark) used by global shortcuts.
- **Data refresh model**: main broadcasts `library:changed {scope[]}`; `useBootstrap` refetches the matching slices.
  Reading progress is saved silently; the library refreshes when it becomes visible again.
- Styling: Tailwind 4 mapped to `--shelf-*` tokens; components expose `data-shelf="…"` hooks for themes/custom CSS;
  `src/themes/skins.css` holds per-preset skins.

## 4. Main-process architecture

Layered: `ipc/register.ts` (transport, validation, change notification) → `services/*` (business logic, SQL) →
`db/` (connection, migrations). Workers are message-driven.

| Module | Responsibility |
|---|---|
| `services/library.ts` | Folders, standalone files, relink, reindex requests, `LibraryScanner`, watchers |
| `services/fsGuard.ts` | Timeout-bounded fs calls; blocked-thread-pool detection; sync fallback |
| `services/moved.ts`, `fingerprint.ts` | Moved/renamed file reconciliation (0.7.0) |
| `services/documents.ts` | Document queries (`DOC_SELECT`, `queryDocuments`, facets), details, metadata edits, progress, favorites |
| `services/search.ts`, `wordForms.ts` | Search pipeline, stemming, spelling, operators |
| `services/content.ts` | Reads document bytes/HTML/text for readers, by id only |
| `services/text.ts` | Encoding detection; `SUPPORTED_EXT` map |
| `services/organize.ts` | Tags, collections, bookmarks |
| `services/annotations.ts`, `exportNotes.ts` | Highlights, notes, Markdown export |
| `services/ocr.ts`, `ocrJobs.ts` | OCR queue, language files, job rows |
| `services/stats.ts` | Reading sessions and statistics |
| `services/settings.ts` | Settings and session persistence (zod), language |
| `services/appearance.ts` | Appearance state persistence, background images |
| `services/sidecar.ts` | `.shelf.json` import/write |
| `services/fileMetadata.ts` | Write metadata into PDF/EPUB/DOCX |
| `services/backup.ts` | `.shelfbackup` create/stage/apply |
| `services/links.ts` | External link validation + confirmation |
| `openFiles.ts`, `events.ts`, `paths.ts`, `diagnostics.ts` | OS open, event fan-out, data paths, diagnostics log |

### Indexing pipeline (detail)

```mermaid
stateDiagram-v2
  [*] --> pending: scan upsert (new/changed) / reindex / relink
  pending --> indexed: worker ok, text length > 0
  pending --> empty: worker ok, no text (scanned PDF or empty)
  pending --> failed: error (corrupt, password, too large, stalled twice, timeout)
  indexed --> pending: file size/mtime changed
  empty --> pending: file changed
  failed --> pending: re-index / file changed
  empty --> searchable_via_OCR: OCR pages stored (status stays 'empty')
```
Worker (`indexer/worker.ts`): PDF via pdf.js legacy build (page text, Info metadata, first-page JPEG thumbnail with
@napi-rs/canvas, heartbeat every 10 pages); DOCX via `mammoth.extractRawText` + core properties; EPUB via
`indexer/epub.ts` (OPF metadata, chapter text, cover, DRM detection); TXT/MD via `decodeText`. After success the
worker computes the fingerprint. `store()` replaces `source='text'` pages, deletes OCR pages if the file changed
since recognition, and never keeps a text and OCR row for the same page.

### OCR pipeline
`startOcr` → `ocr_jobs` row (`queued`) → `pump()` spawns `ocr/worker.ts` with the list of pages lacking native
text → worker sends `ready`, `page {text}`, `done|error` → each page stored in a transaction → job row updated →
`ocr:progress` broadcast (throttled 250 ms). Only one worker at a time; language data copied to
`<userData>/tessdata` (gzip), `cacheMethod: 'none'`, no downloads.

## 5. Data architecture
- One SQLite file `<userData>/shelf.db`: WAL, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`, custom
  deterministic SQL function `fold()` (NFD, strip marks, lowercase). Schema versioned by `PRAGMA user_version`
  (currently 6). See [DATABASE.md](DATABASE.md).
- Derived files in userData: `thumbnails/<docId>.jpg`, `backgrounds/*`, `tessdata/*.traineddata.gz`,
  `logs/diagnostics.log(.old)`, `shelf.db.v<N>.bak` (pre-migration), `shelf.db.before-restore.bak`, `restore-pending/`.
- User folders: optional `.shelf.json`; documents changed only by Write to file.

## 6. IPC design
- Request/response: `ipcMain.handle` per channel via `handle(channel, zodTupleSchema|null, fn)`. Every call runs
  `verify(event)` (sender frame URL must be `shelf://app/…` or the dev server URL), then validates the argument
  tuple. Errors propagate as rejected promises; `lib/api.ts` strips Electron's prefix.
- Fire-and-forget: `progress:save`, `stats:session` (`ipcMain.on`, same verification, failures only logged).
- Events: `webContents.send` to all windows. `notifyChanged` coalesces scopes for 700 ms unless `immediate`.
Full list: [API_REFERENCE.md](API_REFERENCE.md).

## 7. Custom protocol `shelf://`
| Host | Serves | Guard |
|---|---|---|
| `app` | Renderer bundle in production (`shelf://app/index.html`) | Path must stay under `out/renderer` |
| `thumb/<id>` | `thumbnails/<id>.jpg` | Numeric id only; cached 1 year |
| `asset/<docId>/<rel>` | Images referenced by a Markdown document | Doc must be type `md`; resolved path must stay inside the doc's folder; image extensions only |
| `bg/<name>` | Appearance background images | `backgroundFile()` name check |

## 8. Security boundaries (summary; assessment in [SECURITY_AND_QUALITY.md](SECURITY_AND_QUALITY.md))
Renderer: `sandbox`, `contextIsolation`, no `nodeIntegration`, `webSecurity`, no DevTools in packaged builds,
production CSP injected at build (`default-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, …). Session:
`onBeforeRequest` cancels everything except `shelf:`, `data:`, `blob:`, `devtools:` (and the dev server). New
windows denied; navigations outside the app and sub-frame navigations outside `blob:`/`about:` are cancelled and
routed to the link confirmation. Permissions limited to `fullscreen` and `clipboard-sanitized-write`. Downloads
cancelled. `<webview>` refused.

## 9. External integrations
None at runtime (no network). OS integrations only: file associations (Windows ProgIDs `Shelf.PDF`, `Shelf.EPUB`,
`Shelf.DOCX`, `Shelf.Markdown`, `Shelf.Text`; Linux `.desktop` MIME types), `shell.openPath`, `shell.showItemInFolder`,
`shell.openExternal` (after confirmation), Windows "Open with" (`rundll32.exe shell32.dll,OpenAs_RunDLL`), clipboard.

## 10. Real-time behavior
"Real-time" = main→renderer push events (scan progress, library changes, OCR progress, toasts) and fs watchers.
No sockets.

## 11. Deployment architecture
Packaged with electron-builder, `asar: false`, native modules from prebuilt binaries (`npmRebuild: false`).
Windows NSIS per-user installer; Debian package. Built and published by GitHub Actions on version tags. See
[DEPLOYMENT.md](DEPLOYMENT.md).

## 12. Notable design decisions (with rationale from code comments)
| Decision | Rationale |
|---|---|
| Documents read by library id, never renderer path | Prevents arbitrary file reads from a compromised renderer |
| User metadata in separate `user_*` columns | Re-indexing never overwrites edits; clearing restores file value |
| PDF Write-to-file as incremental update | Original bytes unchanged; signatures remain verifiable |
| Stemming at query time via `fts5vocab` | No re-indexing; inflection only to avoid false matches |
| ES/IT/DE stemmers gated by library/UI language | Their endings would distort English words |
| Bounded fs calls + diagnostics | A hung network/sync drive cannot stall scanning forever |
| Migrations with `VACUUM INTO` backup and `foreign_key_check` | Safe upgrades; refuse newer schemas |
| Restore applied before DB open, after relaunch | Never replace an open database |
| Sidecar read only for documents without Shelf data | Database stays the source of truth |
| Moved-file merge only on a unique match | A wrong guess would attach notes to the wrong document |
| `ignore-scripts=true` in `.npmrc` | Toolchain-free installs (no node-gyp) |
