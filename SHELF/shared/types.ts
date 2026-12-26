// Types shared between the Electron main process and the React renderer.
import type { ShortcutOverrides } from './shortcuts'

export type DocType =
  | 'pdf'
  | 'docx'
  | 'txt'
  | 'md'
  | 'epub'
  // 0.10.0
  | 'html'
  | 'odt'
  | 'rtf'
  | 'fb2'
  | 'mobi'
  | 'csv'
  | 'xlsx'
  | 'pptx'
  | 'image'
  | 'cbz'
  | 'video'
export const DOC_TYPES: DocType[] = ['pdf', 'epub', 'mobi', 'fb2', 'docx', 'odt', 'rtf', 'pptx', 'xlsx', 'csv', 'html', 'md', 'txt', 'image', 'cbz', 'video']
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  pdf: 'PDF',
  epub: 'EPUB',
  docx: 'Word',
  txt: 'Text',
  md: 'Markdown',
  html: 'Web page',
  odt: 'OpenDocument',
  rtf: 'RTF',
  fb2: 'FictionBook',
  mobi: 'Kindle (MOBI)',
  csv: 'CSV',
  xlsx: 'Excel',
  pptx: 'PowerPoint',
  image: 'Image',
  cbz: 'Comic (CBZ)',
  video: 'Video'
}
export const VIDEO_MIME: Readonly<Partial<Record<string, string>>> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm'
}
/** File extensions Shelf reads, and the type each one is stored as. */
export const SUPPORTED_EXT: Record<string, DocType> = {
  ...Object.fromEntries(Object.keys(VIDEO_MIME).map((ext) => [ext, 'video'])),
  '.pdf': 'pdf',
  '.epub': 'epub',
  '.docx': 'docx',
  '.txt': 'txt',
  '.md': 'md',
  '.markdown': 'md',
  '.html': 'html',
  '.htm': 'html',
  '.xhtml': 'html',
  '.odt': 'odt',
  '.rtf': 'rtf',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.png': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.bmp': 'image',
  '.tif': 'image',
  '.tiff': 'image',
  '.cbz': 'cbz',
  '.fb2': 'fb2',
  '.csv': 'csv',
  '.tsv': 'csv',
  '.xlsx': 'xlsx',
  '.pptx': 'pptx',
  '.mobi': 'mobi',
  '.azw3': 'mobi',
  '.azw': 'mobi'
}

/** The type of a file from its name, or null when Shelf does not read it. */
export function docTypeOfName(name: string): DocType | null {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? (SUPPORTED_EXT[name.slice(dot).toLowerCase()] ?? null) : null
}

/** Plural titles: the sidebar's Library section and the library view's heading. */
export const DOC_TYPE_TITLE: Record<DocType, string> = {
  pdf: 'PDFs',
  epub: 'EPUB Books',
  docx: 'Word Documents',
  txt: 'Text Files',
  md: 'Markdown',
  html: 'Web Pages',
  odt: 'OpenDocument Texts',
  rtf: 'RTF Documents',
  fb2: 'FictionBook Books',
  mobi: 'Kindle Books',
  csv: 'CSV Files',
  xlsx: 'Spreadsheets',
  pptx: 'Presentations',
  image: 'Images',
  cbz: 'Comics',
  video: 'Videos'
}
/** Always listed in the sidebar; the other types appear once the library holds one. */
export const CLASSIC_TYPES: readonly DocType[] = ['pdf', 'epub', 'docx', 'txt', 'md']
/** Shown as pages of pictures (ImageReader) rather than as flowing text. */
export const IMAGE_TYPES: readonly DocType[] = ['image', 'cbz']
/**
 * Types that folder scans skip unless turned on in Settings → Library: folders often hold photos, saved web pages or
 * data files that are not documents to read. Files of these types can always be added one by one.
 */
export const OPTIONAL_SCAN_TYPES = ['image', 'html', 'csv'] as const
export type OptionalScanType = (typeof OPTIONAL_SCAN_TYPES)[number]

export type IndexStatus = 'pending' | 'indexed' | 'empty' | 'failed' | 'skipped'

export interface DocumentRecord {
  id: number
  folderId: number | null
  folderName: string | null
  path: string
  /** Directory of the file relative to its library folder ('' when at the root). */
  relDir: string
  name: string
  title: string | null
  /** EPUB metadata (null for other formats or when absent). */
  author: string | null
  language: string | null
  publisher: string | null
  /** Publication year as written ("1862"), from the user or the file. */
  year: string | null
  type: DocType
  size: number
  createdAt: number | null
  modifiedAt: number
  addedAt: number
  lastOpenedAt: number | null
  /** Set when the reader reached the end during an active reading session. */
  completedAt: number | null
  /** PDF pages or EPUB chapters. */
  pageCount: number | null
  favorite: boolean
  missing: boolean
  indexStatus: IndexStatus
  indexError: string | null
  /** True when some pages have text recognized by OCR (a scanned PDF stays 'empty' but becomes searchable). */
  ocrText: boolean
  /** Cache-busting token for the thumbnail, null when none exists. */
  thumb: number | null
  /** Reading progress 0..1, null when never opened. */
  progress: number | null
  tagIds: number[]
}

/** Whether a document's content can be found by search, as shown on its thumbnail. */
export type SearchState = 'searchable' | 'pending' | 'no-text' | 'failed'

export function searchState(d: Pick<DocumentRecord, 'indexStatus' | 'ocrText'>): SearchState {
  if (d.indexStatus === 'indexed' || d.ocrText) return 'searchable'
  if (d.indexStatus === 'pending') return 'pending'
  if (d.indexStatus === 'failed') return 'failed'
  return 'no-text' // 'empty' (e.g. a scanned PDF without OCR) or 'skipped'
}

export interface FolderRecord {
  id: number
  path: string
  name: string
  addedAt: number
  lastScannedAt: number | null
  missing: boolean
  /** Opt-in: Shelf keeps a ".shelf.json" file next to the documents (tags, favorites, metadata, notes). */
  sidecar: boolean
  docCount: number
  /** Files removed from Shelf that scans of this folder skip (see folders:excluded). */
  excludedCount: number
}

/** A file the user removed from a library folder; scans skip it until it is restored. */
export interface ExcludedFile {
  path: string
  /** Path inside the library folder, with "/" separators. */
  relPath: string
  excludedAt: number
  /** Whether the file is still on disk. */
  exists: boolean
}

/** An immediate subfolder while browsing a library folder. */
/** What a library folder holds besides its documents: explains an empty folder view. */
export interface FolderOtherFiles {
  /** Files Shelf does not open (source code, archives…), up to the walk's limit. */
  other: number
  /** Their most common extensions, most frequent first (at most 4, lower case, with the dot). */
  extensions: string[]
  /** Pictures, web pages and CSV files that folder scans skip until they are turned on in Settings → Library. */
  optional: number
  /** True when the folder was too large to look through completely: the counts are lower bounds. */
  partial: boolean
}

export interface SubfolderEntry {
  name: string
  /** Path relative to the library folder, '/'-separated. */
  path: string
  /** Documents in this subfolder and everything below it. */
  docCount: number
}

export interface Tag {
  id: number
  name: string
  color: string | null
  count: number
}

export interface Collection {
  id: number
  name: string
  createdAt: number
  count: number
}

export interface Bookmark {
  id: number
  documentId: number
  page: number | null
  position: number | null
  /** EPUB CFI. */
  location: string | null
  label: string
  createdAt: number
}

export type HighlightColor = 'yellow' | 'blue' | 'green' | 'pink'
export const HIGHLIGHT_COLORS: HighlightColor[] = ['yellow', 'blue', 'green', 'pink']
export const HIGHLIGHT_HEX: Record<HighlightColor, string> = {
  yellow: '#f5d547',
  blue: '#6aa8f7',
  green: '#6cc78a',
  pink: '#f28bb3'
}

/** PDF text anchor: character offsets in the page text (zoom-independent) plus the quoted text for fallback matching. */
export interface PdfAnchor {
  ocr?: boolean
  start: number
  end: number
  prefix: string
  suffix: string
  /**
   * Highlights that span pages (0.8.0): one anchor per page, in page order. The top-level fields repeat the first
   * part, so older versions still find something. `n` is the length of that page's share of the highlight text;
   * the shares are joined with one space.
   */
  parts?: PdfAnchorPart[]
}

export interface PdfAnchorPart extends Omit<PdfAnchor, 'parts'> {
  page: number
  n: number
}

/** The last page of a PDF highlight that spans pages, or null when it is on one page. */
export function pdfHighlightLastPage(location: string): number | null {
  try {
    const parts = (JSON.parse(location) as PdfAnchor).parts
    const last = Array.isArray(parts) && parts.length > 1 ? parts[parts.length - 1].page : null
    return typeof last === 'number' ? last : null
  } catch {
    return null
  }
}

export interface Highlight {
  id: number
  documentId: number
  /** PDF page or EPUB chapter (1-based). */
  page: number | null
  /** PDF: JSON-encoded PdfAnchor · EPUB: CFI range. */
  location: string
  text: string
  color: HighlightColor
  note: string
  createdAt: number
  updatedAt: number
}

export interface HighlightWithDoc extends Highlight {
  docName: string
  docTitle: string | null
  docType: DocType
  docMissing: boolean
}

export interface HighlightQuery {
  text?: string
  documentId?: number | null
  colors?: HighlightColor[]
  since?: number | null
}

export interface DocumentNote {
  id: number
  documentId: number
  body: string
  createdAt: number
  updatedAt: number
}

export type OcrStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
export interface OcrQueueEntry {
  job: OcrJob
  name: string
  missing: boolean
}
export type OcrBatchResult = { documentId: number; status: 'queued' | 'active' | 'complete' } |
  { documentId: number; status: 'skipped'; error: string }
export const OCR_QUALITIES = ['fast', 'balanced', 'high'] as const
export type OcrQuality = typeof OCR_QUALITIES[number]
export interface OcrOptions {
  quality?: OcrQuality
  mode?: 'auto' | 'force' | 'retry' | 'resume'
  from?: number
  to?: number
  pages?: number[]
  reprocess?: boolean
  retries?: boolean
  maxMegapixels?: number
}
export type OcrPageState = 'pending' | 'processing' | 'completed' | 'low-confidence' | 'blank' | 'failed' | 'cancelled' | 'skipped'
export interface OcrBox {
  text: string
  x: number
  y: number
  w: number
  h: number
  confidence: number
}
export interface OcrLayout {
  width: number
  height: number
  words: OcrBox[]
  lines: OcrBox[]
  confidence: number
  language: string
  engine: string
  model: string
  durationMs: number
  score: number
}

export interface OcrJob {
  pageStates?: Partial<Record<OcrPageState, number>>
  pageErrors?: Array<{ page: number; message: string }>
  documentId: number
  status: OcrStatus
  language: string
  pagesTotal: number
  pagesDone: number
  error: string | null
  updatedAt: number
}

export interface OcrLanguage {
  code: string
  name: string
  bundled: boolean
}

export interface ReadingSessionInput {
  sessionKey: string
  documentId: number
  startedAt: number
  endedAt: number
  activeMs: number
  pagesRead: number
  startPercent: number | null
  endPercent: number | null
}

export interface ReadingStats {
  totalActiveMs: number
  sessions: number
  documentsRead: number
  documentsOpened: number
  pagesRead: number
  completed: number
  /** Last 30 days, oldest first: active minutes per local day. */
  daily: Array<{ day: string; minutes: number }>
  topDocuments: Array<{ id: number; name: string; title: string | null; type: DocType; activeMs: number; percent: number | null }>
  recent: Array<{ documentId: number | null; name: string; type: DocType; startedAt: number; activeMs: number; pagesRead: number }>
  streakDays: number
}

export interface ReadingProgress {
  documentId: number
  page: number | null
  /** PDF: offset inside the current page (0..1). Flow documents: scroll fraction (0..1). */
  scroll: number
  percent: number
  /** EPUB CFI of the last position. */
  location: string | null
  updatedAt: number
}

export const SORT_KEYS = ['name-asc', 'name-desc', 'added', 'opened', 'modified', 'size', 'author', 'year'] as const
export type SortKey = (typeof SORT_KEYS)[number]
/** Menu labels (English text, translated with t()). Keyed by SortKey so a new sort key cannot be left out. */
export const SORT_LABELS: Record<SortKey, string> = {
  'name-asc': 'Name (A–Z)',
  'name-desc': 'Name (Z–A)',
  added: 'Recently added',
  opened: 'Recently opened',
  modified: 'Date modified',
  size: 'File size',
  author: 'Author',
  year: 'Year'
}
export type NavKey = 'all' | 'recent' | 'favorites' | 'reading' | 'missing'

export interface DocumentQuery {
  nav: NavKey
  types?: DocType[]
  folderId?: number | null
  /** Relative subdirectory inside folderId (prefix match, or exact match with dirExact). */
  dir?: string | null
  /** Only documents directly inside `dir` (folder browsing), not in its subfolders. */
  dirExact?: boolean
  tagIds?: number[]
  collectionId?: number | null
  favoritesOnly?: boolean
  /** Only documents whose content cannot be searched (see isSearchable). */
  unsearchableOnly?: boolean
  /** Exact author (as listed by docs:facets), case-insensitive. */
  author?: string | null
  /** Primary language code ("fr" also matches "fr-FR"), see languageKey(). */
  language?: string | null
  /** Publication years, inclusive. */
  yearFrom?: number | null
  yearTo?: number | null
  text?: string
  sort: SortKey
}

/** What the library contains, to offer as filters. */
export interface LibraryFacets {
  authors: { value: string; count: number }[]
  languages: { value: string; count: number }[]
  /** Decades with at least one dated document, e.g. 1860 for 1860–1869. */
  decades: { value: number; count: number }[]
}

/** The primary subtag of a language code, lowercased: "fr-FR" → "fr", "EN_us" → "en". */
export function languageKey(lang: string): string {
  return lang.trim().toLowerCase().split(/[-_\s]/)[0]
}

/** Descriptive fields a user can edit. Shelf keeps edits in its own database; the file itself is never changed. */
export interface DocumentMetadata {
  title: string | null
  author: string | null
  publisher: string | null
  /** Publication year (or date) as written by the user or the file, e.g. "1862". */
  year: string | null
  language: string | null
  description: string | null
}

export const METADATA_FIELDS = ['title', 'author', 'publisher', 'year', 'language', 'description'] as const

/**
 * Fields Shelf can write into each file format when the user asks (Details → Write to file). They are also the
 * fields the indexer reads from that format, so a written value becomes the file's own value.
 */
export interface BulkWriteResult {
  /** Documents whose file now holds their edited values. */
  written: number[]
  /** Documents with nothing to write: no edits, a file type Shelf cannot write, or a missing file. */
  skipped: number
  failed: { id: number; name: string; message: string }[]
}

export const FILE_WRITABLE_FIELDS: Partial<Record<DocType, readonly (typeof METADATA_FIELDS)[number][]>> = {
  epub: ['title', 'author', 'publisher', 'year', 'language', 'description'],
  pdf: ['title', 'author', 'description'],
  docx: ['title', 'author', 'language', 'description']
}

/** Longest value accepted per field. */
export const METADATA_MAX: Record<(typeof METADATA_FIELDS)[number], number> = {
  title: 500,
  author: 500,
  publisher: 500,
  year: 32,
  language: 64,
  description: 5000
}

export interface DocumentDetails {
  document: DocumentRecord
  /** Values read from the file by the indexer. */
  fileMetadata: DocumentMetadata
  /** Values the user set in Shelf (null = use the file's value). */
  userMetadata: DocumentMetadata
  tags: Tag[]
  collections: Collection[]
  progress: ReadingProgress | null
  textLength: number
  /** Pages with natively extracted text / with OCR text (PDF only). */
  textPages: number
  ocrPages: number
  ocr: OcrJob | null
}

export type SearchScope = 'documents' | 'annotations' | 'all'
export interface AnnotationSearchHit {
  document: DocumentRecord
  id: number
  kind: 'note' | 'highlight'
  page: number | null
  snippet: string | null
  commentSnippet: string | null
}

export interface SearchQuery {
  q: string
  scope?: SearchScope
  types?: DocType[]
  folderId?: number | null
  tagIds?: number[]
  limit?: number
}

export interface SearchHit {
  document: DocumentRecord
  nameMatch: boolean
  /** Snippet with matched ranges delimited by \u0002 ... \u0003. */
  snippet: string | null
  /** 1-based page, chapter, sheet or slide of the best content match, when available. */
  page: number | null
  matchCount: number
  /** True when the best match comes from OCR-recognized text. */
  ocr: boolean
}

export interface SearchResponse {
  hits: SearchHit[]
  annotations?: AnnotationSearchHit[]
  tookMs: number
  error?: string
  /** When nothing was found: the query with misspelled words replaced by close words from the library. */
  suggestion?: string
}

/** A particular occurrence, with surrounding text to distinguish repeats. */
export interface PassageAnchor {
  page: number
  text: string
  before: string
  after: string
  /** Relative position within the indexed text, used when the surrounding text is identical. */
  position?: number
}

export interface SearchPassage extends PassageAnchor {
  snippet: string
  ocr: boolean
}

export type TableReadingTarget = Pick<PassageAnchor, 'page'> & { position: number }

export interface PassageResults {
  passages: SearchPassage[]
  nextOffset: number | null
}

export interface LinkDestination {
  documentId: number
  highlightId?: number
  passage?: PassageAnchor
  highlightMissing?: boolean
}

export type ScanPhase = 'idle' | 'scanning' | 'indexing' | 'cancelling'

export interface ScanProgress {
  phase: ScanPhase
  currentFolder: string | null
  currentFile: string | null
  operation: string
  discovered: number
  processed: number
  skipped: number
  failed: number
  /** Indexing queue progress. */
  indexTotal: number
  indexDone: number
}

export type ThemeMode = 'dark' | 'light' | 'system'
export type AccentColor = 'amber' | 'blue' | 'green' | 'rose' | 'violet' | 'slate'
export type ViewMode = 'grid' | 'list'
export type PdfMode = 'continuous' | 'single'
export type TextTheme = 'default' | 'sepia' | 'paper'
export type ReaderFont = 'theme' | 'book' | 'sans' | 'serif' | 'mono'
export const EPUB_FONT_WEIGHTS = ['theme', 'regular', 'medium', 'semibold', 'bold'] as const
export type EpubFontWeight = (typeof EPUB_FONT_WEIGHTS)[number]
export type ReaderTheme = 'follow' | 'light' | 'sepia' | 'dark'
export type PdfPageTone = 'original' | 'warm' | 'dark'
export type PdfCanvas = 'theme' | 'light' | 'gray' | 'dark'
export type EpubTheme = 'auto' | 'light' | 'dark' | 'sepia'
export type EpubFlow = 'paginated' | 'scrolled'
export type ZoomPreset = 'fit-width' | 'fit-page' | 'actual'

export interface SavedLibraryView {
  id: string
  name: string
  query: DocumentQuery
}

export type EpubAppearance = Partial<Pick<Settings,
  'readerFont' | 'readerTheme' | 'readerWidth' | 'readerLineHeight' | 'readerParagraphSpacing' |
  'readerAlign' | 'epubFontWeight' | 'epubFlow' | 'epubTextScale'
>>

export interface Settings {
  /** Interface language; 'auto' follows the system language. */
  language: 'auto' | 'en' | 'fr' | 'es' | 'it' | 'de'
  theme: ThemeMode
  accent: AccentColor
  defaultView: ViewMode
  defaultSort: SortKey
  autoRefresh: boolean
  restoreTabs: boolean
  rememberPosition: boolean
  /** Ask before opening a web link from a document in the browser. */
  confirmExternalLinks: boolean
  readerZoom: ZoomPreset
  readerFontSize: number
  readerWidth: number
  readerLineHeight: number
  readerTextTheme: TextTheme
  readerFont: ReaderFont
  /** Reader appearance, independent of the application theme. */
  readerTheme: ReaderTheme
  readerParagraphSpacing: number
  readerAlign: 'left' | 'justify'
  pdfPageTone: PdfPageTone
  pdfCanvas: PdfCanvas
  pdfMode: PdfMode
  epubTheme: EpubTheme
  epubFlow: EpubFlow
  epubFontWeight: EpubFontWeight
  epubTextScale?: number
  epubBooks: Record<string, EpubAppearance>
  savedViews: SavedLibraryView[]
  ocrLanguage: string
  ocrQuality: OcrQuality
  ocrRetries: boolean
  ocrMaxMegapixels: number
  sidebarCollapsed: boolean
  sidebarWidth: number
  recentSearches: string[]
  shortcuts: ShortcutOverrides
  /** Ask GitHub for a newer Shelf now and then (off unless the user turns it on: the only network access). */
  checkUpdates: boolean
  /** Optional types that folder scans also pick up (see OPTIONAL_SCAN_TYPES). */
  scanOptionalTypes: OptionalScanType[]
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  theme: 'system',
  accent: 'amber',
  defaultView: 'grid',
  defaultSort: 'added',
  autoRefresh: true,
  restoreTabs: true,
  rememberPosition: true,
  confirmExternalLinks: true,
  readerZoom: 'fit-width',
  readerFontSize: 17,
  readerWidth: 720,
  readerLineHeight: 1.7,
  readerTextTheme: 'default',
  readerFont: 'theme',
  readerTheme: 'follow',
  readerParagraphSpacing: 1,
  readerAlign: 'left',
  pdfPageTone: 'original',
  pdfCanvas: 'theme',
  pdfMode: 'continuous',
  epubTheme: 'auto',
  epubFlow: 'paginated',
  epubFontWeight: 'theme',
  epubBooks: {},
  savedViews: [],
  ocrLanguage: 'eng',
  ocrQuality: 'balanced',
  ocrRetries: true,
  ocrMaxMegapixels: 10,
  sidebarCollapsed: false,
  sidebarWidth: 248,
  recentSearches: [],
  shortcuts: {},
  checkUpdates: false,
  scanOptionalTypes: []
}

/**
 * In-app updates. Windows downloads and installs newer versions; Linux (.deb) only says a newer version exists and
 * links to its download page. Older versions are never offered.
 */
export type UpdateState = 'unsupported' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'

export interface UpdateStatus {
  state: UpdateState
  /** The running version. */
  current: string
  /** The newer version found, when there is one. */
  version: string | null
  /** Download progress 0..100 while downloading. */
  percent: number | null
  /** True when Shelf can download and install updates itself (Windows installer, AppImage, .deb); false = download page only. */
  canInstall: boolean
  /** True when a found update downloads by itself; false = the user starts the download with a button (.deb). */
  autoDownload: boolean
  /** True when a downloaded update installs when Shelf quits; false = the user installs it with a button (.deb asks for the password). */
  installOnQuit: boolean
  /** When the last check finished (ms epoch). */
  checkedAt: number | null
  error: string | null
}

export interface TabState {
  page?: number
  scroll?: number
  zoom?: number | ZoomPreset
  rotation?: number
  mode?: PdfMode
  /** EPUB CFI. */
  location?: string
}

export interface PersistedTab {
  id: string
  docId: number
  state: TabState
}

export const SPLIT_SIDES = ['left', 'right', 'bottomLeft', 'bottomRight'] as const
export type SplitSide = (typeof SPLIT_SIDES)[number]

/** An absent bottom pane is hidden; a null pane shows a document picker. */
export interface SplitState {
  left: string | null
  right: string | null
  bottomLeft?: string | null
  bottomRight?: string | null
  rowRatio?: number
  /** Width of the left pane as a fraction of the reading area (0.2–0.8). */
  ratio: number
}

export interface StudySession {
  id: string
  name: string
  layout: SessionState
}

export interface DuplicateFile {
  id: number
  path: string
}

export interface SessionState {
  tabs: PersistedTab[]
  activeTabId: string | null
  split?: SplitState | null
}

/** What a backup contains, shown before and after backing up or restoring. */
export interface BackupSummary {
  createdAt: number
  appVersion: string
  documents: number
  highlights: number
  notes: number
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  dbPath: string
  userData: string
  /** Started with --safe-mode: custom CSS and customizations are not applied. */
  safeMode: boolean
}

export interface StorageStats {
  documents: number
  folders: number
  textBytes: number
  dbBytes: number
  thumbBytes: number
  missing: number
  failed: number
  /** Types of the documents in the library. */
  types: DocType[]
}

export type DocContent =
  /** `assets`: relative pictures sit next to the file (saved web pages) and load through shelf://asset. */
  | { kind: 'html'; html: string; warnings: string[]; assets?: boolean }
  | { kind: 'text'; text: string; encoding: string }
  | { kind: 'markdown'; text: string }

/** A presentation laid out as slides (see electron/main/formats/pptxSlides.ts): positioned HTML, sanitized in the reader. */
export interface SlideDeck {
  /** Slide size in EMU (914400 per inch). */
  width: number
  height: number
  /** One <section> per slide, in order (hidden slides left out). */
  html: string
  warnings: string[]
}

export interface LibraryChange {
  /** What changed — renderer refetches the relevant data. */
  scope: Array<'documents' | 'folders' | 'tags' | 'collections' | 'bookmarks' | 'highlights' | 'notes'>
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export interface SidecarResult {
  /** Documents whose tags/metadata/notes were taken from existing ".shelf.json" files. */
  imported: number
  /** ".shelf.json" files written. */
  written: number
  /** Directories that could not be written (read-only, access denied…). */
  failed: number
}
