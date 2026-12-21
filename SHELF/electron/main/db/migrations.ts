// Ordered schema migrations. Each runs once inside a transaction; PRAGMA user_version tracks progress.
function rebuildDocuments(additionalTypes: string): string {
  return `
  CREATE TABLE documents_next (
    id               INTEGER PRIMARY KEY,
    folder_id        INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    path             TEXT NOT NULL UNIQUE COLLATE NOCASE,
    rel_dir          TEXT NOT NULL DEFAULT '',
    name             TEXT NOT NULL,
    title            TEXT,
    author           TEXT,
    language         TEXT,
    publisher        TEXT,
    type             TEXT NOT NULL CHECK (type IN ('pdf','docx','txt','md','epub','html','odt','rtf','fb2','mobi','csv','xlsx','pptx','image','cbz'${additionalTypes})),
    size             INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER,
    modified_at      INTEGER NOT NULL DEFAULT 0,
    added_at         INTEGER NOT NULL,
    last_opened_at   INTEGER,
    completed_at     INTEGER,
    page_count       INTEGER,
    favorite         INTEGER NOT NULL DEFAULT 0,
    missing          INTEGER NOT NULL DEFAULT 0,
    index_status     TEXT NOT NULL DEFAULT 'pending',
    index_error      TEXT,
    indexed_mtime    INTEGER,
    text_length      INTEGER NOT NULL DEFAULT 0,
    thumb            INTEGER,
    user_title       TEXT,
    user_author      TEXT,
    user_publisher   TEXT,
    user_language    TEXT,
    year             TEXT,
    description      TEXT,
    user_year        TEXT,
    user_description TEXT,
    fingerprint      TEXT
  );
  INSERT INTO documents_next (id, folder_id, path, rel_dir, name, title, author, language, publisher, type, size, created_at,
                            modified_at, added_at, last_opened_at, completed_at, page_count, favorite, missing,
                            index_status, index_error, indexed_mtime, text_length, thumb, user_title, user_author,
                            user_publisher, user_language, year, description, user_year, user_description, fingerprint)
    SELECT id, folder_id, path, rel_dir, name, title, author, language, publisher, type, size, created_at,
           modified_at, added_at, last_opened_at, completed_at, page_count, favorite, missing,
           index_status, index_error, indexed_mtime, text_length, thumb, user_title, user_author,
           user_publisher, user_language, year, description, user_year, user_description, fingerprint
    FROM documents;
  DROP TABLE documents;
  ALTER TABLE documents_next RENAME TO documents;
  CREATE INDEX idx_documents_folder ON documents(folder_id, rel_dir);
  CREATE INDEX idx_documents_type ON documents(type);
  CREATE INDEX idx_documents_added ON documents(added_at);
  CREATE INDEX idx_documents_opened ON documents(last_opened_at);
  CREATE INDEX idx_documents_status ON documents(index_status);
  CREATE INDEX idx_documents_favorite ON documents(favorite) WHERE favorite = 1;
  CREATE INDEX idx_documents_type_size ON documents(type, size);
  `
}

export const MIGRATIONS: string[] = [
  /* 1 — initial schema */ `
  CREATE TABLE folders (
    id              INTEGER PRIMARY KEY,
    path            TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name            TEXT NOT NULL,
    added_at        INTEGER NOT NULL,
    last_scanned_at INTEGER,
    missing         INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE documents (
    id             INTEGER PRIMARY KEY,
    folder_id      INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    path           TEXT NOT NULL UNIQUE COLLATE NOCASE,
    rel_dir        TEXT NOT NULL DEFAULT '',
    name           TEXT NOT NULL,
    title          TEXT,
    type           TEXT NOT NULL CHECK (type IN ('pdf','docx','txt','md')),
    size           INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER,
    modified_at    INTEGER NOT NULL DEFAULT 0,
    added_at       INTEGER NOT NULL,
    last_opened_at INTEGER,
    page_count     INTEGER,
    favorite       INTEGER NOT NULL DEFAULT 0,
    missing        INTEGER NOT NULL DEFAULT 0,
    index_status   TEXT NOT NULL DEFAULT 'pending',
    index_error    TEXT,
    indexed_mtime  INTEGER,
    text_length    INTEGER NOT NULL DEFAULT 0,
    thumb          INTEGER
  );
  CREATE INDEX idx_documents_folder ON documents(folder_id, rel_dir);
  CREATE INDEX idx_documents_type ON documents(type);
  CREATE INDEX idx_documents_added ON documents(added_at);
  CREATE INDEX idx_documents_opened ON documents(last_opened_at);
  CREATE INDEX idx_documents_status ON documents(index_status);
  CREATE INDEX idx_documents_favorite ON documents(favorite) WHERE favorite = 1;

  CREATE TABLE reading_progress (
    document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    page        INTEGER,
    scroll      REAL NOT NULL DEFAULT 0,
    percent     REAL NOT NULL DEFAULT 0,
    updated_at  INTEGER NOT NULL
  );

  CREATE TABLE bookmarks (
    id          INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page        INTEGER,
    position    REAL,
    label       TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX idx_bookmarks_doc ON bookmarks(document_id);

  CREATE TABLE tags (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT
  );
  CREATE TABLE document_tags (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tag_id      INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (document_id, tag_id)
  ) WITHOUT ROWID;
  CREATE INDEX idx_document_tags_tag ON document_tags(tag_id);

  CREATE TABLE collections (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE collection_documents (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    document_id   INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    added_at      INTEGER NOT NULL,
    PRIMARY KEY (collection_id, document_id)
  ) WITHOUT ROWID;
  CREATE INDEX idx_collection_documents_doc ON collection_documents(document_id);

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Extracted text, one row per PDF page (or one row for flow documents).
  CREATE TABLE doc_pages (
    id      INTEGER PRIMARY KEY,
    doc_id  INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page    INTEGER NOT NULL,
    content TEXT NOT NULL
  );
  CREATE INDEX idx_doc_pages_doc ON doc_pages(doc_id);

  CREATE VIRTUAL TABLE fts_pages USING fts5(
    content,
    content='doc_pages',
    content_rowid='id',
    tokenize='unicode61 remove_diacritics 2',
    prefix='2 3'
  );
  CREATE TRIGGER doc_pages_ai AFTER INSERT ON doc_pages BEGIN
    INSERT INTO fts_pages(rowid, content) VALUES (new.id, new.content);
  END;
  CREATE TRIGGER doc_pages_ad AFTER DELETE ON doc_pages BEGIN
    INSERT INTO fts_pages(fts_pages, rowid, content) VALUES ('delete', old.id, old.content);
  END;
  `,

  /* 2 — Shelf 0.2.0: EPUB, OCR, highlights, notes, reading sessions.
     The documents table is rebuilt (SQLite's documented 12-step procedure) because its CHECK
     constraint must accept 'epub'. Foreign keys are disabled by the runner while this executes,
     so child rows are kept intact; ids are copied verbatim. */ `
  CREATE TABLE documents_v2 (
    id             INTEGER PRIMARY KEY,
    folder_id      INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    path           TEXT NOT NULL UNIQUE COLLATE NOCASE,
    rel_dir        TEXT NOT NULL DEFAULT '',
    name           TEXT NOT NULL,
    title          TEXT,
    author         TEXT,
    language       TEXT,
    publisher      TEXT,
    type           TEXT NOT NULL CHECK (type IN ('pdf','docx','txt','md','epub')),
    size           INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER,
    modified_at    INTEGER NOT NULL DEFAULT 0,
    added_at       INTEGER NOT NULL,
    last_opened_at INTEGER,
    completed_at   INTEGER,
    page_count     INTEGER,
    favorite       INTEGER NOT NULL DEFAULT 0,
    missing        INTEGER NOT NULL DEFAULT 0,
    index_status   TEXT NOT NULL DEFAULT 'pending',
    index_error    TEXT,
    indexed_mtime  INTEGER,
    text_length    INTEGER NOT NULL DEFAULT 0,
    thumb          INTEGER
  );
  INSERT INTO documents_v2 (id, folder_id, path, rel_dir, name, title, type, size, created_at, modified_at, added_at,
                            last_opened_at, page_count, favorite, missing, index_status, index_error, indexed_mtime,
                            text_length, thumb)
    SELECT id, folder_id, path, rel_dir, name, title, type, size, created_at, modified_at, added_at,
           last_opened_at, page_count, favorite, missing, index_status, index_error, indexed_mtime,
           text_length, thumb
    FROM documents;
  DROP TABLE documents;
  ALTER TABLE documents_v2 RENAME TO documents;
  CREATE INDEX idx_documents_folder ON documents(folder_id, rel_dir);
  CREATE INDEX idx_documents_type ON documents(type);
  CREATE INDEX idx_documents_added ON documents(added_at);
  CREATE INDEX idx_documents_opened ON documents(last_opened_at);
  CREATE INDEX idx_documents_status ON documents(index_status);
  CREATE INDEX idx_documents_favorite ON documents(favorite) WHERE favorite = 1;

  -- Where a page's text came from: native extraction ('text') or optical recognition ('ocr').
  ALTER TABLE doc_pages ADD COLUMN source TEXT NOT NULL DEFAULT 'text';
  CREATE INDEX idx_doc_pages_doc_source ON doc_pages(doc_id, source, page);

  -- EPUB positions are CFI strings; PDFs and flow documents keep using page/scroll.
  ALTER TABLE reading_progress ADD COLUMN location TEXT;
  ALTER TABLE bookmarks ADD COLUMN location TEXT;

  CREATE TABLE highlights (
    id          INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page        INTEGER,               -- PDF page or EPUB chapter (1-based)
    location    TEXT NOT NULL,         -- PDF: JSON text anchor · EPUB: CFI range
    text        TEXT NOT NULL,
    color       TEXT NOT NULL CHECK (color IN ('yellow','blue','green','pink')),
    note        TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE INDEX idx_highlights_doc ON highlights(document_id, page);
  CREATE INDEX idx_highlights_created ON highlights(created_at);

  CREATE TABLE document_notes (
    id          INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    body        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE INDEX idx_document_notes_doc ON document_notes(document_id);

  -- Active reading time only (idle time is never counted). Sessions survive document removal.
  CREATE TABLE reading_sessions (
    id            INTEGER PRIMARY KEY,
    session_key   TEXT NOT NULL UNIQUE,
    document_id   INTEGER REFERENCES documents(id) ON DELETE SET NULL,
    doc_type      TEXT NOT NULL,
    started_at    INTEGER NOT NULL,
    ended_at      INTEGER NOT NULL,
    active_ms     INTEGER NOT NULL DEFAULT 0,
    pages_read    INTEGER NOT NULL DEFAULT 0,
    start_percent REAL,
    end_percent   REAL
  );
  CREATE INDEX idx_reading_sessions_started ON reading_sessions(started_at);
  CREATE INDEX idx_reading_sessions_doc ON reading_sessions(document_id);

  CREATE TABLE ocr_jobs (
    document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    status      TEXT NOT NULL CHECK (status IN ('queued','running','done','failed','cancelled')),
    language    TEXT NOT NULL,
    pages_total INTEGER NOT NULL DEFAULT 0,
    pages_done  INTEGER NOT NULL DEFAULT 0,
    error       TEXT,
    file_mtime  INTEGER NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  `,
  /* 3 — metadata edited by the user. Kept apart from the extracted values so re-indexing never overwrites
     an edit, and clearing a field brings the file's own value back. */ `
  ALTER TABLE documents ADD COLUMN user_title TEXT;
  ALTER TABLE documents ADD COLUMN user_author TEXT;
  ALTER TABLE documents ADD COLUMN user_publisher TEXT;
  ALTER TABLE documents ADD COLUMN user_language TEXT;
  `,
  /* 4 — per-folder opt-in: keep tags, favorites, edited metadata and notes in a ".shelf.json" file in each
     directory, next to the documents, so they travel with the files. */ `
  ALTER TABLE folders ADD COLUMN sidecar INTEGER NOT NULL DEFAULT 0;
  `,
  /* 5 — year and description: read from the file (PDF, EPUB, Word) and editable in Shelf, like the other fields. */ `
  ALTER TABLE documents ADD COLUMN year TEXT;
  ALTER TABLE documents ADD COLUMN description TEXT;
  ALTER TABLE documents ADD COLUMN user_year TEXT;
  ALTER TABLE documents ADD COLUMN user_description TEXT;
  `,
  /* 6 — content fingerprint (size + first/last 64 KB), to recognize documents moved or renamed outside Shelf. */ `
  ALTER TABLE documents ADD COLUMN fingerprint TEXT;
  CREATE INDEX idx_documents_type_size ON documents(type, size);
  `,
  /* 7 — files the user removed from a library folder: scans skip them until the user adds them back. */ `
  CREATE TABLE excluded_paths (
    path TEXT PRIMARY KEY COLLATE NOCASE,
    folder_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    excluded_at INTEGER NOT NULL
  );
  CREATE INDEX idx_excluded_paths_folder ON excluded_paths(folder_id);
  `,
  /* 8 — Shelf 0.10.0: more formats (web pages, OpenDocument, RTF, FictionBook, Kindle, CSV, Excel, PowerPoint, images,
     comics). The documents table is rebuilt as in migration 2 because its CHECK constraint lists the types; every
     column and id is copied, and foreign keys are off while this runs, so child rows stay attached. */ rebuildDocuments(''),
  /* 9 — persistent local links follow their document when it is moved or relinked. */ `
  CREATE TABLE reader_links (
    token TEXT PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    target TEXT NOT NULL,
    UNIQUE(document_id, target)
  );
  `,
  /* 10 — persistent OCR page work and spatial results. Existing FTS text remains readable. */ `
  ALTER TABLE ocr_jobs ADD COLUMN options TEXT NOT NULL DEFAULT '{}';
  CREATE TABLE ocr_pages (
    document_id INTEGER NOT NULL REFERENCES ocr_jobs(document_id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    state TEXT NOT NULL,
    in_job INTEGER NOT NULL DEFAULT 1,
    crashes INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    PRIMARY KEY (document_id, page)
  );
  CREATE TABLE ocr_layouts (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    file_mtime INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (document_id, page)
  );
  `,
  /* 11 — search annotations independently of document passages. */ `
  CREATE VIRTUAL TABLE fts_highlights USING fts5(text, note, content='highlights', content_rowid='id', tokenize='unicode61 remove_diacritics 2', prefix='2 3');
  INSERT INTO fts_highlights(fts_highlights) VALUES ('rebuild');
  CREATE TRIGGER highlights_fts_ai AFTER INSERT ON highlights BEGIN
    INSERT INTO fts_highlights(rowid, text, note) VALUES (new.id, new.text, new.note);
  END;
  CREATE TRIGGER highlights_fts_ad AFTER DELETE ON highlights BEGIN
    INSERT INTO fts_highlights(fts_highlights, rowid, text, note) VALUES ('delete', old.id, old.text, old.note);
  END;
  CREATE TRIGGER highlights_fts_au AFTER UPDATE OF text, note ON highlights BEGIN
    INSERT INTO fts_highlights(fts_highlights, rowid, text, note) VALUES ('delete', old.id, old.text, old.note);
    INSERT INTO fts_highlights(rowid, text, note) VALUES (new.id, new.text, new.note);
  END;
  CREATE VIRTUAL TABLE fts_document_notes USING fts5(body, content='document_notes', content_rowid='id', tokenize='unicode61 remove_diacritics 2', prefix='2 3');
  INSERT INTO fts_document_notes(fts_document_notes) VALUES ('rebuild');
  CREATE TRIGGER document_notes_fts_ai AFTER INSERT ON document_notes BEGIN
    INSERT INTO fts_document_notes(rowid, body) VALUES (new.id, new.body);
  END;
  CREATE TRIGGER document_notes_fts_ad AFTER DELETE ON document_notes BEGIN
    INSERT INTO fts_document_notes(fts_document_notes, rowid, body) VALUES ('delete', old.id, old.body);
  END;
  CREATE TRIGGER document_notes_fts_au AFTER UPDATE OF body ON document_notes BEGIN
    INSERT INTO fts_document_notes(fts_document_notes, rowid, body) VALUES ('delete', old.id, old.body);
    INSERT INTO fts_document_notes(rowid, body) VALUES (new.id, new.body);
  END;
  `,
  /* 12: local video files. */ rebuildDocuments(",'video'"),
  /* 13: reversible hiding of duplicate copies. */ `
  CREATE TABLE hidden_duplicates (
    document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE
  );
  `
]
