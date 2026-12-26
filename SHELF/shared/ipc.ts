// The complete, explicit IPC contract. The preload script only forwards channels listed here.
import type { AppearanceState } from './appearance'
import type {
  AppInfo,
  UpdateStatus,
  BackupSummary,
  SidecarResult,
  Bookmark,
  Collection,
  DocContent,
  SlideDeck,
  DocumentNote,
  Highlight,
  HighlightColor,
  HighlightQuery,
  HighlightWithDoc,
  OcrJob,
  OcrBatchResult,
  OcrQueueEntry,
  OcrLanguage,
  OcrLayout,
  OcrOptions,
  ReadingSessionInput,
  ReadingStats,
  DocumentDetails,
  DocumentMetadata,
  LibraryFacets,
  BulkWriteResult,
  DocumentQuery,
  DocumentRecord,
  FolderRecord,
  ExcludedFile,
  LibraryChange,
  ReadingProgress,
  ScanProgress,
  SearchQuery,
  SearchResponse,
  PassageAnchor,
  PassageResults,
  LinkDestination,
  TableReadingTarget,
  SessionState,
  StudySession,
  DuplicateFile,
  Settings,
  StorageStats,
  SubfolderEntry,
  FolderOtherFiles,
  Tag
} from './types'

export interface InvokeMap {
  'app:info': () => AppInfo
  'app:stats': () => StorageStats
  'app:titlebar': (colors: { color: string; symbolColor: string }) => void
  'app:fullscreen': (value?: boolean) => boolean
  'app:zoom': (factor: number) => void
  /** Documents passed to Shelf by the operating system ("Open with") before the window was ready. */
  'app:takeLaunchDocuments': () => number[]
  'links:takeLaunch': () => string[]
  'links:resolve': (url: string) => LinkDestination
  'links:copyHighlight': (id: number) => void
  'links:copyPassage': (documentId: number, anchor: PassageAnchor) => void

  'backup:create': () => BackupSummary | null
  /** Validates and stages a backup, then restarts Shelf to apply it. Resolves false if cancelled. */
  'backup:restore': () => boolean

  'appearance:get': () => AppearanceState
  'appearance:set': (state: AppearanceState) => AppearanceState
  'appearance:pickBackground': () => string | null
  'appearance:exportFile': (kind: 'css' | 'theme', name: string, content: string) => boolean
  'appearance:importFile': (kind: 'css' | 'theme') => string | null

  'settings:get': () => Settings
  'settings:set': (patch: Partial<Settings>) => Settings
  'settings:reset': () => Settings
  'session:get': () => SessionState | null
  'session:set': (session: SessionState) => void
  'study:list': () => StudySession[]
  'study:save': (name: string, layout: SessionState) => StudySession
  'study:delete': (id: string) => void
  'docs:duplicates': () => DuplicateFile[][]
  'docs:hiddenDuplicates': () => DuplicateFile[]
  'docs:setDuplicatesHidden': (ids: number[], hidden: boolean) => void
  'docs:speechText': (id: number, fromPage: number) => Array<{ page: number; text: string }>

  'folders:list': () => FolderRecord[]
  'folders:pick': () => FolderRecord | null
  'folders:add': (path: string) => FolderRecord
  'folders:remove': (id: number) => void
  'folders:refresh': (id: number) => void
  'folders:refreshAll': () => void
  'folders:tree': (id: number) => string[]
  'folders:children': (id: number, dir: string) => SubfolderEntry[]
  /** 0.11.1: what a folder holds besides documents (shown when the folder view is empty). */
  'folders:otherFiles': (id: number, dir: string) => FolderOtherFiles
  'folders:open': (id: number) => void
  /** Files removed from Shelf that scans of this folder skip. */
  'folders:excluded': (id: number) => ExcludedFile[]
  /** Lets removed files back in (all when `paths` is null) and rescans the folder. Returns how many were restored. */
  'folders:unexclude': (id: number, paths: string[] | null) => number
  /** Opt-in ".shelf.json" files next to the documents of a library folder. */
  'folders:setSidecar': (id: number, enabled: boolean) => SidecarResult

  'scan:cancel': () => void
  'scan:status': () => ScanProgress

  'docs:query': (query: DocumentQuery) => DocumentRecord[]
  /** Authors, languages and decades in the library, for the filter menu. */
  'docs:facets': () => LibraryFacets
  'docs:get': (ids: number[]) => DocumentRecord[]
  'docs:details': (id: number) => DocumentDetails
  'docs:favorite': (ids: number[], value: boolean) => void
  'docs:setMetadata': (id: number, patch: Partial<DocumentMetadata>) => DocumentDetails
  /** Writes the document's edited metadata into the file itself (EPUB, PDF, Word). */
  'docs:writeMetadataToFile': (id: number) => DocumentDetails
  /** Same edits for several documents (fields left out are unchanged; null clears the edit). Returns how many changed. */
  'docs:setMetadataMany': (ids: number[], patch: Partial<DocumentMetadata>) => number
  /** Writes each document's edited metadata into its file; skips documents with nothing to write. */
  'docs:writeMetadataToFiles': (ids: number[]) => BulkWriteResult
  'docs:remove': (ids: number[]) => void
  'docs:reindex': (ids: number[]) => void
  'docs:reindexAll': () => void
  'docs:opened': (id: number) => void
  'docs:relink': (id: number) => DocumentRecord | null
  'docs:openExternal': (id: number) => void
  /** Windows: shows the system "Open with" chooser for the file. */
  'docs:openWith': (id: number) => void
  'docs:showInFolder': (id: number) => void
  'docs:copyPath': (ids: number[]) => void
  'docs:pickFiles': () => DocumentRecord[]
  'docs:addFiles': (paths: string[]) => DocumentRecord[]
  'docs:pdfData': (id: number) => Uint8Array
  'docs:content': (id: number, target?: TableReadingTarget) => DocContent
  'docs:epubData': (id: number) => Uint8Array
  /** A Word document's bytes, laid out as pages in the renderer (docx-preview). */
  'docs:docxData': (id: number) => Uint8Array
  /** A presentation laid out as positioned slides, for the reader to sanitize and show. */
  'docs:slides': (id: number) => SlideDeck
  /** Pictures and comics: how many pages there are. */
  'docs:images': (id: number) => { count: number }
  /** Pictures and comics: one page, as bytes the browser engine can show. */
  'docs:image': (id: number, index: number) => { data: Uint8Array; mime: string }

  'progress:get': (id: number) => ReadingProgress | null
  'progress:clearAll': () => void
  'history:clearRecent': () => void

  'bookmarks:list': (docId: number) => Bookmark[]
  'bookmarks:add': (b: { documentId: number; page: number | null; position: number | null; location?: string | null; label: string }) => Bookmark
  'bookmarks:rename': (id: number, label: string) => void
  'bookmarks:remove': (id: number) => void

  'tags:list': () => Tag[]
  'tags:create': (name: string, color: string | null) => Tag
  'tags:update': (id: number, patch: { name?: string; color?: string | null }) => void
  'tags:delete': (id: number) => void
  'tags:assign': (docIds: number[], tagId: number, value: boolean) => void

  'collections:list': () => Collection[]
  'collections:create': (name: string) => Collection
  'collections:rename': (id: number, name: string) => void
  'collections:delete': (id: number) => void
  'collections:add': (id: number, docIds: number[]) => void
  'collections:removeDocs': (id: number, docIds: number[]) => void
  'collections:ofDocs': (docIds: number[]) => number[]

  'highlights:list': (docId: number) => Highlight[]
  'highlights:query': (q: HighlightQuery) => HighlightWithDoc[]
  'highlights:add': (h: { documentId: number; page: number | null; location: string; text: string; color: HighlightColor; note?: string }) => Highlight
  'highlights:update': (id: number, patch: { color?: HighlightColor; note?: string }) => Highlight
  'highlights:remove': (id: number) => void
  /** Saves the matching highlights (and the notes of their documents) as Markdown. Resolves to the file path, or null if cancelled. */
  'highlights:export': (q: HighlightQuery, opts: { includeNotes: boolean }) => string | null

  'notes:list': (docId: number) => DocumentNote[]
  'notes:add': (docId: number, body: string) => DocumentNote
  'notes:update': (id: number, body: string) => DocumentNote
  'notes:remove': (id: number) => void

  'ocr:languages': () => OcrLanguage[]
  'ocr:installLanguage': () => OcrLanguage | null
  'ocr:start': (docId: number, language: string, options?: OcrOptions) => OcrJob
  'ocr:startBatch': (docIds: number[], language: string, options: OcrOptions) => OcrBatchResult[]
  'ocr:queue': (offset: number) => { entries: OcrQueueEntry[]; more: boolean }
  'ocr:retry': (docId: number) => OcrJob
  'ocr:layout': (docId: number, page: number) => OcrLayout | null
  'ocr:cancel': (docId: number) => void
  'ocr:status': (docId: number) => OcrJob | null
  'ocr:pageTexts': (docId: number) => Array<{ page: number; text: string }>

  'stats:get': () => ReadingStats
  'stats:clear': () => void

  'search:query': (q: SearchQuery) => SearchResponse
  'search:passages': (documentId: number, query: string, offset: number) => PassageResults
  'search:rebuild': () => void

  /** In-app updates (0.9.0): see electron/main/services/updater.ts. */
  'update:status': () => UpdateStatus
  'update:check': () => UpdateStatus
  'update:download': () => UpdateStatus
  'update:install': () => void
  'update:openPage': () => void
}

/** Fire-and-forget messages (renderer → main), used where a reply is unnecessary. */
export interface SendMap {
  'progress:save': (p: { documentId: number; page: number | null; scroll: number; percent: number; location?: string | null }) => void
  'stats:session': (s: ReadingSessionInput) => void
}

/** Events pushed from main → renderer. */
export interface EventMap {
  'scan:progress': ScanProgress
  'library:changed': LibraryChange
  'app:fullscreen': boolean
  'app:toast': { kind: 'info' | 'error' | 'success'; message: string }
  'ocr:progress': OcrJob
  'ocr:page': { documentId: number; page: number }
  /** Documents opened from the operating system ("Open with", double-click) while Shelf is running. */
  'app:openDocuments': number[]
  'app:openReaderLinks': string[]
  'update:status': UpdateStatus
}

export type InvokeChannel = keyof InvokeMap
export type SendChannel = keyof SendMap
export type EventChannel = keyof EventMap

export const INVOKE_CHANNELS: InvokeChannel[] = [
  'app:info', 'app:stats', 'app:titlebar', 'app:fullscreen', 'app:zoom', 'app:takeLaunchDocuments',
  'links:takeLaunch', 'links:resolve', 'links:copyHighlight', 'links:copyPassage',
  'backup:create', 'backup:restore',
  'appearance:get', 'appearance:set', 'appearance:pickBackground', 'appearance:exportFile', 'appearance:importFile',
  'settings:get', 'settings:set', 'settings:reset', 'session:get', 'session:set',
  'study:list', 'study:save', 'study:delete', 'docs:duplicates', 'docs:hiddenDuplicates', 'docs:setDuplicatesHidden', 'docs:speechText',
  'folders:list', 'folders:pick', 'folders:add', 'folders:remove', 'folders:refresh', 'folders:refreshAll', 'folders:tree', 'folders:children', 'folders:otherFiles', 'folders:open', 'folders:excluded', 'folders:unexclude', 'folders:setSidecar',
  'scan:cancel', 'scan:status',
  'docs:query', 'docs:facets', 'docs:get', 'docs:details', 'docs:favorite', 'docs:setMetadata', 'docs:writeMetadataToFile', 'docs:setMetadataMany', 'docs:writeMetadataToFiles', 'docs:remove', 'docs:reindex', 'docs:reindexAll', 'docs:opened',
  'docs:relink', 'docs:openExternal', 'docs:openWith', 'docs:showInFolder', 'docs:copyPath', 'docs:pickFiles', 'docs:addFiles',
  'docs:pdfData', 'docs:content', 'docs:epubData', 'docs:docxData', 'docs:slides', 'docs:images', 'docs:image',
  'progress:get', 'progress:clearAll', 'history:clearRecent',
  'bookmarks:list', 'bookmarks:add', 'bookmarks:rename', 'bookmarks:remove',
  'tags:list', 'tags:create', 'tags:update', 'tags:delete', 'tags:assign',
  'collections:list', 'collections:create', 'collections:rename', 'collections:delete', 'collections:add', 'collections:removeDocs', 'collections:ofDocs',
  'highlights:list', 'highlights:query', 'highlights:add', 'highlights:update', 'highlights:remove', 'highlights:export',
  'notes:list', 'notes:add', 'notes:update', 'notes:remove',
  'ocr:languages', 'ocr:installLanguage', 'ocr:start', 'ocr:cancel', 'ocr:status', 'ocr:pageTexts', 'ocr:layout',
  'ocr:startBatch', 'ocr:queue', 'ocr:retry',
  'stats:get', 'stats:clear',
  'search:query', 'search:passages', 'search:rebuild',
  'update:status', 'update:check', 'update:download', 'update:install', 'update:openPage'
]
export const SEND_CHANNELS: SendChannel[] = ['progress:save', 'stats:session']

/**
 * Preload → main only: registers the path of a file the user dropped (see electron/main/pathGrants.ts). Deliberately
 * not in the lists above, so the renderer cannot send it.
 */
export const PATH_GRANT_CHANNEL = 'paths:grant'
export const EVENT_CHANNELS: EventChannel[] = ['scan:progress', 'library:changed', 'app:fullscreen', 'app:toast', 'ocr:progress', 'ocr:page', 'app:openDocuments', 'app:openReaderLinks', 'update:status']

export interface ShelfBridge {
  invoke<K extends InvokeChannel>(channel: K, ...args: Parameters<InvokeMap[K]>): Promise<ReturnType<InvokeMap[K]>>
  send<K extends SendChannel>(channel: K, ...args: Parameters<SendMap[K]>): void
  on<K extends EventChannel>(channel: K, listener: (payload: EventMap[K]) => void): () => void
  /** Resolves the absolute path of a dropped File (Electron webUtils). */
  pathForFile(file: File): string
  platform: string
}
