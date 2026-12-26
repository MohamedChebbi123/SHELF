// Every renderer request enters here: sender is verified, arguments are validated with zod.
import { BrowserWindow, app, clipboard, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { statSync, readdirSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { join, win32 } from 'node:path'
import { z } from 'zod'
import type { InvokeChannel, InvokeMap } from '../../../shared/ipc'
import type { AppInfo, DocType, StorageStats } from '../../../shared/types'
import { DOC_TYPES, METADATA_FIELDS, METADATA_MAX } from '../../../shared/types'
import { extensionsFor } from '../services/text'
import { dbPath, getDb } from '../db/database'
import { notifyChanged } from '../events'
import { thumbsDir } from '../paths'
import * as docs from '../services/documents'
import * as lib from '../services/library'
import * as org from '../services/organize'
import { readContent, readDocxData, readSlides, readEpubData, readImageInfo, readImagePage, readPdfData } from '../services/content'
import * as ann from '../services/annotations'
import { getOcrJob } from '../services/ocrJobs'
import { readOcrLayout } from '../services/ocrResults'
import * as stats from '../services/stats'
import * as ocr from '../services/ocr'
import * as appearance from '../services/appearance'
import { search, searchPassages } from '../services/search'
import { highlightLink, passageLink, resolveReaderLink } from '../services/readerLinks'
import { documentQuery, getSession, getSettings, resetSettings, sessionSchema, setSession, setSettings, settingsPatchSchema } from '../services/settings'
import { checkForUpdates, downloadUpdate, getUpdateStatus, installUpdate, openUpdatePage, scheduleUpdateChecks } from '../services/updater'
import { BACKUP_EXTENSION, cancelPendingRestore, createBackup, defaultBackupName, stageRestore } from '../services/backup'
import { highlightsToMarkdown, safeFileName } from '../services/exportNotes'
import { takeLaunchDocuments, takeLaunchReaderLinks } from '../openFiles'
import * as sidecar from '../services/sidecar'
import { writeMetadataToFile, writeMetadataToFiles } from '../services/fileMetadata'
import { getLocale, plural, t as tx } from '../../../shared/i18n'
import { grantPath, takeGrants } from '../pathGrants'
import { PATH_GRANT_CHANNEL } from '../../../shared/ipc'
import { deleteStudySession, getStudySessions, saveStudySession } from '../services/settings'
import { findDuplicates, listHiddenDuplicates, setDuplicatesHidden } from '../services/duplicates'

const id = z.number().int().positive()
const ids = z.array(id).max(100_000)
const name = z.string().trim().min(1, 'Name cannot be empty.').max(120)
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable()
const docType = z.enum(DOC_TYPES)
const hlColor = z.enum(['yellow', 'blue', 'green', 'pink'])
const absPath = z.string().min(3).max(4096)

let trustedOrigin: (url: string) => boolean = () => false
export function setTrustedOrigin(check: (url: string) => boolean): void {
  trustedOrigin = check
}

function verify(event: IpcMainInvokeEvent | Electron.IpcMainEvent): void {
  const url = event.senderFrame?.url ?? ''
  if (!trustedOrigin(url)) throw new Error('Untrusted IPC sender')
}

type Handler<K extends InvokeChannel> = (
  event: IpcMainInvokeEvent,
  ...args: Parameters<InvokeMap[K]>
) => ReturnType<InvokeMap[K]> | Promise<ReturnType<InvokeMap[K]>>

function handle<K extends InvokeChannel>(channel: K, schema: z.ZodTuple | null, fn: Handler<K>): void {
  ipcMain.handle(channel, async (event, ...raw) => {
    verify(event)
    let args: unknown[] = []
    if (schema) {
      const parsed = schema.safeParse(raw)
      if (!parsed.success) {
        const issue = parsed.error.issues[0]
        // Only surface Shelf's own human-written messages (they end with a period); never raw validator output.
        throw new Error(issue?.message?.endsWith('.') ? issue.message : tx('Invalid request ({channel}).', { channel }))
      }
      args = parsed.data as unknown[]
    }
    return fn(event, ...(args as Parameters<InvokeMap[K]>))
  })
}

function windowOf(event: IpcMainInvokeEvent): BrowserWindow | undefined {
  return BrowserWindow.fromWebContents(event.sender) ?? undefined
}

function dirSize(dir: string): number {
  try {
    return readdirSync(dir).reduce((sum, f) => {
      try {
        return sum + statSync(join(dir, f)).size
      } catch {
        return sum
      }
    }, 0)
  } catch {
    return 0
  }
}

export function registerIpc(): void {
  /* App */
  handle('app:info', null, (): AppInfo => ({
    name: 'Shelf',
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    dbPath: dbPath(),
    userData: app.getPath('userData'),
    safeMode: process.argv.includes('--safe-mode')
  }))
  handle('app:stats', null, (): StorageStats => {
    const db = getDb()
    const one = (sql: string): number => (db.prepare(sql).get() as { n: number | null }).n ?? 0
    let dbBytes = 0
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        dbBytes += statSync(dbPath() + suffix).size
      } catch {
        /* optional files */
      }
    }
    return {
      documents: one('SELECT COUNT(*) AS n FROM documents'),
      folders: one('SELECT COUNT(*) AS n FROM folders'),
      textBytes: one('SELECT SUM(text_length) AS n FROM documents'),
      dbBytes,
      thumbBytes: dirSize(thumbsDir()),
      missing: one('SELECT COUNT(*) AS n FROM documents WHERE missing = 1'),
      failed: one("SELECT COUNT(*) AS n FROM documents WHERE index_status = 'failed'"),
      types: db.prepare('SELECT DISTINCT type FROM documents').pluck().all() as DocType[]
    }
  })
  handle('app:titlebar', z.tuple([z.object({ color: z.string().max(32), symbolColor: z.string().max(32) })]), (e, c) => {
    const win = windowOf(e)
    if (win && process.platform === 'win32') win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor, height: 40 })
  })
  handle('app:zoom', z.tuple([z.number().min(0.7).max(1.4)]), (e, f) => {
    windowOf(e)?.webContents.setZoomFactor(f)
  })
  handle('app:takeLaunchDocuments', null, () => takeLaunchDocuments())
  handle('links:takeLaunch', null, () => takeLaunchReaderLinks())
  handle('links:resolve', z.tuple([z.string().max(100)]), (_e, url) => resolveReaderLink(url))
  handle('links:copyHighlight', z.tuple([id]), (_e, highlightId) => {
    clipboard.writeText(highlightLink(ann.getHighlight(highlightId)))
  })
  handle('links:copyPassage', z.tuple([id, z.object({
    page: id,
    text: z.string().min(1).max(500),
    before: z.string().max(80),
    after: z.string().max(80),
    position: z.number().min(0).max(1).optional()
  })]), (_e, documentId, anchor) => {
    clipboard.writeText(passageLink(documentId, anchor))
  })

  /* Backup & restore */
  const backupFilter = (): Electron.FileFilter => ({ name: tx('Shelf backup'), extensions: [BACKUP_EXTENSION] })
  handle('backup:create', null, async (e) => {
    const win = windowOf(e)
    const opts: Electron.SaveDialogOptions = {
      title: tx('Back up your library'),
      defaultPath: join(app.getPath('documents'), defaultBackupName()),
      filters: [backupFilter()]
    }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return null
    return createBackup(getDb(), app.getPath('userData'), res.filePath, app.getVersion())
  })
  handle('backup:restore', null, async (e) => {
    const win = windowOf(e)
    const opts: Electron.OpenDialogOptions = { title: tx('Restore a backup'), properties: ['openFile'], filters: [backupFilter()] }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return false
    const summary = await stageRestore(res.filePaths[0], app.getPath('userData'))
    const made = new Date(summary.createdAt).toLocaleString(getLocale())
    const confirm: Electron.MessageBoxOptions = {
      type: 'warning',
      title: tx('Restore backup'),
      message: tx('Replace your current library with this backup?'),
      detail:
        tx('Backup from {date} (Shelf {version}): {documents}, {highlights}, {notes}.', {
          date: made,
          version: summary.appVersion,
          documents: plural(summary.documents, 'document'),
          highlights: plural(summary.highlights, 'highlight'),
          notes: plural(summary.notes, 'note')
        }) +
        '\n\n' +
        tx('Your current highlights, notes, tags, collections, progress and settings will be replaced. Your documents themselves are not touched.') +
        ' ' +
        tx('A copy of the current library is kept as “shelf.db.before-restore.bak”.') +
        '\n\n' +
        tx('Shelf will restart.'),
      buttons: [tx('Restore and restart'), tx('Cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    }
    const answer = win ? await dialog.showMessageBox(win, confirm) : await dialog.showMessageBox(confirm)
    if (answer.response !== 0) {
      cancelPendingRestore(app.getPath('userData'))
      return false
    }
    app.relaunch()
    app.quit()
    return true
  })

  /* Appearance Studio */
  handle('appearance:get', null, () => appearance.getAppearance())
  handle('appearance:set', z.tuple([appearance.appearanceSchema]), (_e, s) => appearance.setAppearance(s as never))
  handle('appearance:pickBackground', null, async (e) => {
    const win = windowOf(e)
    const opts: Electron.OpenDialogOptions = {
      title: tx('Choose a background image'),
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    return appearance.importBackground(res.filePaths[0])
  })
  const fileKind = z.enum(['css', 'theme'])
  const FILTERS = { css: { name: 'CSS stylesheet', extensions: ['css'] }, theme: { name: 'Shelf theme', extensions: ['json'] } }
  handle('appearance:exportFile', z.tuple([fileKind, z.string().max(120), z.string().max(600_000)]), async (e, kind, name, content) => {
    const win = windowOf(e)
    const opts: Electron.SaveDialogOptions = { title: kind === 'css' ? 'Export custom CSS' : 'Export theme', defaultPath: name, filters: [FILTERS[kind]] }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return false
    appearance.writeTextFile(res.filePath, content)
    return true
  })
  handle('appearance:importFile', z.tuple([fileKind]), async (e, kind) => {
    const win = windowOf(e)
    const opts: Electron.OpenDialogOptions = { title: kind === 'css' ? 'Import CSS' : 'Import theme', properties: ['openFile'], filters: [FILTERS[kind]] }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    return appearance.readTextFile(res.filePaths[0])
  })

  handle('app:fullscreen', z.tuple([z.boolean().optional()]), (e, value) => {
    const win = windowOf(e)
    if (!win) return false
    win.setFullScreen(value ?? !win.isFullScreen())
    return win.isFullScreen()
  })

  /* Settings & session */
  handle('settings:get', null, () => getSettings())
  handle('settings:set', z.tuple([settingsPatchSchema]), (_e, patch) => {
    const before = getSettings()
    const next = setSettings(patch)
    if (before.autoRefresh !== next.autoRefresh) lib.applyWatchSetting()
    if (before.checkUpdates !== next.checkUpdates) scheduleUpdateChecks(true)
    // A type turned on in Settings → Library: rescan the folders to pick up those files.
    if (next.scanOptionalTypes.some((t) => !before.scanOptionalTypes.includes(t))) lib.scanner.enqueueAll()
    return next
  })
  handle('settings:reset', null, () => {
    const before = getSettings()
    const next = resetSettings()
    if (before.autoRefresh !== next.autoRefresh) lib.applyWatchSetting()
    if (before.checkUpdates !== next.checkUpdates) scheduleUpdateChecks(true)
    return next
  })

  /* In-app updates: the renderer only asks; versions, files and pages come from the updater in main. */
  handle('update:status', null, () => getUpdateStatus())
  handle('update:check', null, () => checkForUpdates())
  handle('update:download', null, () => downloadUpdate())
  handle('update:install', null, () => installUpdate())
  handle('update:openPage', null, () => openUpdatePage())
  handle('session:get', null, () => getSession())
  handle('session:set', z.tuple([sessionSchema]), (_e, s) => setSession(s))
  handle('study:list', null, getStudySessions)
  handle('study:save', z.tuple([z.string().trim().min(1).max(120), sessionSchema]), (_e, name, layout) => saveStudySession(name, layout))
  handle('study:delete', z.tuple([z.uuid()]), (_e, key) => deleteStudySession(key))
  handle('docs:duplicates', null, findDuplicates)
  handle('docs:hiddenDuplicates', null, listHiddenDuplicates)
  handle('docs:setDuplicatesHidden', z.tuple([ids, z.boolean()]), (_e, documents, hidden) => {
    setDuplicatesHidden(documents, hidden)
    notifyChanged(['documents'])
  })
  handle('docs:speechText', z.tuple([id, z.number().int().nonnegative()]), (_e, docId, fromPage) => {
    return getDb().prepare(`
      SELECT page, content AS text FROM (
        SELECT p.page, p.content, row_number() OVER (PARTITION BY p.page ORDER BY (p.source = 'ocr') DESC, p.id) AS rank
        FROM doc_pages p JOIN documents d ON d.id = p.doc_id
        WHERE p.doc_id = ? AND p.page >= ? AND length(trim(p.content)) > 0
          AND d.missing = 0 AND d.type IN ('pdf','epub','image')
      ) WHERE rank = 1 ORDER BY page LIMIT 8
    `).all(docId, fromPage) as Array<{ page: number; text: string }>
  })

  /* Folders */
  handle('folders:list', null, () => lib.listFolders())
  handle('folders:pick', null, async (e) => {
    const win = windowOf(e)
    const res = win
      ? await dialog.showOpenDialog(win, { title: tx('Add a folder to Shelf'), properties: ['openDirectory', 'multiSelections'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (res.canceled || res.filePaths.length === 0) return null
    let last = null
    for (const p of res.filePaths) last = lib.addFolder(p)
    return last
  })
  handle('folders:add', z.tuple([absPath]), (_e, p) => {
    if (!takeGrants([p])) throw new Error(tx('Shelf can only add folders you choose or drag into its window.'))
    return lib.addFolder(p)
  })
  handle('folders:remove', z.tuple([id]), (_e, fid) => lib.removeFolder(fid))
  handle('folders:refresh', z.tuple([id]), (_e, fid) => lib.scanner.enqueueScan(fid))
  handle('folders:refreshAll', null, () => lib.scanner.enqueueAll())
  handle('folders:tree', z.tuple([id]), (_e, fid) => lib.folderTree(fid))
  handle('folders:children', z.tuple([id, z.string().max(4096)]), (_e, fid, dir) => lib.folderChildren(fid, dir))
  handle('folders:otherFiles', z.tuple([id, z.string().max(4096)]), (_e, fid, dir) => lib.folderOtherFiles(fid, dir))
  handle('folders:excluded', z.tuple([id]), (_e, fid) => lib.listExcluded(fid))
  // The paths only select this folder's exclusion records (as listed by folders:excluded); nothing is opened.
  handle('folders:unexclude', z.tuple([id, z.array(absPath).max(100_000).nullable()]), (_e, fid, paths) => lib.unexclude(fid, paths))
  handle('folders:setSidecar', z.tuple([id, z.boolean()]), (_e, fid, on) => {
    const r = sidecar.setFolderSidecar(fid, on)
    notifyChanged(['folders', 'documents', 'tags', 'notes'], true)
    return r
  })
  handle('folders:open', z.tuple([id]), async (_e, fid) => {
    const err = await shell.openPath(lib.folderPath(fid))
    if (err) throw new Error(err)
  })

  /* Scanning */
  handle('scan:cancel', null, () => lib.scanner.cancel())
  handle('scan:status', null, () => lib.scanner.status())

  /* Documents */
  handle('docs:query', z.tuple([documentQuery]), (_e, q) => docs.queryDocuments(q))
  handle('docs:facets', null, () => docs.getFacets())
  handle('docs:get', z.tuple([ids]), (_e, list) => docs.getDocuments(list))
  handle('docs:details', z.tuple([id]), (_e, d) => docs.getDetails(d))
  handle('docs:favorite', z.tuple([ids, z.boolean()]), (_e, list, v) => {
    docs.setFavorite(list, v)
    sidecar.markDocsDirty(list)
    notifyChanged(['documents'], true)
  })
  const metadataPatch = z
    .object(Object.fromEntries(METADATA_FIELDS.map((f) => [f, z.string().max(METADATA_MAX[f] * 2).nullable()])))
    .partial()
    .strict()
  handle('docs:setMetadataMany', z.tuple([ids, metadataPatch]), (_e, list, patch) => {
    const n = docs.setMetadataMany(list, patch)
    sidecar.markDocsDirty(list)
    notifyChanged(['documents'], true)
    return n
  })
  handle('docs:writeMetadataToFiles', z.tuple([ids]), async (_e, list) => {
    const result = await writeMetadataToFiles(list)
    if (result.written.length) {
      sidecar.markDocsDirty(result.written)
      lib.requestReindex(result.written)
      notifyChanged(['documents'], true)
    }
    return result
  })
  handle(
    'docs:setMetadata',
    z.tuple([id, metadataPatch]),
    (_e, d, patch) => {
      docs.setMetadata(d, patch)
      sidecar.markDocsDirty([d])
      notifyChanged(['documents'], true)
      return docs.getDetails(d)
    }
  )
  handle('docs:writeMetadataToFile', z.tuple([id]), async (_e, d) => {
    await writeMetadataToFile(d)
    sidecar.markDocsDirty([d])
    lib.requestReindex([d]) // read the file again: size, date and the values now in it
    notifyChanged(['documents'], true)
    return docs.getDetails(d)
  })
  handle('docs:remove', z.tuple([ids]), (_e, list) => {
    docs.removeDocuments(list)
    notifyChanged(['documents', 'folders', 'tags', 'collections'], true)
  })
  handle('docs:reindex', z.tuple([ids]), (_e, list) => lib.requestReindex(list))
  handle('docs:reindexAll', null, () => lib.requestReindex('all'))
  handle('docs:opened', z.tuple([id]), (_e, d) => {
    docs.markOpened(d)
    notifyChanged(['documents'])
  })
  handle('docs:relink', z.tuple([id]), async (e, d) => {
    const doc = docs.getDocument(d)
    const win = windowOf(e)
    const ext = extensionsFor(doc.type)
    const opts: Electron.OpenDialogOptions = {
      title: tx('Locate “{name}”', { name: doc.name }),
      properties: ['openFile'],
      filters: [{ name: 'Document', extensions: ext }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    return lib.relinkDocument(d, res.filePaths[0])
  })
  handle('docs:openExternal', z.tuple([id]), async (_e, d) => {
    const doc = docs.getDocument(d)
    const err = await shell.openPath(doc.path)
    if (err) throw new Error(err)
  })
  handle('docs:openWith', z.tuple([id]), async (_e, d) => {
    const doc = docs.getDocument(d)
    if (process.platform !== 'win32') {
      // No standard "Open with" chooser outside Windows: fall back to the default application.
      const err = await shell.openPath(doc.path)
      if (err) throw new Error(err)
      return
    }
    // The Windows "Open with" dialog lets the user pick any installed application (an editor, a converter…).
    execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', win32.normalize(doc.path)], { windowsHide: false }, () => undefined)
  })
  handle('docs:showInFolder', z.tuple([id]), (_e, d) => shell.showItemInFolder(docs.getDocument(d).path))
  handle('docs:copyPath', z.tuple([ids]), (_e, list) => {
    clipboard.writeText(docs.getDocuments(list).map((d) => d.path).join('\r\n'))
  })
  handle('docs:pickFiles', null, async (e) => {
    const win = windowOf(e)
    const opts: Electron.OpenDialogOptions = {
      title: tx('Open documents'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Documents', extensions: extensionsFor() }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled) return []
    return lib.addFiles(res.filePaths)
  })
  handle('docs:addFiles', z.tuple([z.array(absPath).max(500)]), (_e, paths) => {
    if (!takeGrants(paths)) throw new Error(tx('Shelf can only open files you choose or drag into its window.'))
    return lib.addFiles(paths)
  })
  handle('docs:pdfData', z.tuple([id]), (_e, d) => readPdfData(d))
  handle('docs:content', z.tuple([id, z.object({ page: id, position: z.number().min(0).max(1) }).optional()]), (_e, d, target) => readContent(d, target))
  handle('docs:epubData', z.tuple([id]), (_e, d) => readEpubData(d))
  handle('docs:docxData', z.tuple([id]), (_e, d) => readDocxData(d))
  handle('docs:slides', z.tuple([id]), (_e, d) => readSlides(d))
  handle('docs:images', z.tuple([id]), (_e, d) => readImageInfo(d))
  handle('docs:image', z.tuple([id, z.number().int().min(0).max(100_000)]), (_e, d, i) => readImagePage(d, i))

  /* Progress & history */
  handle('progress:get', z.tuple([id]), (_e, d) => docs.getProgress(d))
  handle('progress:clearAll', null, () => {
    docs.clearAllProgress()
    notifyChanged(['documents'], true)
  })
  handle('history:clearRecent', null, () => {
    docs.clearRecent()
    notifyChanged(['documents'], true)
  })
  const progressSchema = z.object({
    documentId: id,
    page: z.number().int().min(1).nullable(),
    scroll: z.number().min(0).max(1),
    percent: z.number().min(0).max(1),
    location: z.string().max(2000).nullable().optional()
  })
  // Paths of dropped files, registered by the preload before the renderer receives them (see pathGrants.ts).
  ipcMain.on(PATH_GRANT_CHANNEL, (event, raw) => {
    try {
      verify(event)
      if (typeof raw === 'string') grantPath(raw)
    } catch (e) {
      console.warn('[shelf] path grant rejected', e)
    }
    event.returnValue = true
  })

  ipcMain.on('progress:save', (event, raw) => {
    try {
      verify(event)
      // No broadcast here: progress is saved continuously while reading; the library refreshes when shown.
      docs.saveProgress(progressSchema.parse(raw))
    } catch (e) {
      console.warn('[shelf] progress save rejected', e)
    }
  })

  /* OCR */
  const lang = z.string().regex(/^[a-z_]{3,12}(\+[a-z_]{3,12}){0,3}$/, 'Invalid OCR language.')
  handle('ocr:languages', null, () => ocr.listLanguages())
  handle('ocr:installLanguage', null, async (e) => {
    const win = windowOf(e)
    const opts: Electron.OpenDialogOptions = {
      title: tx('Install an OCR language file'),
      properties: ['openFile'],
      filters: [{ name: 'Tesseract language data', extensions: ['traineddata', 'gz'] }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    return ocr.installLanguage(res.filePaths[0])
  })
  handle('ocr:start', z.tuple([id, lang, z.object({
    quality: z.enum(['fast', 'balanced', 'high']).optional(),
    mode: z.enum(['auto', 'force', 'retry', 'resume']).optional(),
    from: id.optional(),
    to: id.optional(),
    pages: z.array(id).min(1).max(10000).optional(),
    reprocess: z.boolean().optional(),
    retries: z.boolean().optional(),
    maxMegapixels: z.number().int().min(2).max(16).optional()
  }).optional()]), (_e, d, l, options) => ocr.startOcr(d, l, options))
  handle('ocr:layout', z.tuple([id, id]), (_e, d, p) => readOcrLayout(d, p))
  handle('ocr:startBatch', z.tuple([z.array(id).min(1).max(500), lang, z.object({
    quality: z.enum(['fast', 'balanced', 'high']), retries: z.boolean(), maxMegapixels: z.number().int().min(2).max(16)
  })]), (_e, documents, language, options) => ocr.startBatch(documents, language, options))
  handle('ocr:queue', z.tuple([z.number().int().min(0).max(100_000)]), (_e, offset) => ocr.listOcrQueue(offset))
  handle('ocr:retry', z.tuple([id]), (_e, d) => ocr.retryOcr(d))
  handle('ocr:cancel', z.tuple([id]), (_e, d) => ocr.cancelOcr(d))
  handle('ocr:status', z.tuple([id]), (_e, d) => getOcrJob(d))
  handle('ocr:pageTexts', z.tuple([id]), (_e, d) => ocr.ocrPageTexts(d))

  /* Reading statistics */
  const readingSessionSchema = z.object({
    sessionKey: z.string().min(4).max(64),
    documentId: id,
    startedAt: z.number().int().positive(),
    endedAt: z.number().int().positive(),
    activeMs: z.number().int().min(0).max(24 * 3600_000),
    pagesRead: z.number().int().min(0).max(100_000),
    startPercent: z.number().min(0).max(1).nullable(),
    endPercent: z.number().min(0).max(1).nullable()
  })
  ipcMain.on('stats:session', (event, raw) => {
    try {
      verify(event)
      stats.saveSession(readingSessionSchema.parse(raw))
    } catch (e) {
      console.warn('[shelf] reading session rejected', e)
    }
  })
  handle('stats:get', null, () => stats.getStats())
  handle('stats:clear', null, () => {
    stats.clearStats()
    notifyChanged(['documents'], true)
  })

  /* Bookmarks */
  handle('bookmarks:list', z.tuple([id]), (_e, d) => org.listBookmarks(d))
  handle(
    'bookmarks:add',
    z.tuple([
      z.object({
        documentId: id,
        page: z.number().int().min(1).nullable(),
        position: z.number().min(0).max(1).nullable(),
        location: z.string().max(2000).nullable().optional(),
        label: z.string().max(200)
      })
    ]),
    (_e, b) => org.addBookmark(b)
  )
  handle('bookmarks:rename', z.tuple([id, z.string().max(200)]), (_e, b, label) => org.renameBookmark(b, label))
  handle('bookmarks:remove', z.tuple([id]), (_e, b) => org.removeBookmark(b))

  /* Highlights & notes */
  handle('highlights:list', z.tuple([id]), (_e, d) => ann.listHighlights(d))
  handle(
    'highlights:query',
    z.tuple([
      z.object({
        text: z.string().max(300).optional(),
        documentId: id.nullable().optional(),
        colors: z.array(hlColor).max(4).optional(),
        since: z.number().int().min(0).nullable().optional()
      })
    ]),
    (_e, q) => ann.queryHighlights(q)
  )
  handle(
    'highlights:add',
    z.tuple([
      z.object({
        documentId: id,
        page: z.number().int().min(1).nullable(),
        location: z.string().min(2).max(16_000), // a highlight over many PDF pages stores an anchor per page
        text: z.string().trim().min(1, 'Select some text to highlight.').max(20_000),
        color: hlColor,
        note: z.string().max(20_000).optional()
      })
    ]),
    (_e, h) => {
      const r = ann.addHighlight(h)
      notifyChanged(['highlights'])
      return r
    }
  )
  handle('highlights:update', z.tuple([id, z.object({ color: hlColor.optional(), note: z.string().max(20_000).optional() })]), (_e, h, patch) => {
    const r = ann.updateHighlight(h, patch)
    notifyChanged(['highlights'])
    return r
  })
  handle('highlights:remove', z.tuple([id]), (_e, h) => {
    ann.removeHighlight(h)
    notifyChanged(['highlights'])
  })
  handle(
    'highlights:export',
    z.tuple([
      z.object({
        text: z.string().max(300).optional(),
        documentId: id.nullable().optional(),
        colors: z.array(hlColor).max(4).optional(),
        since: z.number().int().min(0).nullable().optional()
      }),
      z.object({ includeNotes: z.boolean() })
    ]),
    async (e, q, o) => {
      const highlights = ann.queryHighlights(q, 1_000_000)
      const docIds = [...new Set(highlights.map((h) => h.documentId))]
      // A single document is exported even when it only has notes.
      if (q.documentId && !docIds.includes(q.documentId)) docIds.push(q.documentId)
      const records = docs.getDocuments(docIds)
      // Documents in title order; the Markdown keeps each document's highlights in reading order.
      const label = (d: { name: string; title: string | null }): string => (d.title?.trim() || d.name).toLocaleLowerCase()
      records.sort((a, b) => label(a).localeCompare(label(b)))
      const notes = o.includeNotes ? records.flatMap((d) => ann.listNotes(d.id)) : []
      if (!highlights.length && !notes.length) throw new Error(tx('There is nothing to export.'))

      const single = q.documentId ? records.find((d) => d.id === q.documentId) : undefined
      const title = single ? tx('{title} — highlights', { title: single.title?.trim() || single.name.replace(/\.[^.]+$/, '') }) : tx('Highlights and notes')
      const win = windowOf(e)
      const opts: Electron.SaveDialogOptions = {
        title: tx('Export highlights'),
        defaultPath: join(app.getPath('documents'), `${safeFileName(title)}.md`),
        filters: [
          { name: 'Markdown', extensions: ['md'] },
          { name: tx('Text'), extensions: ['txt'] }
        ]
      }
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
      if (res.canceled || !res.filePath) return null
      const links = getDb().transaction(() => new Map(highlights.flatMap((h) => {
        // The document or highlight may have been removed while the save dialog was open.
        const current = ann.findHighlight(h.id)
        return current?.documentId === h.documentId && current.createdAt === h.createdAt ? [[h.id, highlightLink(current)] as const] : []
      })))()
      writeFileSync(res.filePath, highlightsToMarkdown(records, highlights, notes, { title, links }), 'utf8')
      return res.filePath
    }
  )
  const noteBody = z.string().trim().min(1, 'A note cannot be empty.').max(50_000)
  handle('notes:list', z.tuple([id]), (_e, d) => ann.listNotes(d))
  handle('notes:add', z.tuple([id, noteBody]), (_e, d, body) => {
    const r = ann.addNote(d, body)
    sidecar.markDocsDirty([d])
    notifyChanged(['notes'])
    return r
  })
  handle('notes:update', z.tuple([id, noteBody]), (_e, n, body) => {
    const r = ann.updateNote(n, body)
    sidecar.markDocsDirty([r.documentId])
    notifyChanged(['notes'])
    return r
  })
  handle('notes:remove', z.tuple([id]), (_e, n) => {
    const doc = sidecar.docOfNote(n)
    ann.removeNote(n)
    if (doc !== null) sidecar.markDocsDirty([doc])
    notifyChanged(['notes'])
  })

  /* Tags */
  handle('tags:list', null, () => org.listTags())
  handle('tags:create', z.tuple([name, color]), (_e, n, c) => {
    const t = org.createTag(n, c)
    notifyChanged(['tags'], true)
    return t
  })
  handle('tags:update', z.tuple([id, z.object({ name: name.optional(), color: color.optional() })]), (_e, t, patch) => {
    org.updateTag(t, patch)
    if (patch.name !== undefined) sidecar.markDocsDirty(sidecar.docsWithTag(t))
    notifyChanged(['tags', 'documents'], true)
  })
  handle('tags:delete', z.tuple([id]), (_e, t) => {
    const tagged = sidecar.docsWithTag(t)
    org.deleteTag(t)
    sidecar.markDocsDirty(tagged)
    notifyChanged(['tags', 'documents'], true)
  })
  handle('tags:assign', z.tuple([ids, id, z.boolean()]), (_e, list, t, v) => {
    org.assignTag(list, t, v)
    sidecar.markDocsDirty(list)
    notifyChanged(['tags', 'documents'], true)
  })

  /* Collections */
  handle('collections:list', null, () => org.listCollections())
  handle('collections:create', z.tuple([name]), (_e, n) => {
    const c = org.createCollection(n)
    notifyChanged(['collections'], true)
    return c
  })
  handle('collections:rename', z.tuple([id, name]), (_e, c, n) => {
    org.renameCollection(c, n)
    notifyChanged(['collections'], true)
  })
  handle('collections:delete', z.tuple([id]), (_e, c) => {
    org.deleteCollection(c)
    notifyChanged(['collections', 'documents'], true)
  })
  handle('collections:add', z.tuple([id, ids]), (_e, c, list) => {
    org.addToCollection(c, list)
    notifyChanged(['collections', 'documents'], true)
  })
  handle('collections:removeDocs', z.tuple([id, ids]), (_e, c, list) => {
    org.removeFromCollection(c, list)
    notifyChanged(['collections', 'documents'], true)
  })
  handle('collections:ofDocs', z.tuple([ids]), (_e, list) => org.collectionsOfDocs(list))

  /* Search */
  handle(
    'search:query',
    z.tuple([
      z.object({
        q: z.string().max(500),
        scope: z.enum(['documents', 'annotations', 'all']).optional(),
        types: z.array(docType).optional(),
        folderId: z.number().int().min(0).nullable().optional(),
        tagIds: z.array(id).max(50).optional(),
        limit: z.number().int().min(1).max(300).optional()
      })
    ]),
    (_e, q) => search(q)
  )
  handle('search:rebuild', null, () => lib.rebuildFts())
  handle('search:passages', z.tuple([id, z.string().max(500), z.number().int().min(0).max(6_000_000)]), (_e, documentId, q, offset) => searchPassages(documentId, q, offset))
}
