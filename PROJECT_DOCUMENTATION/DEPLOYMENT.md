# Shelf — Build, Packaging and Deployment

Shelf is distributed as desktop installers attached to GitHub Releases. There is no server, Docker image or
hosting provider.

## Packaging (electron-builder, config in `SHELF/package.json` → `build`)

| Command | Output (in `SHELF/release/`) |
|---|---|
| `npm run dist` | `Shelf-<version>-Windows-x64.exe` (NSIS) + `win-unpacked/` |
| `npm run dist:linux` | `Shelf-<version>-Linux-x64.deb`, `.AppImage`, `.rpm` (0.11.0) and `latest-linux.yml`; the `.rpm` needs `rpmbuild` (`apt install rpm`) |

Both first run `scripts/third-party-notices.mjs` and `electron-vite build`.

Key settings:
- `appId: app.shelf.desktop`, `asar: false`, `npmRebuild: false`, `nodeGypRebuild: false` (prebuilt natives).
- `files`: only `out/**`, `build/icon.png`, `package.json` plus pruned `node_modules` (maps, docs, type
  definitions, unused pdf.js builds, non-target better-sqlite3 prebuilds, tesseract LSTM-only cores and 4.0.0
  language variants excluded). 0.5.0 fixed earlier packages that shipped sources/tests.
- `extraFiles`: `LICENSE` → `LICENSE.txt`, `THIRD_PARTY_NOTICES.md`.
- `electronLanguages`: en-US, fr, es, it, de.
- **Windows**: NSIS, x64, not one-click, per-user (no admin), install directory selectable, desktop shortcut.
  File associations with Shelf-specific ProgIDs: `Shelf.PDF`, `Shelf.EPUB`, `Shelf.DOCX`, `Shelf.Markdown`
  (`.md`, `.markdown`), `Shelf.Text` (role Viewer).
- **Linux**: `deb`, `AppImage` and `rpm` (0.11.0), x64. The AppImage is named `Shelf-<version>-x86_64.AppImage`
  (0.11.1; the AppImage catalog expects no "Linux" in the name), the others `Shelf-<version>-Linux-x64.<ext>`. AppImage uses `toolsets.appimage: 1.0.3` (static runtime, no
  libfuse2; its launcher adds `--no-sandbox` only when `unshare -Ur true` fails, e.g. Ubuntu 24.04's AppArmor
  rule). RPM: `--rpm-rpmbuild-define=_build_id_links none` (avoids file conflicts with other Electron apps).
  Category Office, MIME types for PDF/EPUB/DOCX/Markdown/text listed in the `.desktop` entry
  (no custom MIME definitions since 0.5.0), explicit `depends` list (GTK3, NSS, libgbm, `libasound2t64 | libasound2`…).
- Uninstall keeps `%APPDATA%\Shelf` / `~/.config/Shelf`.

## CI (`.github/workflows/ci.yml`)
Triggers: push to `main`, pull requests, manual. Runner `windows-latest`, Node 24, working directory `SHELF`.
Steps: `npm ci` → `npm audit --omit=dev --audit-level=high` → `npm run typecheck` → `npm test` → `npm run build`.
Concurrency cancels superseded runs. Permissions: `contents: read`.

## Release (`.github/workflows/release.yml`)
Trigger: push of a tag `v*`.

1. **build** matrix (Windows → `dist`, `*.exe` + `latest.yml`; Ubuntu 24.04 → installs `rpm`, `dist:linux`, `*.deb`,
   `*.rpm`, `*.AppImage` + `latest-linux.yml`):
   - fails if the tag ≠ `v` + `package.json` version;
   - `npm ci`, build with `CSC_IDENTITY_AUTO_DISCOVERY=false` and `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD` from secrets
     (empty → unsigned build);
   - if signing secrets exist: verifies Authenticode signatures of the installer and `Shelf.exe` (PowerShell);
   - uploads artifacts (7-day retention).
2. **linux-check** (0.11.0, Ubuntu 24.04, `fuse3` but no `libfuse2`): `.github/scripts/linux-smoke.sh` starts the
   AppImage and the installed `.deb` under Xvfb and requires them to run 40 s, print no `FATAL` and create
   `shelf.db`; checks the `.rpm` metadata. The release waits for it.
3. **release**: downloads artifacts, generates notes with `.github/scripts/release-notes.sh <tag> <repo> dist`
   (downloads table with sizes, install instructions, signed/unsigned SmartScreen note, the matching
   `SHELF/CHANGELOG.md` section, checksums), then `gh release create … --verify-tag` or upload `--clobber` + edit.

`release-notes.yml` (manual, input `tag`) regenerates notes for an existing release from its uploaded files.

The signing steps in `release.yml` and the signing paragraphs of CONTRIBUTING.md are 0.7.0 changes (branch `release/0.7.0`, not yet released).

## How to release (from `release.yml` header)
1. Set `version` in `SHELF/package.json`; add `## <version>` to `SHELF/CHANGELOG.md`.
2. Commit and push.
3. `git tag v<version> && git push origin v<version>`.

## Code signing
Secrets (repository Actions secrets; names only):
| Secret | Purpose |
|---|---|
| `WIN_CSC_LINK` | Base64-encoded `.pfx` code-signing certificate |
| `WIN_CSC_KEY_PASSWORD` | Its password |
Hardware-token/cloud certificates need `win.signtoolOptions` / `azureSignOptions` instead (not configured).
Currently no certificate is configured (TODO.md), so installers are unsigned and trigger SmartScreen.

## Deployment status
| Item | Status |
|---|---|
| Tags in git | v0.3.1, v0.4.0, v0.5.0, v0.5.1, v0.6.0 (verified locally) |
| GitHub Releases published for those tags | **Not verified** (no network access used during the investigation) |
| 0.7.0 | Not committed, not tagged |
| Local artifacts | `SHELF/release/` has old local builds: Setup 0.2.0, 0.3.0, 0.3.1 (incl. "audit"/"pre-audit" builds), `Shelf-0.3.1/0.4.0-Windows-x64.exe`, `shelf_0.3.1_amd64.deb` — gitignored, not part of releases |

## Upgrade behavior for users
Installing over an older version keeps the library. On first start the DB is backed up (`shelf.db.v<N>.bak`) and
migrated. A DB from a newer Shelf is refused with an explicit message. Moving to a new computer: Backup → Restore
(documents in different locations can be relinked).
