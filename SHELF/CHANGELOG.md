# Changelog

All notable changes to Shelf. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- On Linux (.deb), a new version now downloads inside Shelf: click **Download** in Settings → Updates (or in the notice), watch the progress bar, then **Install and restart**. The file comes from the GitHub release, its checksum is verified, and installing asks for your password through the system prompt.

### Improved

- Word documents (.docx) now open as pages that look like the original: fonts, colours, alignment, spacing, table borders and shading, numbered lists, headers and footers, and footnotes. Zoom scales the pages. A document that cannot be laid out this way still opens in the simple view.
- PowerPoint presentations (.pptx) now open as slides that look like the original: every shape in its place with its outline, fill and line, the slide background and the template's graphics, text with its fonts, colours, bullets and spacing, tables with their style, pictures (cropped, round), groups and SmartArt. Speaker notes follow each slide, and zoom scales the slides. Charts show as a labelled box, and pictures in formats Chromium cannot show (EMF, WMF) are left out.

## 0.13.1

### Improved

- Read-aloud highlights the current word in the reader and playback panel.
- Select a passage and choose **Read selection** to listen to just that text.

## 0.13.0

### Added

- Watch local MP4, M4V, and WebM tutorials beside a document in split view. Playback depends on the codecs available to Shelf.
- Save open tabs and their split layout as a named study session.
- Find duplicate files by content, review their paths, and hide or restore copies while keeping their annotations and files.
- Read PDF, EPUB, and OCR text aloud with an installed offline system voice.
- Queue OCR for multiple PDFs or pictures with one language and quality preset. Track, cancel, and retry jobs from the OCR queue.
- Search document text, highlights, and notes. Expand document results to find individual passages and copy local links to passages or highlights.
- Open **Getting started** for tutorials and on-page guides in the app.

### Improved

- OCR recognizes scanned content on pages with selectable text, supports page ranges and quality presets, and offers selectable text and highlights for newly recognized PDFs and pictures.
- OCR preserves completed pages across cancellation and restart, handles stalled workers, and supports mixed-language recognition and optional local language files.
- Search results show more precise positions in PDFs, EPUBs, spreadsheets, and presentations. Note exports can include local links back to Shelf.

## 0.12.0

### Added

- Resize split view across up to four documents and restore the layout when Shelf reopens.
- Rotate the reading view for PDFs, pictures, and comics in 90-degree steps.
- Change keyboard shortcuts, clear individual bindings, or restore defaults from Settings.
- Save the current library filters and sort as a sidebar view that updates when the library changes.
- Highlight and annotate Word and Markdown documents, browse those highlights, and export them to Markdown.

### Improved

- Adjust EPUB text size, font, weight, spacing, alignment, reading width, and theme for one book or all books.
- EPUB page arrows are visible, Page Up and Page Down scroll within a chapter before crossing its boundary, and paragraph alignment follows the text direction.
- Search results open the matching PDF page, EPUB chapter, Excel sheet, or PowerPoint slide. Shelf saves the reading position when you follow a result.

## 0.11.1

### Changed

- **Shelf follows your system's light or dark mode** on a new install, instead of always starting dark. If you
  already use Shelf, nothing changes: the theme you see stays as it is. You can still pick light, dark or system in
  *Settings → Appearance*.
- The Linux AppImage is now called `Shelf-<version>-x86_64.AppImage`, as AppImage tools expect. AppImages from
  0.11.0 still update to it from *Settings → Updates*.

### Fixed

- **A library folder with no documents now says why.** Instead of an empty page, Shelf tells you what the folder
  holds, for example *"only 38 files of other kinds (.java, .class, .iml)"*, which kinds of documents Shelf opens,
  and whether pictures, web pages or CSV files there are waiting to be turned on in *Settings → Library*.

### Development

- New IPC channel `folders:otherFiles` (read-only, bounded to 20,000 entries, same rules as folder scans, refuses
  paths outside the library folder). `settleDefaultTheme()` runs once at startup and keeps `dark` for libraries
  from before 0.11.1 that never stored a theme. 171 tests; both checked in the real app.

## 0.11.0

This release brings together the work planned for 0.9.0 and 0.10.0, which were not published on their own.

### Added

- **Many more formats.** Shelf now opens, indexes and searches:
  - **Kindle books without DRM** (`.mobi`, `.azw3`, `.azw`), with their pictures, title, author and cover. Books
    with DRM are recognized and refused with a message; Shelf does not remove DRM.
  - **FictionBook** (`.fb2`): sections, poems, epigraphs, notes, pictures and cover.
  - **OpenDocument text** (`.odt`) and **RTF** (`.rtf`): styles, lists, tables, notes and pictures.
  - **Saved web pages** (`.html`, `.htm`, `.xhtml`): no scripts run, and only pictures saved next to the page load.
  - **Excel workbooks** (`.xlsx`) and **CSV files** (`.csv`, `.tsv`) as tables, one heading per sheet. Dates are
    shown as dates; long sheets show their first 5,000 rows, and every row is searchable.
  - **PowerPoint presentations** (`.pptx`): each slide with its title, text, tables, pictures and speaker notes, in
    presentation order (hidden slides are left out). Search finds text on any slide.
  - **Pictures** (`.jpg`, `.png`, `.gif`, `.webp`, `.bmp`, multi-page `.tif`) and **comics** (`.cbz`) in a new
    picture reader: fit to the window, zoom, page through with the arrow keys. Comics read their title, series and
    author from `ComicInfo.xml`.
- **OCR for pictures.** A photo or scan of a page can be recognized, offline as for PDFs, and its text becomes
  searchable.
- **Choose which optional types folder scans include.** Web pages, CSV files and pictures are often not documents
  you want in your library, so folder scans skip them until you turn them on in *Settings → Library*. You can
  always open or drop them one by one.
- The sidebar lists each type that your library holds.
- Kindle books, FictionBook books, comics, OpenDocument texts and RTF documents can be opened with Shelf from
  Explorer or your Linux file manager.
- **In-app updates (optional, off by default).** *Settings → Updates* has *Check for updates automatically* and
  *Check now*. When a newer version exists, Shelf downloads it from the GitHub release, verifies its SHA-512
  checksum and installs it when you quit, or right away with *Restart now*: on Windows, and with the Linux
  AppImage. With the `.deb` and `.rpm`, Shelf says that a newer version exists and opens its download page (it does
  not replace a system package itself). Only newer versions are ever installed; Shelf sends nothing about you or
  your library. This is the only network access in Shelf, and it stays off unless you turn it on.
- **Two more Linux downloads.** Next to the `.deb` (still recommended for Debian, Ubuntu and Mint):
  - an **AppImage** that runs on any distribution without installing and updates itself. It does not need
    `libfuse2`.
  - an **`.rpm`** for Fedora and openSUSE.

### Changed

- The library database is upgraded to version 8 when you first start this version (a backup of the old one is
  kept next to it). Earlier versions of Shelf cannot open the upgraded library.
- Releases also publish `latest.yml`, `latest-linux.yml` and the Windows installer's blockmap, which installed
  copies use to update. The checksums in the release notes list only the downloads.

### Fixed

- Arrows and ellipses that showed as garbled characters in the 0.7.0 changelog (and its release notes).

### Notes

- On Ubuntu 24.04 and later, the AppImage starts without Chromium's sandbox, because the system does not allow
  it for AppImages (it would not start at all otherwise). The `.deb` installs a rule that allows the sandbox.

### Development

- Converters in `electron/main/formats/` turn each new format into HTML for the reader and text for search; the
  indexer worker and the reader share them. New libraries: htmlparser2 (web pages), utif2 (TIFF),
  @lingo-reader/mobi-parser (Kindle) and electron-updater.
- `npm run dist:linux` builds the `.deb`, AppImage and `.rpm` (needs `rpm` installed for the `.rpm`). A release
  job starts the AppImage and the installed `.deb` on Ubuntu 24.04 (without `libfuse2`) and stops the release if
  either does not start (`.github/scripts/linux-smoke.sh`).
- 168 unit tests: every converter (including a MOBI book built byte by byte and a DRM-locked one), the optional
  scan types, migration 8 with data, and the updater (version comparison, check → download → ready → install,
  errors, the Linux page check, which copies install updates, the automatic schedule).
- Tested in the real app: every new format (reading, metadata, thumbnails, search, picture OCR, multi-page TIFF,
  comics, the DRM message); the Windows update flow against a local server, including a download whose checksum
  does not match (refused); on Ubuntu 26.04 (WSL), the three Linux packages: the AppImage started without
  `libfuse2`, with the sandbox and without it when user namespaces were blocked (the Ubuntu 24.04 situation), and
  updated itself from 0.11.0 to 0.11.1 from a local server; the `.deb` installed, started and links to the download
  page. The `.rpm` was inspected but not installed (no Fedora system).

## 0.8.0

### Added

- **Password-protected PDFs open in Shelf.** The reader asks for the password; a wrong one says so and asks again.
  Shelf keeps the password in memory until you quit, so other tabs of the same document open without asking, and
  never saves it. The text of a protected PDF is still not indexed, so it does not appear in search results.
- **Highlights across pages in PDFs.** Select from one page into the next (up to 50 pages) and the passage becomes
  one highlight: one color, one note, one entry in the lists and in exports, shown as "Pages 3–4". Each page draws
  its part, and clicking any part edits the whole highlight. Older versions of Shelf show such a highlight on its
  first page only.

### Development

- Unit tests for splitting a multi-page highlight into its pages and for the page range in exports (123 tests).

## 0.7.0

### Added

- **Filter and sort by author, language and year.** The Filter menu lists the authors, languages and decades
  in your library (with counts), and the Sort menu has *Author* and *Year*. Your edited values are used, and
  `fr` also matches `fr-FR`.
- **Search operators**: `author:hugo`, `author:"victor hugo"`, `year:1862`, `year:1850-1870` and `lang:fr`
  narrow a search (also in French, Spanish, Italian and German: `auteur:`, `année:`, `langue:`…). On their own
  they list every matching document.
- **Edit details of several documents at once**: select documents, then *Edit details* in the selection bar.
  Only the fields you change (author, publisher, year, language) are applied. You can also write them into the
  files in the same step.
- **Spanish, Italian and German word forms** in search (`libro` finds `libros`, `amica` finds `amiche`, `Kind`
  finds `Kinder`). They are used when documents in your library are in that language, or when Shelf's interface
  is, so English words are never changed by German or Spanish endings.
- **Links in PDFs work**: table-of-contents entries and references jump to their page, and web and email links
  open in your browser or mail app after the usual confirmation.
- **Moved or renamed files keep their tags, notes, highlights and reading position.** When a file disappears and
  a file with the same content appears elsewhere in your folders, Shelf moves the existing entry instead of
  adding a new one. It does this whether the change happened while Shelf was running or closed. It recognizes
  the file by a fingerprint of its content (or, for documents indexed before this version, by size and date).
  When the match is not certain, nothing is merged.
- **Faster first indexing**: several documents are read in parallel (up to 3, depending on your processor), and
  recently opened documents are indexed first.
- Release builds can be **code-signed** for Windows (see CONTRIBUTING.md).
- **Removed files stay removed.** "Remove from library" on a file inside one of your folders now also keeps
  later scans from adding it back. *Settings → Library* shows how many files each folder has removed, and lets you
  restore them one by one or all at once. Adding the file yourself (drag and drop, *Open with*, *Open documents*)
  also brings it back.
- Documents indexed by earlier versions get their content fingerprint in the background while Shelf is idle, so
  moved files are recognized reliably for them too.

### Changed

- Sorting by name ignores accents: "École" now comes after "Dickens" instead of after "Zola". The same applies to
  folders, tags and collections.
- **Write to file** for PDFs also updates the PDF's XMP metadata, which most PDF readers show in preference to the
  document information. It is updated in the same incremental update, so the original bytes are still kept
  unchanged. A PDF whose XMP metadata cannot be located safely is refused instead of being half updated.
- *Settings → Default sorting* offers every sort order, including *Author* and *Year*.
- Files and folders can only be added from the renderer when the user dropped them; native dialogs and *Open
  with* are unchanged. A compromised page could otherwise have asked Shelf to add any file on disk.

### Fixed

- Indexing: a worker that could not start no longer stops the whole run; a document relinked or changed while it
  was being indexed is indexed again instead of keeping the old file's text; *Refresh* clicked while a scan is
  being cancelled now runs.
- Images in Markdown documents can no longer be served through a symbolic link or junction that points outside
  the document's folder.
- Resetting the settings now also switches dialogs and messages to the reset language right away.
- The theme preview bar ("Previewing …") is translated.
- Quitting during OCR could raise a "Database is not open" error from a late progress update.
- The library subtitle could show stale folder totals; the PDF fit-to-width zoom was recomputed on every render.

### Development

- ESLint (`npm run lint:install`, then `npm run lint`), with typescript-eslint and the React hooks rules; CI runs it
  and now runs the checks on Ubuntu as well as Windows.
- New unit tests for the scanner's worker pool, the OCR queue, tag-file writing, removed files, the fingerprint
  backfill, `shelf://asset` confinement, path grants, and a check that every interface text is translated in
  each language. No more `MODULE_TYPELESS_PACKAGE_JSON` warnings in tests.

## 0.6.0

### Added

- **Search finds other forms of a word**: plural and feminine forms in English and French (`cheval` also finds
  `chevaux`, `grand` finds `grandes`, `city` finds `cities`). Only inflections are matched, never derived
  words (`nation` does not find `national`), and words in quotes are still matched exactly. Nothing is
  re-indexed: forms are looked up among the words already in your library.
- **"Did you mean…?"**: when a search finds nothing and a word looks misspelled, Shelf suggests a close word
  from your library (`prarie` → `prairie`); one click runs the corrected search.
- **French elision** in searches: `l'école`, `d'eau`, `qu'il`… search for the word itself.
- **Year and description** metadata. They are read from EPUB files (date, description), PDFs (subject) and
  Word files (description), can be edited in Details like the other fields, and travel in `.shelf.json` tag files.
- **Write to file** (Details, opt-in, one document at a time): saves your edited metadata inside the document
  so other programs see it too. EPUB: title, author, publisher, year, language and description. PDF: title,
  author and description. Word: title, author, language and description. Shelf asks first, saying exactly
  what changes. It builds the new file, reads it back and checks it, and only then replaces the original;
  otherwise the original stays as it was. A PDF gets an incremental update, so its original bytes are kept
  unchanged and signatures stay verifiable. In an EPUB or Word file, only the metadata part changes.
  Encrypted PDFs and DRM-protected EPUBs are refused.
- PDFs: the author is now read from the file (placeholders such as "Administrator" are ignored).
- Word: title, author and language are read from the document properties when the file has them.

### Fixed

- Searching for several Arabic words at once failed with "Search expression could not be processed."

## 0.5.1

### Added

- **See which documents search can't find**, without opening Details. Thumbnails (and rows in the list view)
  show a small marker on documents whose content is not searchable: "No text" (for example a scanned PDF that
  has not been through OCR yet), "Unreadable" (the file could not be read) or "Waiting" (not indexed yet).
  Hover it for the reason. Documents without a marker are searchable, and the marker disappears once OCR has
  recognized the text.
- **"Not searchable" filter** in the library's Filter menu, to list all of these documents at once.

## 0.5.0

### Added

- **Edit metadata**: title, author, publisher and language can be edited from a document's Details. Edits are
  stored in Shelf's database only (the file is never modified), survive re-indexing, and clearing a field restores
  the value read from the file. Library filtering and search also match edited titles and authors.
- **Back to search results**: a document opened from a search result shows a "← Results" button in its toolbar;
  it (or `Ctrl+Shift+F`) reopens the search with the same query, filters and the opened result selected.
- **Open with…** (Windows): document context menu and Details open the system application chooser, for editing
  or converting a file in another program.
- **Interface languages**: English, French, Spanish, Italian and German, in Settings → Language. The default,
  "System language", uses the system language when Shelf has it, and English otherwise. Dates, numbers, file
  sizes and keyboard key names follow the chosen language. Documents are never translated.
- **Tag file next to your documents** (opt-in, per library folder): in Settings → Library or the folder's
  context menu, "Save tags next to files" keeps a `.shelf.json` file in each folder. It holds the tags, favorite
  flag, edited metadata and notes of the documents in that folder, so they travel with the files (another
  computer, a reinstall). Shelf's database stays the reference. A tag file is only read for documents that have
  no Shelf data yet, and it is rewritten whenever that data changes. Turning the option off leaves existing
  files in place. A `.shelf.json` file written by another program is never overwritten or deleted.

### Changed

- The sidebar keeps the folder, collection or view you came from highlighted while a document is open.
- New installs default the OCR language to the system language when it is bundled (French, Arabic), otherwise
  English. Settings → OCR now states that English, French and Arabic are built in and need no download.

### Fixed

- The Windows and Linux packages no longer include the source code, tests and build files (`electron/`, `src/`,
  `tests/`, `scripts/`, `docs/`…) next to the app; only the built app is installed. The installer is smaller.
- Error messages for damaged, protected or unreadable files (EPUB, PDF, Word) and OCR failures are shown in the
  interface language instead of always in English.
- Dates in the reading statistics chart and counts in the sidebar, statistics and Details follow the interface
  language.
- Windows file associations are registered under Shelf's own names (`Shelf.PDF`, `Shelf.EPUB`…) instead of
  generic ones (`PDF document`…), so installing or uninstalling Shelf can no longer overwrite or remove another
  program's registration that happens to use the same generic name.
- Linux: the package no longer installs its own definitions of the PDF, text, Markdown, EPUB and Word file types,
  which replaced their system-wide icons and named Markdown files with an invalid pattern. Shelf is still offered in
  “Open with” for these files.

## 0.4.0

### Added

- **Backup and restore** (Settings → Backup): save your whole library — highlights, notes, tags, collections,
  bookmarks, reading progress, statistics, settings and themes — to one `.shelfbackup` file, and restore it on
  this or another computer. Backups are checked before anything is replaced, Shelf asks for confirmation, and
  the previous library is kept as `shelf.db.before-restore.bak`. Your documents are never part of a backup.
- **Export highlights and notes** as Markdown from the Highlights page. The export follows the current filters
  (search, colors, document, date), groups highlights by document in reading order, and includes their notes.
- **Open documents from Windows and Linux**: Shelf appears under "Open with" for PDF, EPUB, DOCX, Markdown and
  text files. Opening a document adds it to the library and shows it in a new tab, also while Shelf is running.
- **Reset settings** (Settings → Storage) restores every setting to its default without touching your library.
- Linux (Debian/Ubuntu) `.deb` package, published with every release.

## 0.3.1

### Added

- **Split view**: read two documents side by side — from the reader toolbar, `Ctrl+\`, a tab's or document's
  context menu, the command palette, or by dragging a tab onto the left or right half of the reading area.
  Resizable divider, swap sides, independent zoom/scroll/search per side; the split is restored on restart.
- Tabs can be reordered by drag and drop.
- Arabic search matches words with attached articles and prepositions (`مكتبة` finds `المكتبة`).
- Unit test suite (`npm test`), GitHub Actions CI, sample-library generator, third-party license notices.

### Fixed

- Security: custom-CSS selector checks could be bypassed with quoted, spaced, case-flagged or partially
  matching attribute selectors (e.g. `[role="dialog"]`), allowing custom CSS to hide dialogs.
- Security hardening: downloads are refused, permission checks are restricted like permission requests,
  oversized OCR language files are rejected; a vulnerable transitive `@xmldom/xmldom` (via epub.js) is
  replaced by the patched version.
- PDF page canvases are released immediately when pages leave the view (renderer memory no longer grows by
  ~12 MB each time a PDF is opened and closed).
- Closing an EPUB right after opening it no longer throws an error.
- Appearance Studio header no longer collapses at the minimum window size.
- Library scanning can no longer hang forever on a file-system call: every call is bounded; an unresponsive path is
  skipped and reported, and a blocked file-system thread pool is detected and the scan finished synchronously.
  A diagnostics report is written to `logs/diagnostics.log` when a scan stops making progress.
- One folder failing to scan no longer stops the other folders and indexing.
- Documents inside a folder that could not be read during a rescan are no longer marked as missing.
- Shelf no longer rescans a folder because it read the files itself (Windows reports access-time changes).
- EPUB: closed books are released (an epub.js window listener kept every closed book's view manager alive), and
  the load timeout no longer keeps a closed book in memory.
- EPUB: web links work (they were silently blocked by the sandbox); `javascript:`, `file:` and app links no
  longer cause errors.
- External links ask for confirmation, showing the full address (Settings → Reader → "Ask before opening web
  links", on by default). Malformed anchors in DOCX/Markdown no longer throw.
- Library toolbar switches to compact icon buttons in narrow windows instead of squeezing the filter field.

## 0.3.0

### Added

- **Appearance Studio** with ten built-in themes plus Classic, live previews, preview-before-apply, live token
  editing with resets, contrast warnings, local backgrounds, profiles (export/import), and a validated
  custom-CSS editor with automatic recovery (`Ctrl+Alt+Shift+R`, `--safe-mode`).
- Reader appearance independent of the app theme (reading theme, fonts, spacing, alignment, PDF page tone).

## 0.2.0

### Added

- EPUB support (reader, metadata, covers, search, bookmarks, highlights).
- PDF and EPUB highlights with notes, document notes and a central Highlights page.
- Offline OCR for scanned PDFs (English, French, Arabic built in).
- Reading statistics based on active reading time.
- Folder browsing with subfolders.

### Changed

- Database schema version 2 (automatic migration with backup).

## 0.1.0

- First version: folder library, full-text search, PDF/DOCX/Markdown/TXT readers, tabs, favorites, tags,
  collections, bookmarks and reading progress.
