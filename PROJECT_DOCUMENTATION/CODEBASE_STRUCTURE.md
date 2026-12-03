# Shelf — Codebase Structure

## Repository layout

```
/ (repo root)
├─ README.md, CONTRIBUTING.md, SECURITY.md, LICENSE, THIRD_PARTY_NOTICES.md   user/contributor docs
├─ .github/
│   ├─ workflows/ci.yml             typecheck, test, build on Windows (push to main, PRs)
│   ├─ workflows/release.yml        build Windows + Linux on tag v*, publish GitHub release
│   ├─ workflows/release-notes.yml  regenerate notes of an existing release (manual)
│   ├─ scripts/release-notes.sh     release notes generator (downloads table, changelog, checksums)
│   ├─ ISSUE_TEMPLATE/, pull_request_template.md
├─ PROJECT_DOCUMENTATION/           this documentation
└─ SHELF/                           the application (all commands run here)
```

Note: the root folder name on disk ("Nouveau dossier (2)") is just the local checkout name.

## `SHELF/` top level

| Path | Purpose |
|---|---|
| `package.json` | Scripts, dependencies, **electron-builder config** (`build` key), file associations |
| `package-lock.json` | Exact versions (CI uses `npm ci`) |
| `.npmrc` | `ignore-scripts=true` (see DEVELOPMENT.md) |
| `electron.vite.config.ts` | 3 build targets (main with `indexer`/`ocr` worker entries, preload, renderer); pdf.js asset copy plugin; production CSP plugin; aliases `@shared`, `@` |
| `tsconfig.json` → `tsconfig.node.json` (main/preload/shared/tests) + `tsconfig.web.json` (renderer) | Strict TS projects |
| `CHANGELOG.md`, `TODO.md` | Release history; status/open items |
| `build/icon.png` | App icon (`scripts/make-icon.mjs`) |
| `docs/screenshots/` | README images (from the synthetic sample library) |
| `electron/`, `shared/`, `src/` | Source (below) |
| `tests/` | Unit tests + `support/` loader (electron stub, path alias hooks) |
| `scripts/` | Dev tooling (below) |
| `out/` | Build output (gitignored) |
| `release/` | Installer output (gitignored; contains old local builds) |
| `.e2e-shots/`, `.e2e-profile/` | Driver output/profile (gitignored) |

## `electron/main/` — main process

| File | Key exports / responsibilities |
|---|---|
| `index.ts` | App lifecycle, `createWindow`, window state, `hardenWebContents`, `registerShelfProtocol`, startup timer, quit hooks |
| `db/database.ts` | `openDatabase`, `getDb`, `closeDatabase`, `migrate`, `registerFunctions` (`fold`), `dbPath` |
| `db/migrations.ts` | `MIGRATIONS: string[]` (6 entries) |
| `ipc/register.ts` | `registerIpc`, `setTrustedOrigin`, internal `handle()`/`verify()`, all zod schemas for IPC |
| `indexer/worker.ts` | Worker thread entry: `run(job)` → `indexPdf`/`indexDocx`/`indexEpub`/`indexPlain`, `renderThumb`, `beat()` heartbeats, stall test hook |
| `indexer/epub.ts` | `indexEpub`, `EpubError`, `parseXml`, `byLocal`, chapter text, covers, DRM checks |
| `indexer/meta.ts` | `cleanTitle`, `cleanAuthor`, `yearFrom`, `descriptionFrom`, `docxCoreProperties` |
| `indexer/protocol.ts` | `IndexJob`, `IndexResult`, `WorkerBeat` message types |
| `ocr/worker.ts`, `ocr/protocol.ts` | OCR worker (pdf.js render → tesseract.js), `OcrStart`/`OcrMessage` |
| `openFiles.ts` | `documentPathsFrom(argv)`, `openFromOperatingSystem`, `takeLaunchDocuments` |
| `events.ts` | `broadcast`, `notifyChanged` (coalescing), `toast` |
| `paths.ts` | `thumbsDir`, `thumbPath`, `pdfjsDataDir` |
| `diagnostics.ts` | `trace` ring buffer, `writeReport` → `logs/diagnostics.log` (1 MB rotation) |
| `services/library.ts` | `listFolders`, `addFolder`, `removeFolder`, `folderTree`, `folderChildren`, `addFiles`, `relinkDocument`, `requestReindex`, `rebuildFts`, class `LibraryScanner` / `scanner`, `watchFolder`, `applyWatchSetting`, `docTypeFor` |
| `services/fsGuard.ts` | `createGuardedFs`, `FsTimeoutError`, `withTimeout` |
| `services/documents.ts` | `DOC_SELECT`, `mapDoc`, `queryDocuments`, `getFacets`, `getDocuments`, `getDetails`, `setMetadata(Many)`, `cleanMetadataValue`, progress, favorites, `removeDocuments`, SQL fragments `AUTHOR`/`YEAR`/`LANG_KEY` |
| `services/search.ts` | `search`, `parseFieldFilters`, `parseTerms`, `ftsTerm`, `arabicVariants`, `wordVariants`, `stemLanguages`, `spellingSuggestion` |
| `services/wordForms.ts` | `normalizeWord`, `stemEn/Fr/Es/It/De`, `stemPrefix`, `sameWordForm`, `stripElision`, `editDistance`, `allowedTypos`, `EXTRA_STEM_LANGUAGES` |
| `services/content.ts` | `readPdfData`, `readEpubData`, `readContent` |
| `services/text.ts` | `decodeText`, `SUPPORTED_EXT` |
| `services/organize.ts` | Tags, collections, bookmarks CRUD |
| `services/annotations.ts` | Highlights and notes CRUD, `queryHighlights` |
| `services/exportNotes.ts` | `highlightsToMarkdown`, `safeFileName` |
| `services/ocr.ts`, `ocrJobs.ts` | `listLanguages`, `installLanguage`, `startOcr`, `cancelOcr`, `resumeOcrJobs`, `shutdownOcr`, `ocrPageTexts`; job row helpers |
| `services/stats.ts` | `saveSession`, `getStats`, `clearStats` |
| `services/settings.ts` | `settingsPatchSchema`, `sessionSchema`, `getSettings`, `setSettings`, `resetSettings`, `applyLanguage`, `systemLocale`, `getSession`, `setSession` |
| `services/appearance.ts` | `appearanceSchema`, `getAppearance`, `setAppearance`, backgrounds, text file import/export |
| `services/sidecar.ts` | `parseSidecar`, `writeSidecarDir`, `importSidecars`, `setFolderSidecar`, `markDocsDirty`, `flushSidecars` |
| `services/fileMetadata.ts` | `updateEpub`, `updateDocx`, `updatePdf`, `updateXmp`, `readTrailer`, `verifyWritten`, `writeMetadataToFile(s)`, `MetadataWriteError` |
| `services/backup.ts` | `createBackup`, `stageRestore`, `cancelPendingRestore`, `applyPendingRestore`, `defaultBackupName` |
| `services/links.ts` | `parseExternalUrl`, `describeUrl`, `openExternalLink` |
| `services/moved.ts`, `fingerprint.ts` | `reconcileMoved`; `fingerprintFile`, `fingerprintBuffer` (0.7.0) |

`electron/preload/index.ts`: builds the `window.shelf` bridge from the channel whitelists.

## `shared/` — used by both processes

| File | Content |
|---|---|
| `ipc.ts` | `InvokeMap`, `SendMap`, `EventMap`, `INVOKE_CHANNELS`, `SEND_CHANNELS`, `EVENT_CHANNELS`, `ShelfBridge` |
| `types.ts` | All domain types; `DEFAULT_SETTINGS`, `SORT_KEYS`, `METADATA_FIELDS`, `METADATA_MAX`, `FILE_WRITABLE_FIELDS`, `languageKey`, `DOC_TYPES`, labels |
| `appearance.ts` | `PRESET_IDS`, `TOKEN_DEFS` registry, `AppearanceState`, `MAX_CUSTOM_CSS` |
| `i18n/index.ts` | `t`, `plural`, `setLanguage`, `getLanguage`, `getLocale`, `resolveLanguage`, `LANGUAGES` |
| `i18n/fr.ts` (+ `fr-ui.ts`), `es.ts`, `it.ts`, `de.ts` | English → translation dictionaries and noun plural tables |

## `src/` — renderer

| Path | Content |
|---|---|
| `index.html`, `main.tsx` | Entry; CSP meta is injected at build |
| `app/App.tsx` | Layout and view switch, `DropOverlay`, `PreviewBar` |
| `hooks/` | `useBootstrap`, `useShortcuts` (+ `toggleFullscreen`), `useDropImport` |
| `lib/` | `api.ts` (typed IPC), `actions.ts` (user actions: open, remove, favorite, add folder… with toasts/confirms), `readerBus.ts`, `highlights.ts`, `textMatch.ts` (text maps, find, folding), `utils.ts` |
| `stores/` | `app.ts`, `library.ts`, `tabs.ts`, `ui.ts`, `appearance.ts` (Zustand) |
| `components/layout/TopBar.tsx` | Tab strip, search, palette buttons |
| `components/sidebar/` | `Sidebar`, `SidebarItem`, `FolderTree`, `TagMenu`, `LibraryStatus` |
| `components/library/` | `LibraryView`, `GridView`, `ListView`, `Cover`, `FolderTile`, `DocumentMenu`, `BulkBar`, `SearchBadge`, `interaction.ts` |
| `components/reader/` | `ReaderHost`, `PdfReader`, `PdfPage`, `pdfjs.ts`, `pdfAnchors.ts`, `EpubReader`, `epubLeakFix.ts`, `FlowReader`, `SplitView` (+`TabDropZones`), `ReaderToolbar`, `SidePanel`, `FindBar`, `HighlightToolbar`, `OcrBanner`, `readerAppearance.ts`, hooks `useHighlights`, `useProgressSaver`, `useReadingSession`, `pane.ts` |
| `components/search/` | `SearchOverlay` (+`Snippet`), `CommandPalette` |
| `components/highlights/HighlightsView.tsx`, `stats/StatsView.tsx`, `settings/SettingsView.tsx` | Views |
| `components/appearance/` | `AppearanceStudio`, `Gallery`, `ThemePreview`, `Editors`, `fields`, `Profiles`, `CssEditor` |
| `components/dialogs/` | `Dialogs` (confirm/prompt/tag/collection dialogs), `DetailsDialog`, `BulkMetadataDialog` (0.7.0) |
| `components/ui/` | Primitives on Radix: button, dialog, input, menu, misc (Tooltip, Kbd, Spinner, EmptyState, Segmented), toaster |
| `themes/engine/` | `runtime.ts` (apply tokens, health check, recovery shortcut), `resolve.ts`, `contrast.ts`, `css-guard.ts`, `backgrounds.ts`, `theme-package.ts`, `types.ts` |
| `themes/presets/` | 11 presets + `base.ts` (fonts), `index.ts` (`PRESETS`, `PRESET_BY_ID`) |
| `themes/skins.css`, `styles/globals.css` | Preset skins; base styles, Tailwind theme mapping |
| `public/pdfjs/` | **Generated** at build from `node_modules/pdfjs-dist` (cmaps, standard_fonts, wasm); gitignored |
| `epubjs-internals.d.ts`, `env.d.ts` | Type shims |

## `tests/` (16 files, 78 tests)
`database` (17: migrations, integrity, upgrades with data), `metadata-filters` (8, 0.7.0), `file-metadata` (9),
`css-guard` (7), `fs-guard` (5), `backup` (5), `moved` (5, 0.7.0), `appearance` (4), `i18n` (4), `links` (4),
`library-files` (3), `text` (3), `export` (2), `ipc-channels` (1), `open-files` (1), `search-state` (1).
`support/register.mjs` registers `hooks.mjs` (alias resolution + Electron stub `electron-stub.mjs`). Search parsing
and word forms are exercised inside `database`/`metadata-filters` tests. There are **no renderer component tests**.

## `scripts/`
| Script | Use |
|---|---|
| `drive.mjs` | Playwright driver: one command per line (`launch`, `click`, `type`, `press`, `ss`, `eval`, `invoke`, `idle`…) |
| `make-sample-library.mjs` | Synthetic PDF/EPUB/DOCX/MD/TXT library (`--many N` for performance) |
| `make-test-epubs.mjs`, `make-test-pdfs.mjs` | Edge-case fixtures (malformed, DRM, scanned, corrupted) |
| `make-icon.mjs` | Generates `build/icon.png` |
| `third-party-notices.mjs` | Builds `THIRD_PARTY_NOTICES.md` (run by `dist`) |

## Where business logic lives
- Indexing/scanning rules → `services/library.ts`, `indexer/*`.
- Search semantics → `services/search.ts`, `wordForms.ts`.
- What the library shows → `services/documents.ts` (`queryDocuments`, `DOC_SELECT`) + `stores/library.ts`.
- Anything that writes outside userData → `services/fileMetadata.ts`, `services/sidecar.ts` (only).
- Reader behavior → `src/components/reader/*`.
- Configuration → `SHELF/package.json` (`build`), `electron.vite.config.ts`, `services/settings.ts` (`DEFAULT_SETTINGS` in `shared/types.ts`).
