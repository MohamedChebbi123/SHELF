# Security policy

Shelf opens documents that come from anywhere — downloaded PDFs, e-books, Word files — so its security
boundaries matter. Thank you for helping keep it safe.

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
("Report a vulnerability" on the repository's **Security** tab).

Include the Shelf version, Windows version, the steps or a sample file that reproduces the issue, and what
an attacker could achieve. We aim to acknowledge reports within a week and to publish a fix and advisory
once a patched release is available.

## Supported versions

Only the latest release receives security fixes.

## Security model (summary)

- The renderer runs with `contextIsolation`, `sandbox` and without Node.js; it reaches the main process
  only through a fixed whitelist of IPC channels, each validated with zod and checked for its sender origin.
- Documents are read by library id, never by a path supplied by the renderer. Markdown images are confined
  to the document's folder.
- The UI is served from a custom `shelf://` protocol with a strict Content-Security-Policy (no inline or
  remote scripts, no `eval`). Every network request that is not local to the app is cancelled; Shelf has no
  telemetry and needs no internet connection.
- EPUB chapters render without script permission; DOCX and Markdown HTML is sanitized with DOMPurify;
  remote images are never loaded. PDF scripting and XFA are disabled.
- Custom CSS is validated (no resource loading, no imports, no escapes or markup, no hiding the application
  or its dialogs) and only ever inserted as text into a `<style>` element. A health check reverts CSS that
  breaks the interface; **Ctrl+Alt+Shift+R** and the `--safe-mode` flag disable it.
- Imported theme files are data only and are sanitized; nothing in them is executed.
- Links in documents never navigate Shelf's window or frames. Only `http`, `https` and `mailto` links can leave
  the app, through the operating system, after a confirmation that shows the full (punycode) address; every other
  scheme is refused. Downloads are refused and permissions are limited to full screen and clipboard writes.

Areas we are particularly interested in: escaping the renderer sandbox, reading files outside the library
through the `shelf://` protocol or IPC, script execution from document content, and bypasses of the
custom-CSS validator.
