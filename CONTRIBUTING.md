# Contributing to Shelf

Thanks for your interest in improving Shelf! Bug reports, fixes, translations of the documentation and
well-scoped features are all welcome.

## Principles

Shelf is **local-first and private**. Contributions must not add accounts, cloud services, telemetry,
analytics, remote fonts or any other network access at runtime. Shelf must keep working fully offline, and it
must never modify, move or delete the user's original documents.

The only exception is the update check (`electron/main/services/updater.ts`, 0.11.0): it is off until the user
turns it on (or clicks *Check now*), contacts only this repository's GitHub releases, sends nothing about the
user, and runs in its own sessions so the app-wide block on network requests stays in place for everything else.
Do not add other network access, and do not reuse the update session for anything else.

## Getting started

Requirements: Windows 10/11, Node.js 22 or newer (CI uses Node 24) and npm. No C++ toolchain is needed —
native modules ship prebuilt binaries.

```bash
npm ci               # install exact dependency versions
npm run dev          # start Shelf with hot reload (F12 opens DevTools in development)
```

To get a realistic library to work with, generate the synthetic sample documents:

```bash
node scripts/make-sample-library.mjs sample-library            # PDF, EPUB, DOCX, Markdown, TXT, edge cases
node scripts/make-sample-library.mjs sample-library --many 3000 # plus 3,000 notes for performance work
```

Then add the `sample-library` folder in Shelf (it is ignored by git).

## Before opening a pull request

```bash
npm run typecheck    # TypeScript (main + renderer)
npm test             # unit tests (Node's built-in test runner)
npm run build        # production build
```

All three run in CI on every pull request. If you change the UI, please include a screenshot, and check at
least one light and one dark theme.

### Tests

- Unit tests live in `tests/` and run directly with Node (`node --test`), with a small loader for the app's
  path aliases. Add a test for any bug fix in security-sensitive code (the custom-CSS guard, theme import,
  IPC validation, search parsing, migrations).
- `scripts/drive.mjs` drives the built application with Playwright for end-to-end checks
  (see the README). It runs against an isolated profile folder, never your own library.
- Test hooks (environment variables, no effect when unset): `SHELF_TEST_STALL_ONCE=<file>` makes the indexer
  worker go silent once; `SHELF_TEST_FS_STALL=<text>` makes the scanner's file-system calls on matching paths
  never answer (`*` = all, simulating a blocked thread pool). Both exercise the recovery paths.
- When a scan stalls, `idle` in the driver prints the scanner's internal state and recent events; the app also
  writes `logs/diagnostics.log` in the profile folder.

### Database changes

Schema changes go in a **new** entry at the end of `MIGRATIONS` in `electron/main/db/migrations.ts` — never
edit an existing migration. Migrations must preserve user data; add a test in `tests/database.test.ts` that
upgrades a database containing data.

## Signing the Windows installer

### SignPath Foundation

See the [Code signing policy](CODE_SIGNING.md). In the Foundation application, include the existing
[Windows download](https://github.com/MohamedChebbi123/SHELF/releases) and independent references such
as the [SHELF AppImage catalog listing](https://appimage.github.io/SHELF/). Link the policy from the project
website's download page as well.

After Foundation approval:

1. Confirm that all team members use MFA on GitHub and SignPath and that the roles in the policy match
   the team. Enable maintainer review of pull requests from outside contributors.
2. Connect this repository to SignPath using the
   [GitHub integration](https://docs.signpath.io/trusted-build-systems/github). Configure the `shelf`
   project with verified GitHub Actions origin for the tagged release workflow, the
   `windows-installer` artifact configuration from
   [.signpath/windows-installer.xml](.signpath/windows-installer.xml), and a `release-signing` policy
   that requires manual approval by the named approver.
3. Add the `SIGNPATH_API_TOKEN` Actions secret and the `SIGNPATH_ORGANIZATION_ID` Actions variable.
   Remove `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`, then set the `SIGNPATH_ENABLED` variable to `true`.
4. Review the requested artifact and source commit in SignPath. Approve the request there after review.
   The workflow checks the signed installer and regenerates its update metadata before publishing.
   Verify installation, uninstallation, and an update from a previous Windows release on a test machine.

### Signing with your own certificate

Releases are built by `.github/workflows/release.yml`. The Windows installer is signed when the repository has
these Actions secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `WIN_CSC_LINK` | The code-signing certificate as a `.pfx` file, base64-encoded (`base64 -w0 cert.pfx`, or in PowerShell `[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))`) |
| `WIN_CSC_KEY_PASSWORD` | The password of the `.pfx` |

electron-builder then signs `Shelf.exe` and the installer (SHA-256, timestamped), the workflow checks the
signatures before publishing, and the release notes stop calling the installer unsigned. Without the secrets
the build is unsigned, as before.

Certificates sold on a hardware token or as a cloud key (most OV/EV certificates since 2023) cannot be
exported as a `.pfx`; they need the vendor's signing tool or a service such as Azure Trusted Signing instead,
configured through electron-builder's `win.signtoolOptions` / `azureSignOptions`. A new certificate starts
without SmartScreen reputation, so the "Windows protected your PC" warning can still appear for a while.

## Style

- TypeScript strict mode; prefer small, focused changes over refactors.
- Keep the renderer free of Node.js access — new capabilities go through a validated IPC channel
  (`shared/ipc.ts` + `electron/main/ipc/register.ts`).
- Write user-facing errors as complete sentences that say what to do next.

## Reporting bugs

Use the issue templates. For security issues, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
