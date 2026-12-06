# Shelf — Database

Source of truth: `SHELF/electron/main/db/migrations.ts` (8 migrations) and `SHELF/electron/main/db/database.ts`.
Engine: SQLite via better-sqlite3, file `<userData>/shelf.db`. Current schema version: **8** (`PRAGMA user_version`).
Migrations 6 and 7 ship with 0.7.0 (released v0.6.0 is at version 5). Migration 8 ships with 0.10.0: it rebuilds
`documents` (every column and id copied, foreign keys off during the rebuild) so that its `type` CHECK accepts
the new formats.

## Connection settings
`journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`. Custom SQL function
`fold(text)` = Unicode NFD, remove combining marks, lowercase (deterministic) — used for accent-insensitive sorting
and author matching (0.7.0). On close: `wal_checkpoint(TRUNCATE)`.

## ER diagram

```mermaid
erDiagram
  folders ||--o{ documents : "folder_id (CASCADE; NULL = standalone)"
  documents ||--o| reading_progress : "document_id (CASCADE)"
  documents ||--o{ bookmarks : "CASCADE"
  documents ||--o{ document_tags : "CASCADE"
  tags ||--o{ document_tags : "CASCADE"
  documents ||--o{ collection_documents : "CASCADE"
  collections ||--o{ collection_documents : "CASCADE"
  documents ||--o{ doc_pages : "doc_id (CASCADE)"
  doc_pages ||--|| fts_pages : "rowid (external-content FTS5 via triggers)"
  documents ||--o{ highlights : "CASCADE"
  documents ||--o{ document_notes : "CASCADE"
  documents ||--o{ reading_sessions : "document_id (SET NULL)"
  documents ||--o| ocr_jobs : "document_id (CASCADE)"
  folders ||--o{ excluded_paths : "folder_id (CASCADE), m7"

  folders { INTEGER id PK
    TEXT path "UNIQUE NOCASE"
    TEXT name
    INTEGER added_at
    INTEGER last_scanned_at
    INTEGER missing
    INTEGER sidecar "m4" }
  documents { INTEGER id PK
    INTEGER folder_id FK
    TEXT path "UNIQUE NOCASE"
    TEXT rel_dir
    TEXT name
    TEXT type "CHECK pdf docx txt md epub html odt rtf fb2 mobi csv xlsx pptx image cbz"
    TEXT index_status
    TEXT fingerprint "m6" }
  tags { INTEGER id PK
    TEXT name "UNIQUE NOCASE"
    TEXT color }
  collections { INTEGER id PK
    TEXT name "UNIQUE NOCASE"
    INTEGER created_at }
  doc_pages { INTEGER id PK
    INTEGER doc_id FK
    INTEGER page
    TEXT content
    TEXT source "text or ocr" }
  highlights { INTEGER id PK
    INTEGER document_id FK
    INTEGER page
    TEXT location
    TEXT color "CHECK 4 colors" }
  reading_sessions { INTEGER id PK
    TEXT session_key "UNIQUE"
    INTEGER document_id FK }
  ocr_jobs { INTEGER document_id PK
    TEXT status "CHECK" }
  excluded_paths { TEXT path "PK NOCASE"
    INTEGER folder_id FK
    INTEGER excluded_at }
  settings { TEXT key PK
    TEXT value "JSON" }
```

## Tables

### `folders` (m1, +m4)
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK | |
| path | TEXT NOT NULL UNIQUE COLLATE NOCASE | normalized absolute path, no trailing separator |
| name | TEXT NOT NULL | basename |
| added_at | INTEGER NOT NULL | ms epoch |
| last_scanned_at | INTEGER | |
| missing | INTEGER NOT NULL DEFAULT 0 | root not found at last scan |
| sidecar | INTEGER NOT NULL DEFAULT 0 | m4: `.shelf.json` opt-in |

### `documents` (m1, rebuilt in m2, +m3, +m5, +m6)
| Column | Notes |
|---|---|
| id INTEGER PK | ids preserved across the m2 rebuild |
| folder_id → folders(id) ON DELETE CASCADE | NULL = standalone file |
| path TEXT NOT NULL UNIQUE COLLATE NOCASE | |
| rel_dir TEXT NOT NULL DEFAULT '' | `/`-separated, relative to folder root |
| name TEXT NOT NULL | file name |
| title, author, language, publisher | values read from the file (author/language/publisher since m2) |
| year, description | m5, from file |
| user_title, user_author, user_publisher, user_language | m3, user edits |
| user_year, user_description | m5, user edits |
| type TEXT NOT NULL CHECK IN ('pdf','docx','txt','md','epub','html','odt','rtf','fb2','mobi','csv','xlsx','pptx','image','cbz') | the last ten since migration 8 (0.10.0) |
| size INTEGER, created_at, modified_at (ms), added_at | file stats |
| last_opened_at, completed_at | completed when a session ends ≥ 98 % |
| page_count INTEGER | PDFs/EPUBs |
| favorite, missing INTEGER 0/1 | |
| index_status TEXT DEFAULT 'pending' | `pending`, `indexed`, `empty`, `failed` (`skipped` in TS type only) |
| index_error TEXT | English message, translated on read |
| indexed_mtime INTEGER | mtime at last successful index; NULL = never indexed (used by moved detection) |
| text_length INTEGER | total extracted characters |
| thumb INTEGER | timestamp of last thumbnail (cache-busting); NULL = none |
| fingerprint TEXT | m6: 32 hex chars of SHA-256(`shelf-fp-1:size:` + head 64 KB + tail 64 KB) |

Indexes: `idx_documents_folder(folder_id, rel_dir)`, `_type(type)`, `_added(added_at)`, `_opened(last_opened_at)`,
`_status(index_status)`, partial `_favorite(favorite) WHERE favorite=1`, m6 `idx_documents_type_size(type, size)`.

**Effective values**: queries read `COALESCE(d.user_x, d.x)` (`DOC_SELECT`). Derived SQL expressions in
`services/documents.ts`: `AUTHOR`, `YEAR` (first 4 chars cast to integer), `LANG_KEY` (primary subtag, lowercased).

### `reading_progress` (m1, +m2)
`document_id` PK → documents CASCADE · `page` · `scroll REAL` · `percent REAL` (0–1) · `location TEXT` (EPUB CFI, m2) · `updated_at`.

### `bookmarks` (m1, +m2)
`id` · `document_id` → CASCADE · `page` · `position REAL` · `location TEXT` (m2) · `label TEXT DEFAULT ''` · `created_at`. Index on `document_id`.

### `tags`, `document_tags`
`tags(id, name UNIQUE NOCASE, color '#rrggbb' or NULL)`; `document_tags(document_id, tag_id)` PK both, WITHOUT ROWID,
both CASCADE; index on `tag_id`.

### `collections`, `collection_documents`
`collections(id, name UNIQUE NOCASE, created_at)`; `collection_documents(collection_id, document_id, added_at)`
PK pair, WITHOUT ROWID, CASCADE; index on `document_id`.

### `settings`
Key/value JSON. Known keys: `settings` (Settings object), `session` (tabs/split), `window` (bounds), `appearance`
(Appearance Studio state, zod-validated by `services/appearance.ts`).

### `doc_pages` and `fts_pages`
`doc_pages(id, doc_id → CASCADE, page, content, source DEFAULT 'text')`; indexes `(doc_id)`, `(doc_id, source, page)`.
`fts_pages` = FTS5 external-content table over `doc_pages.content`, tokenizer `unicode61 remove_diacritics 2`,
`prefix='2 3'`. Triggers `doc_pages_ai` (insert) and `doc_pages_ad` (delete) keep it in sync; there is no update
trigger — code always deletes and re-inserts. A temp `fts5vocab` table (`temp.fts_vocab`, row mode) is created per
connection at search time for word forms and suggestions.

### `highlights` (m2)
`id` · `document_id` CASCADE · `page` (PDF page or EPUB chapter, 1-based) · `location TEXT` (PDF: JSON anchor, with `parts` per page when it spans pages (0.8.0); EPUB:
CFI range) · `text` · `color CHECK IN (yellow, blue, green, pink)` · `note DEFAULT ''` · `created_at`, `updated_at`.
Indexes `(document_id, page)`, `(created_at)`.

### `document_notes` (m2)
`id`, `document_id` CASCADE, `body`, `created_at`, `updated_at`; index on `document_id`.

### `reading_sessions` (m2)
`id`, `session_key UNIQUE` (renderer-generated), `document_id` → **SET NULL** (stats survive removal), `doc_type`,
`started_at`, `ended_at`, `active_ms`, `pages_read`, `start_percent`, `end_percent`. Upsert keeps the max of
`active_ms`/`pages_read`.

### `excluded_paths` (m7)
Files the user removed from the library with "Remove from library". Scans of the folder skip them, so the removal
sticks (bug B4).

| Column | Type | Notes |
|---|---|---|
| path | TEXT PRIMARY KEY COLLATE NOCASE | absolute path of the removed file |
| folder_id | INTEGER → folders(id) ON DELETE CASCADE | the folder that contained it; removing the folder forgets its exclusions |
| excluded_at | INTEGER NOT NULL | ms epoch |

Index `idx_excluded_paths_folder(folder_id)`. Written by `removeDocuments` (only for documents inside a folder;
standalone files have nothing to exclude them from). Deleted by `unexclude` (Settings → Library → "N removed from
Shelf" → Restore), by `addFiles` and `relinkDocument` when the user adds the same path back explicitly, and by the
folder cascade. When a new parent folder absorbs a child folder, the child's exclusions are re-parented. Moved-file
detection (`reconcileMoved`) ignores fresh rows whose path is excluded.

### `ocr_jobs` (m2)
`document_id` PK CASCADE, `status CHECK IN (queued, running, done, failed, cancelled)`, `language`, `pages_total`,
`pages_done`, `error`, `file_mtime` (to invalidate OCR text when the file changes), `created_at`, `updated_at`.

## Data lifecycle

| Operation | Where | Effect |
|---|---|---|
| Create document | scanner `upsert`, `addFiles` | `ON CONFLICT(path)` updates stats; status reset to pending unless size+mtime unchanged and already indexed/empty |
| Index | `LibraryScanner.store` | replace `text` pages; update metadata, status, fingerprint, thumb |
| Edit metadata | `setMetadataMany` | `user_*` set; values cleaned (`cleanMetadataValue`, per-field max `METADATA_MAX`) |
| Move detected | `reconcileMoved` | delete fresh row, old row takes path; `indexed_mtime` refreshed |
| Missing | scan / `resolveDoc` | `missing=1`; data kept |
| Remove | `removeDocuments` / `removeFolder` | DELETE → cascades to all children; sessions set NULL; thumbnail deleted; `removeDocuments` records the path in `excluded_paths` |
| Restore removed file | `unexclude` | delete from `excluded_paths`, then rescan the folder |
| Clear stats | `clearStats` | delete sessions, null `completed_at` |

## Validation layers
1. zod at the IPC boundary (types, ranges, string lengths, enums, `.strict()` patches).
2. SQL constraints (CHECK, UNIQUE NOCASE, FKs).
3. Service checks (folder nesting, same-type relink, path clash).

## Migration strategy
- Append-only `MIGRATIONS` array; `migrate()` runs pending ones in separate transactions with `foreign_keys=OFF`
  (required for SQLite table rebuilds), runs `PRAGMA foreign_key_check` before each commit, then sets
  `user_version`.
- Before migrating an existing DB: `VACUUM INTO shelf.db.v<current>.bak`.
- A DB with `user_version` greater than known migrations is **refused** with a "created by a newer version" error.
- Restored backups with an older schema are migrated on next open; newer ones are rejected at staging.
- Tests: `tests/database.test.ts` (19 tests) covers upgrades with data, including 6 → 7 and 7 → 8.
