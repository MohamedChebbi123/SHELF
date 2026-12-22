import { useEffect, useState, type ReactNode } from 'react'
import { ArchiveRestore, BookMarked, Download, ExternalLink, FileJson, FolderOpen, FolderPlus, Languages, Palette, RefreshCw, RotateCcw, Save, Trash2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { addFolder, newTag, refreshAll, removeFolder, setFolderSidecar } from '@/lib/actions'
import { cn, formatBytes, plural, timeAgo, TAG_COLORS } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useTabs } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Segmented, Switch } from '@/components/ui/misc'
import { ShortcutSettings } from './ShortcutSettings'
import { OCR_QUALITY_LABEL, ocrLanguageOptions } from '@/components/reader/OcrBanner'
import { OCR_QUALITIES } from '@shared/types'
import { OPTIONAL_SCAN_TYPES, SORT_KEYS, SORT_LABELS, type ExcludedFile, type OptionalScanType, type FolderRecord, type OcrLanguage, type SortKey, type StorageStats, type UpdateStatus } from '@shared/types'
import { getLocale, LANGUAGES, t as tx } from '@shared/i18n'


const SECTIONS = ['Language', 'Appearance', 'Library', 'Reader', 'OCR', 'Tags', 'Backup', 'Storage', 'Shortcuts', 'Updates', 'About'] as const

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-8 border-b border-line py-3.5 last:border-0">
      <div className="min-w-0">
        <p className="text-[13px] text-fg">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-subtle">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

const OPTIONAL_SCAN_TEXT: Record<OptionalScanType, { label: string; hint: string }> = {
  image: { label: 'Include images in folder scans', hint: 'Photos and scans (JPEG, PNG, TIFF…). Text in them can be found once you run OCR.' },
  html: { label: 'Include web pages in folder scans', hint: 'Saved web pages (.html, .htm).' },
  csv: { label: 'Include CSV files in folder scans', hint: 'Tables saved as .csv.' }
}

/** Folders often hold photos, web pages or data files that are not documents: scans add them only when asked. */
function OptionalScanRows({ types, onChange }: { types: OptionalScanType[]; onChange: (types: OptionalScanType[]) => void }) {
  return (
    <>
      {OPTIONAL_SCAN_TYPES.map((t) => (
        <Row key={t} label={tx(OPTIONAL_SCAN_TEXT[t].label)} hint={tx(OPTIONAL_SCAN_TEXT[t].hint)}>
          <Switch
            checked={types.includes(t)}
            onCheckedChange={(on) => onChange(on ? [...types.filter((x) => x !== t), t] : types.filter((x) => x !== t))}
          />
        </Row>
      ))}
    </>
  )
}

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={`settings-${id}`} className="scroll-mt-6">
      <h2 className="mb-2 font-display text-[15px] font-semibold text-fg">{title}</h2>
      <div className="mb-10 rounded-xl border border-line bg-surface px-5">{children}</div>
    </section>
  )
}

function Select<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="h-8 rounded-md border border-line bg-surface-2 px-2 text-[13px] text-fg outline-none focus:border-accent/60"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}


export function SettingsView() {
  const s = useApp((x) => x.settings)
  const set = useApp((x) => x.updateSettings)
  const info = useApp((x) => x.info)
  const folders = useApp((x) => x.folders)
  const tags = useApp((x) => x.tags)
  const [stats, setStats] = useState<StorageStats | null>(null)
  const [openExcluded, setOpenExcluded] = useState<number | null>(null)
  const [section, setSection] = useState<string>('Language')

  const loadStats = (): void => {
    void api('app:stats').then(setStats).catch(() => undefined)
  }
  useEffect(loadStats, [folders])

  const confirm = (title: string, message: string, label: string, fn: () => Promise<unknown>, done: string): void =>
    useUi.getState().askConfirm({
      title: tx(title),
      message: tx(message),
      confirmLabel: tx(label),
      danger: true,
      async onConfirm() {
        try {
          await fn()
          toast.success(tx(done))
          loadStats()
        } catch (e) {
          toast.error(errorMessage(e))
        }
      }
    })

  return (
    <div className="flex h-full bg-bg">
      <nav className="w-48 shrink-0 border-r border-line px-3 pt-6">
        <p className="mb-2 px-2 font-display text-[18px] font-semibold text-fg">{tx('Settings')}</p>
        {SECTIONS.map((name) => (
          <button
            key={name}
            data-tour={`settings-${name}`}
            onClick={() => {
              setSection(name)
              document.getElementById(`settings-${name}`)?.scrollIntoView({ behavior: 'smooth' })
            }}
            className={cn('flex h-8 w-full items-center rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-fg', section === name && 'bg-active text-fg')}
          >
            {tx(name)}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[720px] px-8 pb-16 pt-7">
          <Card id="Language" title={tx('Language')}>
            <Row label={tx('Interface language')} hint={tx('“System language” follows Windows. Documents are never translated.')}>
              <div className="flex items-center gap-2">
                <Languages size={15} className="text-muted" />
                <Select
                  value={s.language}
                  onChange={(language) => void set({ language })}
                  options={LANGUAGES.map((l) => ({ value: l.value, label: l.value === 'auto' ? tx(l.label) : l.label }))}
                />
              </div>
            </Row>
          </Card>

          <Card id="Appearance" title={tx('Appearance')}>
            <div className="flex items-center gap-4 py-4">
              <div className="flex size-10 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Palette size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-fg">{tx('Appearance Studio')}</p>
                <p className="text-xs text-subtle">{tx('Ten themes plus Classic, colors, fonts, density, effects, backgrounds, profiles and custom CSS.')}</p>
              </div>
              <Button variant="primary" onClick={() => useTabs.getState().showView('appearance')}>
                {tx('Open Studio')}
              </Button>
            </div>
          </Card>

          <Card id="Library" title={tx('Library')}>
            <Row label={tx('Default view')}>
              <Segmented
                value={s.defaultView}
                onChange={(defaultView) => void set({ defaultView })}
                options={[
                  { value: 'grid', label: tx('Grid') },
                  { value: 'list', label: tx('List') }
                ]}
              />
            </Row>
            <Row label={tx('Default sorting')}>
              <Select<SortKey>
                value={s.defaultSort}
                onChange={(defaultSort) => void set({ defaultSort })}
                options={SORT_KEYS.map((value) => ({ value, label: tx(SORT_LABELS[value]) }))}
              />
            </Row>
            <Row label={tx('Automatic folder refresh')} hint={tx('Watch library folders for changes and rescan at startup.')}>
              <Switch checked={s.autoRefresh} onCheckedChange={(autoRefresh) => void set({ autoRefresh })} />
            </Row>
            <OptionalScanRows types={s.scanOptionalTypes} onChange={(scanOptionalTypes) => void set({ scanOptionalTypes })} />
            <Row label={tx('Restore tabs on launch')}>
              <Switch checked={s.restoreTabs} onCheckedChange={(restoreTabs) => void set({ restoreTabs })} />
            </Row>
            <Row label={tx('Remember reading position')}>
              <Switch checked={s.rememberPosition} onCheckedChange={(rememberPosition) => void set({ rememberPosition })} />
            </Row>
            <div className="border-b border-line py-3.5 last:border-0">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[13px] text-fg">{tx('Library folders')}</p>
                <Button size="sm" onClick={() => void addFolder()}>
                  <FolderPlus size={13} /> {tx('Add folder')}
                </Button>
              </div>
              {folders.length === 0 && <p className="text-xs text-subtle">{tx('No folders yet.')}</p>}
              {folders.map((f) => (
                <div key={f.id}>
                <div className="group flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-hover">
                  <FolderOpen size={15} className={f.missing ? 'text-danger' : 'text-muted'} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-fg">{f.path}</p>
                    <p className="text-2xs text-subtle">
                      {plural(f.docCount, 'document')} · {tx('scanned {when}', { when: timeAgo(f.lastScannedAt) })}
                      {f.missing && <span className="text-danger"> · {tx('folder not found')}</span>}
                      {f.sidecar && <span> · {tx('tags saved next to files')}</span>}
                      {f.excludedCount > 0 && (
                        <>
                          {' · '}
                          <button className="underline decoration-dotted underline-offset-2 hover:text-fg" onClick={() => setOpenExcluded(openExcluded === f.id ? null : f.id)}>
                            {tx('{count} removed from Shelf', { count: plural(f.excludedCount, 'file') })}
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                  <SidecarToggle folder={f} />
                  <Button size="icon-sm" variant="ghost" title={tx('Refresh')} onClick={() => void api('folders:refresh', f.id).then(() => toast.info(tx('Refreshing “{name}”…', { name: f.name })))}>
                    <RefreshCw size={14} />
                  </Button>
                  <Button size="icon-sm" variant="ghost" title={tx('Remove from Shelf')} className="hover:text-danger" onClick={() => removeFolder(f.id, f.name)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
                {openExcluded === f.id && f.excludedCount > 0 && <ExcludedFiles folder={f} />}
                </div>
              ))}
            </div>
          </Card>

          <Card id="Reader" title={tx('Reader')}>
            <div className="flex items-center gap-4 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-fg">{tx('Reading appearance')}</p>
                <p className="text-xs text-subtle">{tx('Reader theme, fonts, spacing and PDF page tone are independent of the app theme and live in Appearance Studio → Reader.')}</p>
              </div>
              <Button onClick={() => useTabs.getState().showView('appearance')}>{tx('Open reader settings')}</Button>
            </div>
            <Row label={tx('Ask before opening web links')} hint={tx('Links in documents open in your browser. Shelf shows the full address and asks first.')}>
              <Switch checked={s.confirmExternalLinks} onCheckedChange={(confirmExternalLinks) => void set({ confirmExternalLinks })} />
            </Row>
          </Card>

          <OcrCard />

          <Card id="Tags" title={tx('Tags')}>
            <div className="py-3.5">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs text-subtle">{tx('Right-click a tag in the sidebar for more options.')}</p>
                <Button size="sm" onClick={() => newTag()}>
                  {tx('New tag')}
                </Button>
              </div>
              {tags.length === 0 && <p className="text-xs text-subtle">{tx('No tags yet.')}</p>}
              {tags.map((t) => (
                <TagRow key={t.id} id={t.id} name={t.name} color={t.color} count={t.count} />
              ))}
            </div>
          </Card>

          <BackupCard />

          <Card id="Storage" title={tx('Storage')}>
            <Row label={tx('Database location')} hint={<span className="select-text break-all font-mono">{info?.dbPath}</span>}>
              <span />
            </Row>
            <Row label={tx('Indexed library')}>
              <span className="text-xs text-muted">
                {stats ? `${plural(stats.documents, 'document')} · ${plural(stats.folders, 'folder')}` : '…'}
              </span>
            </Row>
            <Row label={tx('Extracted text')} hint={stats && stats.failed > 0 ? tx('{count} document(s) could not be indexed', { count: stats.failed }) : undefined}>
              <span className="text-xs text-muted">{stats ? tx('{count} M characters', { count: (stats.textBytes / 1_000_000).toLocaleString(getLocale(), { maximumFractionDigits: 1 }) }) : '…'}</span>
            </Row>
            <Row label={tx('Disk usage')} hint={tx('Database and thumbnails. Your documents are not copied.')}>
              <span className="text-xs text-muted">{stats ? tx('{db} + {thumbs} thumbnails', { db: formatBytes(stats.dbBytes), thumbs: formatBytes(stats.thumbBytes) }) : '…'}</span>
            </Row>
            <div className="flex flex-wrap gap-2 py-3.5">
              <Button size="sm" onClick={() => void refreshAll().then(() => toast.info(tx('Refreshing all folders…')))}>
                <RefreshCw size={13} /> {tx('Refresh library')}
              </Button>
              <Button
                size="sm"
                onClick={() => void api('search:rebuild').then(() => toast.success(tx('Search index rebuilt'))).catch((e: Error) => toast.error(e.message))}
              >
                {tx('Rebuild search index')}
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  confirm('Re-index all documents?', 'Shelf will extract text from every document again. This can take a while for large libraries.', 'Re-index', () => api('docs:reindexAll'), 'Re-indexing started')
                }
              >
                {tx('Re-index all documents')}
              </Button>
              <Button size="sm" onClick={() => confirm('Clear recent history?', 'The “Recently Opened” list will be emptied.', 'Clear', () => api('history:clearRecent'), 'Recent history cleared')}>
                {tx('Clear recent history')}
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  confirm('Reset reading progress?', 'Saved reading positions for all documents will be forgotten. Bookmarks are kept.', 'Reset', () => api('progress:clearAll'), 'Reading progress reset')
                }
              >
                {tx('Reset reading progress')}
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  confirm(
                    'Reset all settings?',
                    'Every setting on this page goes back to its default. Your library, highlights, notes, tags and themes are not affected.',
                    'Reset',
                    async () => useApp.setState({ settings: await api('settings:reset') }),
                    'Settings reset'
                  )
                }
              >
                <RotateCcw size={13} /> {tx('Reset settings')}
              </Button>
            </div>
          </Card>

          <BackupCard />

          <Card id="Shortcuts" title={tx('Keyboard shortcuts')}>
            <ShortcutSettings />
          </Card>

          <UpdatesCard />

          <Card id="About" title={tx('About')}>
            <div className="flex items-start gap-4 py-5">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg">
                <BookMarked size={22} />
              </div>
              <div className="text-[13px] leading-relaxed text-muted">
                <p className="text-[15px] font-semibold text-fg">
                  Shelf <span className="text-xs font-normal text-subtle">{tx('version {version}', { version: info?.version ?? '' })}</span>
                </p>
                <p className="mt-1">{tx('Drop your documents into Shelf. Find anything. Open everything. Read without distractions.')}</p>
                <p className="mt-3">
                  <span className="font-medium text-fg">{tx('Private by design.')}</span>{' '}
                  {tx('Shelf works entirely on this computer: no account, no analytics, no cloud and no network requests. Your files are never moved, renamed or uploaded, and never modified unless you choose “Write to file” for a document — Shelf only keeps its own index, thumbnails and reading data in its local database, and, only if you turn it on for a folder, a small “.shelf.json” file with your tags.')}{' '}
                  {tx('The only exception is the update check under Updates, which stays off unless you turn it on.')}
                </p>
                <p className="mt-3 text-xs text-subtle">
                  Electron {info?.electron} · Chromium {info?.chrome} · Node {info?.node} · SQLite FTS5 · PDF.js · Mammoth
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

function BackupCard() {
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null)

  const backup = async (): Promise<void> => {
    setBusy('backup')
    try {
      const r = await api('backup:create')
      if (r) toast.success(tx('Backup saved: {documents}, {highlights}, {notes}', { documents: plural(r.documents, 'document'), highlights: plural(r.highlights, 'highlight'), notes: plural(r.notes, 'note') }))
    } catch (e) {
      toast.error(tx('Backup failed: {error}', { error: errorMessage(e) }))
    } finally {
      setBusy(null)
    }
  }

  const restore = async (): Promise<void> => {
    setBusy('restore')
    try {
      // On success Shelf restarts; the promise resolves false if the user cancels.
      await api('backup:restore')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card id="Backup" title={tx('Backup')}>
      <Row
        label={tx('Back up your library')}
        hint={tx('Saves highlights, notes, tags, collections, bookmarks, reading progress, statistics, settings and themes to one file. Your documents themselves are not included.')}
      >
        <Button size="sm" variant="primary" disabled={busy !== null} onClick={() => void backup()}>
          <Save size={13} /> {busy === 'backup' ? tx('Backing up…') : tx('Back up…')}
        </Button>
      </Row>
      <Row
        label={tx('Restore from a backup')}
        hint={tx('Replaces the current library with a backup, for example on a new computer. Shelf asks before replacing anything, then restarts.')}
      >
        <Button size="sm" disabled={busy !== null} onClick={() => void restore()}>
          <ArchiveRestore size={13} /> {busy === 'restore' ? tx('Checking backup…') : tx('Restore…')}
        </Button>
      </Row>
    </Card>
  )
}

function OcrCard() {
  const lang = useApp((x) => x.settings.ocrLanguage)
  const quality = useApp((x) => x.settings.ocrQuality)
  const retries = useApp((x) => x.settings.ocrRetries)
  const pixels = useApp((x) => x.settings.ocrMaxMegapixels)
  const set = useApp((x) => x.updateSettings)
  const [langs, setLangs] = useState<OcrLanguage[]>([])
  const load = (): void => {
    void api('ocr:languages').then(setLangs).catch(() => undefined)
  }
  useEffect(load, [])
  return (
    <Card id="OCR" title={tx('Text recognition (OCR)')}>
      <Row
        label={tx('Default language')}
        hint={tx('Used when you recognize text in a scanned PDF. OCR only runs when you start it, entirely on this computer.')}
      >
        <Select
          value={lang}
          onChange={(ocrLanguage) => void set({ ocrLanguage })}
          options={ocrLanguageOptions(langs)}
        />
      </Row>
      <Row label={tx('OCR quality')}>
        <Select value={quality} onChange={(ocrQuality) => void set({ ocrQuality })}
          options={OCR_QUALITIES.map((value) => ({ value, label: tx(OCR_QUALITY_LABEL[value]) }))} />
      </Row>
      <Row label={tx('Automatic OCR retries')}>
        <Switch checked={retries} onCheckedChange={(ocrRetries) => void set({ ocrRetries })} aria-label={tx('Automatic OCR retries')} />
      </Row>
      <Row label={tx('OCR render limit')} hint={tx('Maximum megapixels per OCR render.')}>
        <Select value={String(pixels)} onChange={(value) => void set({ ocrMaxMegapixels: Number(value) })}
          options={[2, 4, 6, 8, 10, 12, 16].map((value) => ({ value: String(value), label: `${value} MP` }))} />
      </Row>
      <div className="py-3.5">
        <div className="mb-2 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13px] text-fg">{tx('Installed languages')}</p>
            <p className="mt-0.5 text-xs text-subtle">Tesseract.js · LSTM</p>
            <p className="mt-0.5 text-xs text-subtle">
              {tx('English, French and Arabic are built in: choose one above, nothing to install. For another language, get its .traineddata file (for example from the tessdata_best repository) and install it here. Shelf never downloads language data.')}
            </p>
          </div>
          <Button
            size="sm"
            onClick={() =>
              void api('ocr:installLanguage')
                .then((l) => {
                  if (l) {
                    toast.success(tx('Installed OCR language: {name}', { name: l.name }))
                    load()
                  }
                })
                .catch((e: Error) => toast.error(e.message))
            }
          >
            {tx('Install language file…')}
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {langs.map((l) => (
            <span key={l.code} className="inline-flex h-6 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs text-muted">
              {tx(l.name)}
              <span className="font-mono text-2xs text-subtle">{l.code}</span>
              {l.bundled && <span className="text-2xs text-subtle">· {tx('built in')}</span>}
            </span>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-subtle">
          {tx('Arabic is supported: recognized Arabic text is stored in reading order and shown right-to-left in search results. Accuracy depends on scan quality; pages are processed one at a time in the background so Shelf stays responsive.')}
        </p>
      </div>
    </Card>
  )
}

function TagRow({ id, name, color, count }: { id: number; name: string; color: string | null; count: number }) {
  const reload = (): Promise<void> => useApp.getState().loadTags()
  return (
    <div className="group flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-hover">
      <div className="flex gap-1">
        {TAG_COLORS.map((c) => (
          <button
            key={c}
            onClick={() => void api('tags:update', id, { color: c }).then(reload)}
            className={cn('size-3.5 rounded-full transition-transform hover:scale-125', color === c && 'ring-2 ring-fg/60 ring-offset-1 ring-offset-[var(--surface)]')}
            style={{ background: c }}
            aria-label={tx('Set color {value}', { value: c })}
          />
        ))}
      </div>
      <button
        className="min-w-0 flex-1 truncate text-left text-[13px] text-fg hover:underline"
        onClick={() =>
          useUi.getState().askPrompt({
            title: tx('Rename tag'),
            initial: name,
            confirmLabel: tx('Rename'),
            async onSubmit(v) {
              await api('tags:update', id, { name: v })
              await reload()
            }
          })
        }
      >
        {name}
      </button>
      <span className="text-xs text-subtle">{plural(count, 'document')}</span>
      <Button
        size="icon-sm"
        variant="ghost"
        className="opacity-0 hover:text-danger group-hover:opacity-100"
        onClick={() =>
          useUi.getState().askConfirm({
            title: tx('Delete tag “{name}”?', { name }),
            message: tx('The tag is removed from all documents.'),
            confirmLabel: tx('Delete'),
            danger: true,
            async onConfirm() {
              await api('tags:delete', id)
              await reload()
            }
          })
        }
        aria-label={tx('Delete tag')}
      >
        <Trash2 size={14} />
      </Button>
    </div>
  )
}

/** Files removed from a library folder: scans skip them until they are restored here. */
function ExcludedFiles({ folder }: { folder: FolderRecord }) {
  const [files, setFiles] = useState<ExcludedFile[] | null>(null)
  const { excludedCount } = folder
  useEffect(() => {
    let live = true
    void api('folders:excluded', folder.id).then(
      (list) => live && setFiles(list),
      (e) => toast.error(errorMessage(e))
    )
    return () => {
      live = false
    }
  }, [folder.id, excludedCount])
  const restore = (paths: string[] | null): void => {
    void api('folders:unexclude', folder.id, paths).then(
      (n) => toast.success(tx('{count} will be added back to your library', { count: plural(n, 'file') })),
      (e) => toast.error(errorMessage(e))
    )
  }
  return (
    <div className="mb-2 ml-9 mr-2 rounded-md border border-line bg-elevated p-2">
      <div className="mb-1 flex items-center justify-between gap-3">
        <p className="text-2xs text-subtle">{tx('Scans of this folder skip these files. Restore a file to add it to your library again.')}</p>
        <Button size="sm" variant="ghost" onClick={() => restore(null)}>
          <RotateCcw size={13} /> {tx('Restore all')}
        </Button>
      </div>
      {files === null ? (
        <p className="px-1 text-2xs text-subtle">…</p>
      ) : (
        <ul className="max-h-56 overflow-y-auto">
          {files.map((x) => (
            <li key={x.path} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-hover">
              <span className={cn('min-w-0 flex-1 truncate text-xs', x.exists ? 'text-fg' : 'text-subtle line-through')} title={x.path}>
                {x.relPath}
              </span>
              {!x.exists && <span className="text-2xs text-subtle">{tx('not found')}</span>}
              <Button size="sm" variant="ghost" onClick={() => restore([x.path])}>
                {tx('Restore')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Opt-in ".shelf.json" file next to the documents of one library folder. */
function SidecarToggle({ folder }: { folder: FolderRecord }) {
  const [busy, setBusy] = useState(false)
  const toggle = (on: boolean): void => {
    setBusy(true)
    void setFolderSidecar(folder, on).finally(() => setBusy(false))
  }
  return (
    <label
      className="flex shrink-0 items-center gap-1.5 text-2xs text-subtle"
      title={tx('Keep tags, favorites, edited metadata and notes in a “.shelf.json” file in each folder, so they travel with your files.')}
    >
      <FileJson size={13} />
      {tx('Tag file')}
      <Switch checked={folder.sidecar} disabled={busy || folder.missing} onCheckedChange={toggle} />
    </label>
  )
}


/** Settings → Updates: automatic checks (off by default), "Check now", and the state of a found update. */
function UpdatesCard() {
  const s = useApp((x) => x.settings)
  const set = useApp((x) => x.updateSettings)
  const [u, setU] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    void api('update:status').then(setU).catch(() => undefined)
    return window.shelf.on('update:status', setU)
  }, [])

  const run = (channel: 'update:check' | 'update:download' | 'update:install' | 'update:openPage'): void => {
    void api(channel)
      .then((r) => r && setU(r))
      .catch((e) => toast.error(errorMessage(e)))
  }

  if (u?.state === 'unsupported') {
    return (
      <Card id="Updates" title={tx('Updates')}>
        <Row label={tx('Updates')} hint={tx('This copy of Shelf cannot update itself (it was not installed with the Shelf installer). Download new versions from the releases page.')}>
          <Button onClick={() => run('update:openPage')}>
            <ExternalLink size={14} /> {tx('Releases page')}
          </Button>
        </Row>
      </Card>
    )
  }

  let line: string
  switch (u?.state) {
    case 'checking':
      line = tx('Checking for updates…')
      break
    case 'none':
      line = tx('Shelf {version} is the latest version.', { version: u.current })
      break
    case 'available':
      line = u.canInstall ? tx('Shelf {version} is available.', { version: u.version ?? '' }) : tx('Shelf {version} is available. Download it from its release page.', { version: u.version ?? '' })
      break
    case 'downloading':
      line = tx('Downloading Shelf {version}… {percent}%', { version: u.version ?? '', percent: u.percent ?? 0 })
      break
    case 'ready':
      line = u.installOnQuit
        ? tx('Shelf {version} is ready. It will be installed when you quit.', { version: u.version ?? '' })
        : tx('Shelf {version} is downloaded. Installing it asks for your password.', { version: u.version ?? '' })
      break
    case 'installing':
      line = tx('Installing Shelf {version}…', { version: u.version ?? '' })
      break
    case 'error':
      line = u.error ?? tx('Shelf could not check for updates. Check your internet connection and try again.')
      break
    default:
      line = tx('You are using Shelf {version}.', { version: u?.current ?? '' })
  }
  const busy = u?.state === 'checking' || u?.state === 'downloading' || u?.state === 'installing'

  return (
    <Card id="Updates" title={tx('Updates')}>
      <Row
        label={tx('Check for updates automatically')}
        hint={tx('Shelf asks GitHub every few hours whether a newer version exists. Nothing about you or your library is sent. Only newer versions are installed.')}
      >
        <Switch checked={s.checkUpdates} onCheckedChange={(checkUpdates) => void set({ checkUpdates })} />
      </Row>
      <Row label={line} hint={u?.checkedAt ? tx('Last checked {when}', { when: timeAgo(u.checkedAt) }) : undefined}>
        <div className="flex gap-2">
          {u?.state === 'ready' && (
            <Button variant="primary" onClick={() => run('update:install')}>
              <Download size={14} /> {u.installOnQuit ? tx('Restart now') : tx('Install and restart')}
            </Button>
          )}
          {u?.state === 'available' && (
            <Button variant="primary" onClick={() => run(u.canInstall ? 'update:download' : 'update:openPage')}>
              {u.canInstall ? <Download size={14} /> : <ExternalLink size={14} />} {tx('Download')}
            </Button>
          )}
          {u?.state !== 'ready' && u?.state !== 'installing' && (
            <Button disabled={busy} onClick={() => run('update:check')}>
              <RefreshCw size={14} className={cn(u?.state === 'checking' && 'animate-spin')} /> {tx('Check now')}
            </Button>
          )}
        </div>
      </Row>
      {u?.state === 'downloading' && (
        <div
          role="progressbar"
          aria-label={line}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={u.percent ?? 0}
          className="h-1.5 overflow-hidden rounded-full bg-line"
        >
          <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${u.percent ?? 0}%` }} />
        </div>
      )}
    </Card>
  )
}
