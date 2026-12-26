<div align="center">

<img src="SHELF/build/icon.png" alt="Shelf logo" width="120" />

# Shelf

### Your documents. One beautiful library. 100% on your computer.

A private, local-first library and reader for PDFs, e-books, Word documents and notes on Windows.<br/>
Search inside every file, read side by side, highlight, annotate, and make it look exactly the way you like.

[![Latest release](https://img.shields.io/github/v/release/MohamedChebbi123/SHELF?style=for-the-badge&label=Release&color=6c5ce7)](https://github.com/MohamedChebbi123/SHELF/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/MohamedChebbi123/SHELF/total?style=for-the-badge&color=00b894)](https://github.com/MohamedChebbi123/SHELF/releases)
[![Platform](https://img.shields.io/badge/Windows%20%7C%20Linux-x64-0078D6?style=for-the-badge)](#installation)
[![License: MIT](https://img.shields.io/badge/License-MIT-f39c12?style=for-the-badge)](LICENSE)

<a href="https://github.com/MohamedChebbi123/SHELF/releases/latest">
  <img src="https://img.shields.io/badge/Download-Windows%20%7C%20Linux-2ea44f?style=for-the-badge" alt="Download Shelf for Windows and Linux" height="44" />
</a>

<br/><br/>

**No account · No cloud · No telemetry · No internet required**

[Features](#features) · [Screenshots](#screenshots) · [Formats](#supported-formats) · [Privacy](#privacy) · [Install](#installation) · [Development](#development)

<br/>

<img src="SHELF/docs/screenshots/library.png" alt="Shelf library view" width="90%" />

</div>

---

## Why Shelf?

Your files are scattered across folders: course notes, books, reports, scanned papers. Shelf turns them into
**one searchable library** without moving, renaming or touching a single file. Point it at your folders and
start reading.

<table>
<tr>
<td width="33%" valign="top">

### Find anything
Full-text search inside **every** document, including scanned PDFs (offline OCR). Results open at the right page.

</td>
<td width="33%" valign="top">

### Read comfortably
Tabs, side-by-side split view, highlights in four colors, notes, bookmarks, and reading progress that picks up where you left off.

</td>
<td width="33%" valign="top">

### Make it yours
Eleven built-in themes, live color, font and density controls, custom backgrounds, shareable themes and custom CSS.

</td>
</tr>
</table>

## Features

- **One library for everything.** Add any number of folders (subfolders included) and browse them as folders
  or as one collection. Grid and list views, multi-select, and drag and drop from Explorer. Sort and filter by
  type, tag, folder, author, language or year. Shelf notices files that are added, changed or deleted, and a file
  you move or rename keeps its tags, notes and highlights.
- **Full-text search** across the names and contents of every document. Accent- and case-insensitive, finds
  plural and feminine forms (English and French, plus Spanish, Italian and German when your library has them:
  *cheval* also finds *chevaux*), suggests a correction when a misspelled word finds nothing, with phrase and
  prefix matching, Arabic support, and `author:`, `year:` and `lang:` operators.
- **A reader for each format.**
  - **PDF:** continuous or single page, zoom, outline, clickable links, text selection
  - **EPUB:** paginated or scrolled, table of contents, fonts and spacing, right-to-left books
  - **DOCX, Markdown** (with local images) and **plain text** (UTF-8, UTF-16, Windows-1252)
  - **Kindle books without DRM, FictionBook, OpenDocument, RTF and saved web pages** as flowing text, with
    their pictures, headings and metadata
  - **Spreadsheets** (`.xlsx`, CSV) as tables, and **PowerPoint** slides with their speaker notes
  - **Pictures and comics** (`.cbz`): fit to the window, zoom, page through with the arrow keys
- **Tabs and split view.** Browser-style tabs, restored on restart and reorderable by dragging. Read two
  documents side by side: an exam and its correction, a book and your notes.
- **Tutorial videos.** Open a local MP4, M4V or WebM in Shelf. Press **Ctrl+\\** and choose a document for the other pane. Playback depends on the video and audio codecs in the file.
- **Study sessions.** Save open tabs and their split layout under a name from **Study sessions** in the sidebar.
- **Duplicate finder.** Compare file contents, review matching paths, and hide or restore copies in your library. Shelf keeps their files and annotations.
- **Batch OCR.** Select PDFs or pictures in the library and choose **Batch OCR** to queue them with one language and quality preset.
- **Read aloud.** Listen to indexed or OCR text with an installed offline system voice and follow the spoken word in the reader. To listen to just a passage, select the text and choose **Read selection** in the floating toolbar.
- **Highlights and notes.** Highlight PDFs and EPUBs in four colors, annotate highlights, keep notes per
  document, and find everything again on the Highlights page.
- **OCR for scanned PDFs and pictures.** In the reader, open **Text recognition (OCR)**, choose a language and quality preset, and select **Recognize text**. Shelf checks for scanned content even when a page has a selectable footer. Use **Force OCR** for pages the automatic check skips, and select a range or enter pages such as `1, 3–5` to limit the job. Cancel and resume without losing finished pages. English, French, Arabic, and mixed language options work offline. Add other languages from a `.traineddata` file in Settings. [Read about OCR 2.0](PROJECT_DOCUMENTATION/OCR_2_0.md)
- **Bookmarks, progress and statistics.** Resume where you left off. Reading time counts only active reading.
- **Backup and restore.** Save your highlights, notes, tags, collections, progress and settings to one file and
  restore them on this or another computer.
- **Export highlights and notes** as Markdown, ready for Obsidian, Notion or any text editor.
- **Edit metadata.** Correct a document's title, author, publisher, year, language or description in Shelf,
  for one document or for a whole selection at once. Edits stay in Shelf, and clearing a field brings back the
  value read from the file. If you want other programs to see them too, **Write to file** (PDF, EPUB and Word)
  saves them inside the file, after a confirmation and a check of the result.
- **Tags that travel with your files** (optional, per folder). Shelf can keep a small `.shelf.json` file in each
  folder with the tags, favorites, edited metadata and notes of its documents, so they follow the files to
  another computer.
- **Five interface languages:** English, French, Spanish, Italian and German. Shelf follows the system language
  by default; you can change it in Settings → Language. Documents are never translated.
- **Open with Shelf.** Open PDFs, EPUBs, Kindle books, comics and other documents straight from Explorer or your
  Linux file manager.
- **Appearance Studio.** Eleven themes, live customization, local background images, shareable theme files
  and a validated custom-CSS editor. The reading view has its own light, sepia and dark themes.

## Screenshots

<table>
<tr>
<td align="center"><b>Split view</b><br/><img src="SHELF/docs/screenshots/split-view.png" alt="Two documents side by side" /></td>
<td align="center"><b>Search everything</b><br/><img src="SHELF/docs/screenshots/search.png" alt="Search across all documents" /></td>
</tr>
<tr>
<td align="center"><b>EPUB reader</b><br/><img src="SHELF/docs/screenshots/epub-reader.png" alt="EPUB reader" /></td>
<td align="center"><b>Appearance Studio</b><br/><img src="SHELF/docs/screenshots/appearance-studio.png" alt="Appearance Studio" /></td>
</tr>
<tr>
<td align="center"><b>Sakura theme</b><br/><img src="SHELF/docs/screenshots/theme-sakura.png" alt="Sakura theme" /></td>
<td align="center"><b>Retro Terminal theme</b><br/><img src="SHELF/docs/screenshots/theme-retro-terminal.png" alt="Retro Terminal theme" /></td>
</tr>
</table>

<sub>Screenshots show the synthetic sample library generated by <code>scripts/make-sample-library.mjs</code>.</sub>

## Supported formats

| Format | Read | Search | Highlights | Notes |
| --- | :---: | :---: | :---: | --- |
| PDF (`.pdf`) | ✓ | ✓ + OCR | ✓ | Password-protected PDFs open after you enter the password, but their text is not searchable |
| EPUB (`.epub`) | ✓ | ✓ | ✓ | DRM-protected books cannot be opened |
| Word (`.docx`) | ✓ | ✓ | — | Legacy `.doc` is not supported |
| Markdown (`.md`, `.markdown`) | ✓ | ✓ | — | Remote images are never loaded |
| Text (`.txt`) | ✓ | ✓ | — | UTF-8, UTF-16, Windows-1252 |
| Kindle (`.mobi`, `.azw3`, `.azw`) | ✓ | ✓ | — | Books with DRM cannot be opened |
| FictionBook (`.fb2`) | ✓ | ✓ | — | `.fb2.zip` is not supported |
| OpenDocument text (`.odt`) | ✓ | ✓ | — | |
| RTF (`.rtf`) | ✓ | ✓ | — | Only PNG and JPEG pictures are shown |
| Web page (`.html`, `.htm`, `.xhtml`) | ✓ | ✓ | — | No scripts; only pictures saved next to the page load. Not included in folder scans unless you turn it on |
| Excel (`.xlsx`) | ✓ | ✓ | — | Values only (no formulas, charts or formatting). Legacy `.xls` is not supported |
| CSV (`.csv`, `.tsv`) | ✓ | ✓ | — | Not included in folder scans unless you turn it on |
| PowerPoint (`.pptx`) | ✓ | ✓ | — | Slides as laid out (shapes, text, tables, pictures, SmartArt) with speaker notes; charts as placeholders, no animations |
| Pictures (`.jpg`, `.png`, `.gif`, `.webp`, `.bmp`, `.tif`) | ✓ | after OCR | — | Not included in folder scans unless you turn it on |
| Comic (`.cbz`) | ✓ | — | — | `.cbr` is not supported |

Long sheets show their first 5,000 rows; every row is searchable. Web pages, CSV files and pictures are often
not documents you want in your library, so folder scans skip them until you turn them on in *Settings → Library*.
You can always open or drop them one by one.

## Privacy

> **Your files never leave your computer.** Shelf makes no network requests: no telemetry, no remote fonts or
> images. The one exception is the optional update check (below), which is off unless you turn it on.

- **Updates (optional, off by default).** In *Settings → Updates* you can turn on automatic update checks or
  click *Check now*. Shelf then asks GitHub whether a newer release exists, and sends nothing about you or your
  library. On Windows the new installer is downloaded, its SHA-512 checksum is verified, and it is installed when
  you quit or click *Restart now*. The Linux AppImage updates itself the same way. With the `.deb` and `.rpm`
  packages, Shelf only tells you and opens the download page. Shelf never installs an older version.
- Your documents are **read, not changed**. Shelf never moves, renames or deletes them. Removing a folder or
  document from Shelf leaves the original file untouched. Shelf writes in your folders only when you ask it to:
  - the optional `.shelf.json` tag file, for folders where you turn it on. Shelf never overwrites or deletes a
    `.shelf.json` file that it did not write itself.
  - **Write to file** (in a document's details, or when editing a selection), which stores your edited metadata
    inside the document. For a PDF, an update is appended and the original content stays byte for byte in
    front of it. For EPUB and Word
    files, only the metadata part of the file changes. The new file is checked before it replaces the original;
    if anything fails, the original is left as it was.
- The library index, thumbnails, highlights and settings are stored in `%APPDATA%\Shelf` on Windows and
  `~/.config/Shelf` on Linux.
- Every non-local request is blocked by the app itself. OCR language data is bundled or installed from a file
  you choose.
- Web and email links inside documents are never opened inside Shelf. Clicking one shows the full address and
  asks before handing it to your browser or mail app (can be turned off in Settings → Reader). `javascript:`,
  `file:` and app-protocol links are refused.

## Installation

Download the file for your system from the **[latest release](https://github.com/MohamedChebbi123/SHELF/releases/latest)**.

### Windows 10 / 11 (64-bit)

1. Download `Shelf-<version>-Windows-x64.exe` and run it. The installer is per-user (no administrator rights
   needed) and lets you choose the install folder.
2. To open documents with Shelf from Explorer, right-click a file → **Open with → Shelf**.

> [!NOTE]
> If Windows SmartScreen shows **"Windows protected your PC"**, click **More info → Run anyway** if you trust the
> download. The release notes say whether that version's installer is code-signed.

Uninstalling (Settings → Apps) keeps your library data in `%APPDATA%\Shelf`; delete that folder to remove it too.

### Linux (64-bit)

**Debian, Ubuntu, Mint (recommended):** download `Shelf-<version>-Linux-x64.deb`, then in a terminal in the same
folder:

```bash
sudo apt install ./Shelf-<version>-Linux-x64.deb
```

**Fedora, openSUSE:** download `Shelf-<version>-Linux-x64.rpm`, then `sudo dnf install ./Shelf-<version>-Linux-x64.rpm`
(or `sudo zypper install …`).

Start Shelf from your applications menu, or run `shelf`. These packages add Shelf to "Open with" in your file
manager. When a new version is out, *Settings → Updates* tells you and links to its download.

**AppImage (any distribution, no install):** download `Shelf-<version>-x86_64.AppImage`, make it executable
(`chmod +x Shelf-<version>-x86_64.AppImage`) and run it. It updates itself from *Settings → Updates*: the new
version replaces the file. Keep it in a folder you own, such as `~/Applications`. It does not add a menu entry or
file associations by itself.

> [!NOTE]
> On Ubuntu 24.04 and later, the system does not let AppImages use Chromium's sandbox, so the AppImage then runs
> without it (Shelf's own protections still apply). The `.deb` installs a rule that allows the sandbox: prefer it
> on Ubuntu.

Library data is kept in `~/.config/Shelf`.

### Updating and moving to a new computer

- Installing a newer version over an older one keeps your library, highlights and settings.
- To move to another computer, use **Settings → Backup → Back up…**, copy the file over, and use
  **Restore…** there. Documents that are in a different place on the new computer can be relinked.

<details>
<summary><b>Troubleshooting</b></summary>

<br/>

If a library scan seems stuck, Shelf records what it was waiting on in
`%APPDATA%\Shelf\logs\diagnostics.log` (local only; nothing is sent anywhere). Attaching that file to a bug
report helps a lot. It contains file paths from your library, so review it first.

</details>

## Known limitations

- Windows and Linux (x64) only. Shelf is mainly tested on Windows 10/11; the Linux builds are newer, and the `.rpm`
  has not been tested on Fedora yet.
- Unless a release says it is code-signed, the Windows installer is unsigned (SmartScreen warning on first run).
- A PDF highlight can span up to 50 loaded pages. OCR 2.0 adds selectable text and highlights to scanned PDFs and pictures. Older OCR results remain searchable. Reprocess their pages to add word positions. Select native PDF text and OCR text separately when both appear on one page.
- Password-protected PDFs can be read, but Shelf does not save the password, so their text is not indexed for
  search.
- DRM-protected EPUB and Kindle books, `.doc`, `.xls`, `.ppt`, `.ods`, `.odp`, `.cbr` and other formats are not
  supported. Kindle, FictionBook, OpenDocument, RTF, web pages, spreadsheets and slides are shown as flowing text:
  page layout, fonts and colors, formulas, charts and animations are not reproduced.
- Files with identical content at different paths are imported as separate documents.
- A moved or renamed file is recognized only when it stays inside your library folders and exactly one old entry
  matches it. Otherwise it appears as a new document, and the old entry (shown as missing) can be relinked.
- Arabic search matches attached articles and prepositions, but there is no full morphological stemming.
- Word forms are matched for English and French, and for Spanish, Italian and German when documents in your
  library are marked with that language (or the interface uses it). Other languages match exact words and
  prefixes. Spelling suggestions only consider words that start with the same letter.
- Write to file: PDFs hold title, author and description (subject), Word files hold title, author, language
  and description, and EPUBs hold every field. Other edits stay in Shelf. Encrypted PDFs are refused. In a PDF,
  Shelf updates both the document information and the XMP metadata.
- Reading statistics do not count "pages read" for EPUB books (pagination depends on the window size).

## Development

<details>
<summary><b>Build from source</b></summary>

<br/>

Requirements: Windows, [Node.js](https://nodejs.org) 22 or newer (CI uses Node 24) and npm. No C++ toolchain
is needed: the native modules (`better-sqlite3`, `@napi-rs/canvas`) ship prebuilt binaries.

The app lives in the [`SHELF/`](SHELF) folder:

```bash
cd SHELF
npm ci               # install dependencies
npm run dev          # start Shelf with hot reload (F12 opens DevTools in development builds)
npm run typecheck    # TypeScript checks (main process + renderer)
npm test             # unit tests
npm run build        # production build into out/
npm start            # run the production build
npm run dist         # build the Windows installer into release/
```

Dependency install scripts are disabled in `.npmrc` (better-sqlite3 and @napi-rs/canvas use prebuilt binaries,
and npm would otherwise try to compile better-sqlite3). Electron downloads its binary the first time you run
`npm run dev`, `npm run build` or `npm run dist`.

A realistic library to develop against (synthetic content only):

```bash
node scripts/make-sample-library.mjs sample-library               # PDF, EPUB, DOCX, Markdown, TXT, edge cases
node scripts/make-sample-library.mjs sample-library --many 3000   # plus 3,000 notes for performance work
node scripts/make-test-epubs.mjs test-epubs                       # valid, malformed, DRM and garbage EPUBs
node scripts/make-test-pdfs.mjs test-pdfs                         # scanned, mixed, empty and corrupted PDFs
```

</details>

<details>
<summary><b>Tests</b></summary>

<br/>

- `npm test` runs the unit tests in `tests/` with Node's built-in test runner: database migrations and
  integrity, search parsing (including Arabic), text decoding, theme import sanitization and the custom-CSS
  security guard.
- `scripts/drive.mjs` drives the real application with Playwright for end-to-end checks. Each line of a
  commands file is one step (`click`, `type`, `press`, `ss` screenshot, `eval`, `invoke` an IPC channel, …):

  ```bash
  npm run build
  node scripts/drive.mjs steps.txt --fresh                                       # development build
  SHELF_EXE=release/win-unpacked/Shelf.exe node scripts/drive.mjs steps.txt      # packaged build
  ```

  `SHELF_USER_DATA` selects an isolated profile folder (default `.e2e-profile`), `SHELF_ARGS` adds
  command-line flags (e.g. `--safe-mode`), and `SHELF_TEST_STALL_ONCE=<file>` makes the indexer stall once to
  exercise its watchdog.

</details>

<details>
<summary><b>Project structure</b></summary>

<br/>

```
electron/
  main/
    index.ts            app lifecycle, window, security hardening, shelf:// protocol
    db/                 SQLite connection + numbered migrations (backup before upgrade, FK-checked)
    ipc/register.ts     every IPC handler; sender verification + zod validation
    services/           library (folders, scanner, indexing queue, watcher), documents, search (FTS5),
                        organize, annotations, ocr, stats, content, settings, appearance
    indexer/            worker thread: text extraction (pdf.js, mammoth, EPUB), thumbnails/covers
    formats/            converters to HTML + text: web pages, ODT, RTF, FB2, Kindle, CSV/XLSX, PPTX; pictures and comics
    ocr/worker.ts       worker thread: page rendering + Tesseract recognition
  preload/index.ts      narrow contextBridge API with a fixed channel whitelist
shared/                 types + the IPC contract shared by main and renderer
src/                    React renderer (Zustand stores, Tailwind, Radix UI)
  components/           sidebar, library, reader, highlights, stats, search, settings, appearance, dialogs, ui
  themes/               theme engine (tokens, runtime, contrast, CSS guard) and the built-in presets
tests/                  unit tests (node --test)
scripts/                sample-data generators, the Playwright driver, icon and license-notice generators
```

</details>

<details>
<summary><b>Architecture notes</b></summary>

<br/>

- **Data.** One SQLite database (WAL mode) with an FTS5 index over page text. Schema changes are numbered
  migrations; before upgrading, the database is copied to `shelf.db.v<N>.bak` and each migration commits only
  if the foreign-key check passes.
- **Indexing** runs in up to three worker threads, each with a stall watchdog. PDF highlights store text offsets plus the quoted
  passage, so they survive zoom changes and re-indexing.
- **Theming.** Every color, font, size and effect is a `--shelf-*` CSS custom property; components expose stable
  `data-shelf="…"` hooks for themes and custom CSS.
- **Security.** See [SECURITY.md](SECURITY.md) for the security model and how to report vulnerabilities.

</details>

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. For security issues, see
[SECURITY.md](SECURITY.md).

If you find Shelf useful, **star the repo**. It helps other people discover it.

## License

Shelf is released under the [MIT License](LICENSE). Third-party components and their licenses are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<div align="center">
<br/>
<sub>Made for people with too many PDFs.</sub>
</div>
