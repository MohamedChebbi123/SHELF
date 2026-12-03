# Shelf — Development

All commands run in `SHELF/`.

## Prerequisites
- **Node.js ≥ 22** (CI uses 24; verified locally with v24.16.0) and npm.
- Windows 10/11 for full development (installer targets, "Open with" chooser). Linux works for the `.deb` target
  (CI builds it on `ubuntu-latest`). macOS is not a target.
- **No C++ toolchain**: `better-sqlite3` and `@napi-rs/canvas` use prebuilt binaries.

## Install
```bash
cd SHELF
npm ci
```
`.npmrc` sets `ignore-scripts=true`: npm would otherwise try to compile better-sqlite3 with node-gyp (npm 10/11
ignores its `"gypfile": false` from the lockfile). Consequence: **Electron downloads its binary on first use**
(`npm run dev`, `build`, `dist`), not during install. Explicit `npm run …` scripts are unaffected.

## Environment configuration
No `.env` files or secrets are needed for development. Environment variables read by the code:

| Variable | Purpose | Where |
|---|---|---|
| `ELECTRON_RENDERER_URL` | Dev server URL, set by electron-vite in dev; also trusted as an IPC origin | `electron/main/index.ts` |
| `SHELF_USER_DATA` | Use an isolated profile directory instead of the OS userData | `index.ts`, `scripts/drive.mjs` |
| `SHELF_TEST_STALL_ONCE` | Path of a marker file: the first indexer job goes silent once (exercises the watchdog) | `indexer/worker.ts` |
| `SHELF_TEST_FS_STALL` | Substring (or `*`): scanner fs calls on matching paths never settle (exercises fsGuard) | `services/library.ts` |
| `SHELF_EXE`, `SHELF_ARGS`, `SHOTS`, `SHELF_LOG_CONSOLE` | E2E driver: packaged exe, extra flags, screenshot dir, console logging | `scripts/drive.mjs` |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`, `CSC_IDENTITY_AUTO_DISCOVERY` | Code signing in CI only (see DEPLOYMENT.md) | `.github/workflows/release.yml` |

Command-line flag: `--safe-mode` (disables custom CSS).

## Run
```bash
npm run dev      # electron-vite dev: HMR renderer, F12 toggles DevTools (never in packaged builds)
npm run build    # production build into out/ (main, preload, renderer)
npm start        # electron-vite preview: run the production build
```
The renderer build copies pdf.js `cmaps/`, `standard_fonts/`, `wasm/` into `src/public/pdfjs` (re-copied when the
pdfjs-dist version changes) and injects the CSP meta tag (production only).

### Sample data (synthetic, safe to commit screenshots of)
```bash
node scripts/make-sample-library.mjs sample-library               # PDF, EPUB, DOCX, MD, TXT + edge cases
node scripts/make-sample-library.mjs sample-library --many 3000   # + 3,000 notes for performance work
node scripts/make-test-epubs.mjs test-epubs                       # valid, malformed, DRM, garbage EPUBs
node scripts/make-test-pdfs.mjs test-pdfs                         # scanned, mixed, empty, corrupted PDFs
```
Output folders are gitignored. Add them in Shelf as library folders.

## Checks
```bash
npm run typecheck   # tsc --noEmit for tsconfig.node.json and tsconfig.web.json
npm test            # node --import ./tests/support/register.mjs --test "tests/**/*.test.ts"
```
Status on 2026-12-03 (branch `release/0.7.0`): typecheck and lint clean; **120 tests, 120 pass** (78 before the 0.7.0 fixes).
Node prints harmless `MODULE_TYPELESS_PACKAGE_JSON` warnings for each test file (package.json has no `"type"`).

Test infrastructure: tests import TypeScript directly (Node type stripping) via `tests/support/hooks.mjs`, which
resolves the `@shared`/`@` aliases and replaces `electron` with `electron-stub.mjs`. Database tests use in-memory or
temp SQLite databases. ESLint: `npm run lint:install` once, then `npm run lint` (config in `tools/lint/`).

### End-to-end driver
```bash
npm run build
node scripts/drive.mjs steps.txt --fresh                                  # dev build, fresh .e2e-profile
SHELF_EXE=release/win-unpacked/Shelf.exe node scripts/drive.mjs steps.txt # packaged build
```
Each line of the steps file is one command; `#` comments. `idle` waits for scanning/indexing and prints scanner
diagnostics (`globalThis.__shelfDiagnostics`) if it stalls. Screenshots go to `.e2e-shots/`.

## Debugging
- Main-process logs: `console.*` with `[shelf]` prefix (visible in the dev terminal).
- `<userData>/logs/diagnostics.log`: reports written when a scan makes no progress for 30 s or the fs thread pool
  is blocked (recent trace events, pending resources, memory).
- userData on Windows: `%APPDATA%\Shelf` (dev runs use Electron's default app name; set `SHELF_USER_DATA` to isolate).

## Conventions (from CONTRIBUTING.md and code)
- Local-first: no network, accounts, telemetry, remote assets. Never modify/move/delete user documents.
- Renderer has no Node access; new capabilities = new validated IPC channel (`shared/ipc.ts` + `register.ts`);
  pass ids, not paths.
- Schema changes: append to `MIGRATIONS`, never edit existing entries; add an upgrade-with-data test.
- Tests required for fixes in security-sensitive code (CSS guard, theme import, IPC validation, search parsing, migrations).
- User-facing strings: English, full sentences, through `t()`; add translations to `shared/i18n/{fr-ui|fr,es,it,de}.ts`.
- UI changes: check at least one light and one dark theme; use `data-shelf` hooks and `--shelf-*` tokens.
- TypeScript strict; prefer small focused changes.

## Common tasks
| Task | Where |
|---|---|
| New document field | migration → `DocRow`/`DOC_SELECT`/`mapDoc` → `shared/types.ts` → indexer result → UI |
| New setting | `shared/types.ts` (`Settings`, `DEFAULT_SETTINGS`) → `settingsPatchSchema` → `SettingsView.tsx` |
| New sort key | `SORT_KEYS` → `ORDER` in `documents.ts` → library sort menu (and Settings default sort list) |
| New theme | `src/themes/presets/<name>.ts` + `PRESET_IDS` in `shared/appearance.ts` + `PRESETS` + skin in `skins.css` |
| New UI language | dictionary file in `shared/i18n/`, register in `index.ts`, settings enum, `electronLanguages` in `package.json` |
