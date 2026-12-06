# Shelf — API Reference (IPC and `shelf://`)

Shelf has **no HTTP API**. Its "API" is the Electron IPC contract between renderer and main process, defined in
`SHELF/shared/ipc.ts` (types + whitelists) and implemented in `SHELF/electron/main/ipc/register.ts`.

## Conventions
- Renderer calls `api(channel, ...args)` (`src/lib/api.ts`) → `window.shelf.invoke` (preload) → `ipcMain.handle`.
- **Authentication/authorization**: none (single local user). Every handler first checks that the sender frame URL is
  trusted (`shelf://app/…`, or the dev server URL in development); otherwise it throws `Untrusted IPC sender`.
- **Validation**: arguments are a zod tuple. On failure the error message is the schema's own message if it ends with
  a period (e.g. "Name cannot be empty."), otherwise `Invalid request (<channel>).`
- **Errors**: thrown `Error`s reject the promise; messages are user-facing, translated with `t()`.
- Common schemas: `id` = positive int · `ids` = array of id (≤ 100,000) · `name` = trimmed string 1–120 ·
  `color` = `#rrggbb` or null · `docType` = `pdf|docx|txt|md|epub` · `hlColor` = `yellow|blue|green|pink` ·
  `absPath` = string 3–4096.
- Side effects column: **N** = `notifyChanged(scopes)` broadcast; **S** = sidecar files marked dirty.
- Types (`DocumentRecord`, `Settings`, …) are in `SHELF/shared/types.ts`.

## Invoke channels (request → response)

### App
| Channel | Args | Returns | Notes |
|---|---|---|---|
| `app:info` | – | `AppInfo` {name, version, electron, chrome, node, dbPath, userData, safeMode} | |
| `app:stats` | – | `StorageStats` {documents, folders, textBytes, dbBytes, thumbBytes, missing, failed, types} | `types` (0.10.0): document types present, for the sidebar |
| `app:titlebar` | {color ≤32, symbolColor ≤32} | void | Windows only |
| `app:fullscreen` | boolean? | boolean (new state) | toggles when omitted |
| `app:zoom` | number 0.7–1.4 | void | interface scale |
| `app:takeLaunchDocuments` | – | number[] | marks renderer ready; returns OS-opened doc ids |

### Backup
| `backup:create` | – | `BackupSummary` or null (cancelled) | save dialog |
|---|---|---|---|
| `backup:restore` | – | boolean | open dialog → stage → confirm → relaunch |

### Appearance
| Channel | Args | Returns |
|---|---|---|
| `appearance:get` | – | `AppearanceState` |
| `appearance:set` | `appearanceSchema` (tokens must be known keys, ≤ 80) | `AppearanceState` |
| `appearance:pickBackground` | – | stored file name or null |
| `appearance:exportFile` | kind `css|theme`, name ≤120, content ≤600,000 | boolean |
| `appearance:importFile` | kind `css|theme` | file text or null |

### Settings and session
| `settings:get` | – | `Settings` |
|---|---|---|
| `settings:set` | `settingsPatchSchema` (partial, strict) | `Settings` (restarts watchers if `autoRefresh` changed; reschedules update checks if `checkUpdates` changed) |
| `settings:reset` | – | `Settings` (keeps recentSearches, sidebar layout) |
| `session:get` | – | `SessionState` or null |
| `session:set` | `sessionSchema` (≤ 100 tabs, split ratio 0.2–0.8) | void |

### Updates (0.9.0, `services/updater.ts`)
| Channel | Args | Returns |
|---|---|---|
| `update:status` | – | `UpdateStatus` {state unsupported/idle/checking/none/available/downloading/ready/error, current, version, percent, canInstall, checkedAt, error} |
| `update:check` | – | `UpdateStatus` (Windows starts downloading a newer version in the background) |
| `update:install` | – | void; quits and installs the downloaded version (throws when none is ready) |
| `update:openPage` | – | void; opens the release page found by the check, or the releases list |

No argument comes from the renderer: versions, files and URLs are decided in main.

### Folders and scanning
| Channel | Args | Returns | Side effects |
|---|---|---|---|
| `folders:list` | – | `FolderRecord[]` (with docCount, excludedCount) | |
| `folders:pick` | – | last added `FolderRecord` or null | dialog, multi-select |
| `folders:add` | absPath | `FolderRecord` | N, scan, watch. Refused unless the path was granted by a drop (see `paths:grant`) |
| `folders:remove` | id | void | N; DB rows only |
| `folders:refresh` / `folders:refreshAll` | id / – | void | queue scan |
| `folders:tree` | id | string[] (rel dirs) | |
| `folders:children` | id, dir ≤4096 | `SubfolderEntry[]` {name, path, docCount} | |
| `folders:otherFiles` | id, dir ≤4096 | `FolderOtherFiles` {other, extensions, optional, partial} | 0.11.1: explains an empty folder view; read-only walk with the scan's rules, ≤ 20,000 entries; refuses paths outside the folder |
| `folders:open` | id | void | `shell.openPath` |
| `folders:setSidecar` | id, boolean | `SidecarResult` {imported, written, failed} | N |
| `folders:excluded` | id | `ExcludedFile[]` {path, relPath, excludedAt, exists} | files removed from the library (m7) |
| `folders:unexclude` | id, absPath[] ≤100 000 \| null | void | N, rescan; null = restore all |
| `scan:cancel` | – | void | terminates workers |
| `scan:status` | – | `ScanProgress` | |

### Documents
| Channel | Args | Returns | Side effects |
|---|---|---|---|
| `docs:query` | `DocumentQuery` {nav: all/recent/favorites/reading/missing, types?, folderId? (0 = standalone), dir?, dirExact?, tagIds? ≤50, collectionId?, favoritesOnly?, unsearchableOnly?, author? ≤500, language? ≤64, yearFrom?/yearTo? 0–9999, text? ≤300, sort} | `DocumentRecord[]` | |
| `docs:facets` | – | `LibraryFacets` {authors ≤200, languages ≤50, decades} | 0.7.0 |
| `docs:get` | ids | `DocumentRecord[]` | chunks of 500 |
| `docs:details` | id | `DocumentDetails` {document, fileMetadata, userMetadata, tags, collections, progress, textLength, textPages, ocrPages, ocr} | |
| `docs:favorite` | ids, boolean | void | N, S |
| `docs:setMetadata` | id, patch {title/author/publisher/year/language/description: string\|null} (strict) | `DocumentDetails` | N, S |
| `docs:setMetadataMany` | ids, patch | number changed | N, S (0.7.0) |
| `docs:writeMetadataToFile` | id | `DocumentDetails` | writes file, reindex, N, S |
| `docs:writeMetadataToFiles` | ids | `BulkWriteResult` {written: id[], skipped: number, failed: {id, name, message}[]} | reindex written, N, S (0.7.0) |
| `docs:remove` | ids | void | N; DB rows + thumbnails |
| `docs:reindex` / `docs:reindexAll` | ids / – | void | status → pending |
| `docs:opened` | id | void | `last_opened_at` |
| `docs:relink` | id | `DocumentRecord` or null | dialog; same type required |
| `docs:openExternal` | id | void | default app |
| `docs:openWith` | id | void | Windows chooser; elsewhere default app |
| `docs:showInFolder` | id | void | |
| `docs:copyPath` | ids | void | CRLF-joined paths to clipboard |
| `docs:pickFiles` | – | `DocumentRecord[]` | dialog, adds files |
| `docs:addFiles` | absPath[] ≤500 | `DocumentRecord[]` | throws on unsupported type/missing file, and unless every path was granted by a drop |
| `docs:pdfData` | id | Uint8Array | PDF only, ≤ 1 GB |
| `docs:epubData` | id | Uint8Array | EPUB only, ≤ 1 GB |
| `docs:content` | id | `DocContent` {kind: html (DOCX and the 0.10.0 converted formats, + warnings, `assets` for web pages) \| markdown \| text (+encoding)} | text ≤ 64 MB; converted files ≤ 300 MB |
| `docs:images` | id | {count} | 0.10.0, pictures and comics: number of pages (TIFF pages, comic pages) |
| `docs:image` | id, index | {data: Uint8Array, mime} | 0.10.0: one page; TIFF pages are converted to PNG in main (larger ones scaled down) |

### Progress, history, bookmarks
| `progress:get` | id | `ReadingProgress` or null |
|---|---|---|
| `progress:clearAll` | – | void (N) |
| `history:clearRecent` | – | void (N) |
| `bookmarks:list` | docId | `Bookmark[]` |
| `bookmarks:add` | {documentId, page ≥1\|null, position 0–1\|null, location ≤2000?, label ≤200} | `Bookmark` |
| `bookmarks:rename` | id, label ≤200 | void |
| `bookmarks:remove` | id | void |

### Tags and collections
| `tags:list` | – | `Tag[]` (with counts) |
|---|---|---|
| `tags:create` | name, color | `Tag` (N) |
| `tags:update` | id, {name?, color?} | void (N, S on rename) |
| `tags:delete` | id | void (N, S) |
| `tags:assign` | ids, tagId, boolean | void (N, S) |
| `collections:list` / `create(name)` / `rename(id,name)` / `delete(id)` | | `Collection[]` / `Collection` / void / void (N) |
| `collections:add(id, ids)` / `removeDocs(id, ids)` | | void (N) |
| `collections:ofDocs(ids)` | | ids of collections that contain **all** the given documents |

### Highlights and notes
| `highlights:list` | docId | `Highlight[]` |
|---|---|---|
| `highlights:query` | {text? ≤300, documentId?, colors? ≤4, since?} | `HighlightWithDoc[]` (≤ 2000) |
| `highlights:add` | {documentId, page, location 2–16,000 (multi-page PDF anchors), text 1–20,000 ("Select some text to highlight."), color, note?} | `Highlight` (N) |
| `highlights:update` | id, {color?, note? ≤20,000} | `Highlight` (N) |
| `highlights:remove` | id | void (N) |
| `highlights:export` | query, {includeNotes} | file path or null; throws "There is nothing to export." |
| `notes:list` | docId | `DocumentNote[]` |
| `notes:add` / `notes:update` | docId\|id, body 1–50,000 ("A note cannot be empty.") | `DocumentNote` (N, S) |
| `notes:remove` | id | void (N, S) |

### OCR
| `ocr:languages` | – | `OcrLanguage[]` {code, name, bundled} |
|---|---|---|
| `ocr:installLanguage` | – | `OcrLanguage` or null (dialog) |
| `ocr:start` | docId, lang `^[a-z_]{3,12}(\+[a-z_]{3,12}){0,3}$` | `OcrJob` (PDFs, and pictures since 0.10.0) |
| `ocr:cancel` | docId | void |
| `ocr:status` | docId | `OcrJob` or null |
| `ocr:pageTexts` | docId | {page, text}[] |

### Statistics and search
| `stats:get` | – | `ReadingStats` |
|---|---|---|
| `stats:clear` | – | void (N) |
| `search:query` | {q ≤500, types?, folderId?, tagIds? ≤50, limit 1–300 (default 80)} | `SearchResponse` {hits: SearchHit[], tookMs, error?, suggestion?} |
| `search:rebuild` | – | void (FTS rebuild + optimize) |

`SearchHit` = {document, nameMatch, snippet (with `\u0002`/`\u0003` markers) \| null, page (PDF/EPUB) \| null,
matchCount, ocr}.

## Send channels (renderer → main, no reply)
| Channel | Payload | Validation |
|---|---|---|
| `progress:save` | {documentId, page ≥1\|null, scroll 0–1, percent 0–1, location ≤2000?} | invalid payloads logged and dropped; no broadcast |
| `stats:session` | {sessionKey 4–64, documentId, startedAt, endedAt, activeMs ≤ 24 h, pagesRead ≤ 100,000, startPercent, endPercent} | same |

## Events (main → renderer)
| Event | Payload | Emitted by |
|---|---|---|
| `scan:progress` | `ScanProgress` {phase idle/scanning/indexing/cancelling, currentFolder, currentFile, operation, discovered, processed, skipped, failed, indexTotal, indexDone} | scanner (throttled 120 ms) |
| `library:changed` | {scope: documents/folders/tags/collections/bookmarks/highlights/notes[]} | `notifyChanged` (coalesced 700 ms) |
| `app:fullscreen` | boolean | window events |
| `app:toast` | {kind info/error/success, message} | main services |
| `ocr:progress` | `OcrJob` | OCR queue (throttled 250 ms) |
| `app:openDocuments` | number[] | second instance "Open with" |
| `update:status` | `UpdateStatus` | updater, on every change (download progress in whole percent) |

## Preload bridge (`window.shelf`)
`invoke(channel, …args)`, `send(channel, …args)`, `on(channel, listener) → unsubscribe`, `pathForFile(File)`
(Electron `webUtils`, for drag-and-drop), `platform`. Channels not in the whitelists are rejected in the preload.

**Path grants (0.7.0, S1).** `pathForFile` also sends the resolved path to main on `paths:grant`
(`PATH_GRANT_CHANNEL`, synchronous, origin-checked). It is in no whitelist, so the renderer cannot send it through
`send`/`invoke`. `folders:add` and `docs:addFiles` accept a path only if it was granted: each grant is single-use,
expires after 60 s, and a call is refused as a whole if any path lacks one (`electron/main/pathGrants.ts`). Dialog
channels (`folders:pick`, `docs:pickFiles`) do not need grants: the path comes from main.
`tests/ipc-channels.test.ts` checks that the whitelist and handlers agree.

## `shelf://` protocol
See [ARCHITECTURE.md §7](ARCHITECTURE.md#7-custom-protocol-shelf): `app/…`, `thumb/<id>`, `asset/<docId>/<rel>`, `bg/<name>`.
Responses: 200 with MIME by extension, 403 on path escape, 404 otherwise. `asset` serves Markdown documents and
(0.10.0) saved web pages only.

## Adding a channel (checklist)
1. Add the signature to `InvokeMap` (or `SendMap`/`EventMap`) **and** the matching `*_CHANNELS` array in `shared/ipc.ts`.
2. Register it in `register.ts` with `handle(channel, z.tuple([...]), fn)`; call `notifyChanged` / `sidecar.markDocsDirty` as appropriate.
3. Use only ids from the renderer; resolve paths in the main process.
4. Add a test if it touches security-sensitive input.
