# Contributing to Shelf

Thanks for your interest in improving Shelf! Bug reports, fixes, translations of the documentation and
well-scoped features are all welcome.

## Principles

Shelf is **local-first and private**. Contributions must not add accounts, cloud services, telemetry,
analytics, remote fonts or any other network access at runtime. Shelf must keep working fully offline, and it
must never modify, move or delete the user's original documents.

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

## Style

- TypeScript strict mode; prefer small, focused changes over refactors.
- Keep the renderer free of Node.js access — new capabilities go through a validated IPC channel
  (`shared/ipc.ts` + `electron/main/ipc/register.ts`).
- Write user-facing errors as complete sentences that say what to do next.

## Reporting bugs

Use the issue templates. For security issues, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
