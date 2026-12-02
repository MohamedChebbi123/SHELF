import { useEffect, useState, type ReactNode } from 'react'
import { ArchiveRestore, BookMarked, FolderOpen, FolderPlus, Palette, RefreshCw, RotateCcw, Save, Trash2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { addFolder, newTag, refreshAll, removeFolder } from '@/lib/actions'
import { cn, formatBytes, plural, timeAgo, TAG_COLORS } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useTabs } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Kbd, Segmented, Switch } from '@/components/ui/misc'
import type { OcrLanguage, SortKey, StorageStats } from '@shared/types'


const SECTIONS = ['Appearance', 'Library', 'Reader', 'OCR', 'Tags', 'Backup', 'Storage', 'Shortcuts', 'About'] as const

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
  const [section, setSection] = useState<string>('Appearance')

  const loadStats = (): void => {
    void api('app:stats').then(setStats).catch(() => undefined)
  }
  useEffect(loadStats, [folders])

  const confirm = (title: string, message: string, label: string, fn: () => Promise<unknown>, done: string): void =>
    useUi.getState().askConfirm({
      title,
      message,
      confirmLabel: label,
      danger: true,
      async onConfirm() {
        try {
          await fn()
          toast.success(done)
          loadStats()
        } catch (e) {
          toast.error(errorMessage(e))
        }
      }
    })

  return (
    <div className="flex h-full bg-bg">
      <nav className="w-48 shrink-0 border-r border-line px-3 pt-6">
        <p className="mb-2 px-2 font-display text-[18px] font-semibold text-fg">Settings</p>
        {SECTIONS.map((name) => (
          <button
            key={name}
            onClick={() => {
              setSection(name)
              document.getElementById(`settings-${name}`)?.scrollIntoView({ behavior: 'smooth' })
            }}
            className={cn('flex h-8 w-full items-center rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-fg', section === name && 'bg-active text-fg')}
          >
            {name}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[720px] px-8 pb-16 pt-7">
          <Card id="Appearance" title="Appearance">
            <div className="flex items-center gap-4 py-4">
              <div className="flex size-10 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Palette size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-fg">Appearance Studio</p>
                <p className="text-xs text-subtle">Ten themes plus Classic, colors, fonts, density, effects, backgrounds, profiles and custom CSS.</p>
              </div>
              <Button variant="primary" onClick={() => useTabs.getState().showView('appearance')}>
                Open Studio
              </Button>
            </div>
          </Card>

          <Card id="Library" title="Library">
            <Row label="Default view">
              <Segmented
                value={s.defaultView}
                onChange={(defaultView) => void set({ defaultView })}
                options={[
                  { value: 'grid', label: 'Grid' },
                  { value: 'list', label: 'List' }
                ]}
              />
            </Row>
            <Row label="Default sorting">
              <Select<SortKey>
                value={s.defaultSort}
                onChange={(defaultSort) => void set({ defaultSort })}
                options={[
                  { value: 'added', label: 'Recently added' },
                  { value: 'opened', label: 'Recently opened' },
                  { value: 'name-asc', label: 'Name (A–Z)' },
                  { value: 'name-desc', label: 'Name (Z–A)' },
                  { value: 'modified', label: 'Date modified' },
                  { value: 'size', label: 'File size' }
                ]}
              />
            </Row>
            <Row label="Automatic folder refresh" hint="Watch library folders for changes and rescan at startup.">
              <Switch checked={s.autoRefresh} onCheckedChange={(autoRefresh) => void set({ autoRefresh })} />
            </Row>
            <Row label="Restore tabs on launch">
              <Switch checked={s.restoreTabs} onCheckedChange={(restoreTabs) => void set({ restoreTabs })} />
            </Row>
            <Row label="Remember reading position">
              <Switch checked={s.rememberPosition} onCheckedChange={(rememberPosition) => void set({ rememberPosition })} />
            </Row>
            <div className="border-b border-line py-3.5 last:border-0">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[13px] text-fg">Library folders</p>
                <Button size="sm" onClick={() => void addFolder()}>
                  <FolderPlus size={13} /> Add folder
                </Button>
              </div>
              {folders.length === 0 && <p className="text-xs text-subtle">No folders yet.</p>}
              {folders.map((f) => (
                <div key={f.id} className="group flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-hover">
                  <FolderOpen size={15} className={f.missing ? 'text-danger' : 'text-muted'} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-fg">{f.path}</p>
                    <p className="text-2xs text-subtle">
                      {plural(f.docCount, 'document')} · scanned {timeAgo(f.lastScannedAt)}
                      {f.missing && <span className="text-danger"> · folder not found</span>}
                    </p>
                  </div>
                  <Button size="icon-sm" variant="ghost" title="Refresh" onClick={() => void api('folders:refresh', f.id).then(() => toast.info(`Refreshing "${f.name}"…`))}>
                    <RefreshCw size={14} />
                  </Button>
                  <Button size="icon-sm" variant="ghost" title="Remove from Shelf" className="hover:text-danger" onClick={() => removeFolder(f.id, f.name)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          <Card id="Reader" title="Reader">
            <div className="flex items-center gap-4 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-fg">Reading appearance</p>
                <p className="text-xs text-subtle">Reader theme, fonts, spacing and PDF page tone are independent of the app theme and live in Appearance Studio → Reader.</p>
              </div>
              <Button onClick={() => useTabs.getState().showView('appearance')}>Open reader settings</Button>
            </div>
            <Row label="Ask before opening web links" hint="Links in documents open in your browser. Shelf shows the full address and asks first.">
              <Switch checked={s.confirmExternalLinks} onCheckedChange={(confirmExternalLinks) => void set({ confirmExternalLinks })} />
            </Row>
          </Card>

          <OcrCard />

          <Card id="Tags" title="Tags">
            <div className="py-3.5">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs text-subtle">Right-click a tag in the sidebar for more options.</p>
                <Button size="sm" onClick={() => newTag()}>
                  New tag
                </Button>
              </div>
              {tags.length === 0 && <p className="text-xs text-subtle">No tags yet.</p>}
              {tags.map((t) => (
                <TagRow key={t.id} id={t.id} name={t.name} color={t.color} count={t.count} />
              ))}
            </div>
          </Card>

          <BackupCard />

          <Card id="Storage" title="Storage">
            <Row label="Database location" hint={<span className="select-text break-all font-mono">{info?.dbPath}</span>}>
              <span />
            </Row>
            <Row label="Indexed library">
              <span className="text-xs text-muted">
                {stats ? `${plural(stats.documents, 'document')} · ${plural(stats.folders, 'folder')}` : '…'}
              </span>
            </Row>
            <Row label="Extracted text" hint={stats && stats.failed > 0 ? `${stats.failed} document(s) could not be indexed` : undefined}>
              <span className="text-xs text-muted">{stats ? `${(stats.textBytes / 1_000_000).toFixed(1)} M characters` : '…'}</span>
            </Row>
            <Row label="Disk usage" hint="Database and thumbnails. Your documents are not copied.">
              <span className="text-xs text-muted">{stats ? `${formatBytes(stats.dbBytes)} + ${formatBytes(stats.thumbBytes)} thumbnails` : '…'}</span>
            </Row>
            <div className="flex flex-wrap gap-2 py-3.5">
              <Button size="sm" onClick={() => void refreshAll().then(() => toast.info('Refreshing all folders…'))}>
                <RefreshCw size={13} /> Refresh library
              </Button>
              <Button
                size="sm"
                onClick={() => void api('search:rebuild').then(() => toast.success('Search index rebuilt')).catch((e: Error) => toast.error(e.message))}
              >
                Rebuild search index
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  confirm('Re-index all documents?', 'Shelf will extract text from every document again. This can take a while for large libraries.', 'Re-index', () => api('docs:reindexAll'), 'Re-indexing started')
                }
              >
                Re-index all documents
              </Button>
              <Button size="sm" onClick={() => confirm('Clear recent history?', 'The “Recently Opened” list will be emptied.', 'Clear', () => api('history:clearRecent'), 'Recent history cleared')}>
                Clear recent history
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  confirm('Reset reading progress?', 'Saved reading positions for all documents will be forgotten. Bookmarks are kept.', 'Reset', () => api('progress:clearAll'), 'Reading progress reset')
                }
              >
                Reset reading progress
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
                <RotateCcw size={13} /> Reset settings
              </Button>
            </div>
          </Card>

          <Card id="Shortcuts" title="Keyboard shortcuts">
            <div className="grid grid-cols-2 gap-x-8 py-3">
              {[
                ['Search everything', 'Ctrl F'],
                ['Find in document (reader)', 'Ctrl F'],
                ['Command palette', 'Ctrl K'],
                ['Open documents', 'Ctrl O'],
                ['Add folder', 'Ctrl Shift O'],
                ['Next / previous tab', 'Ctrl Tab'],
                ['Switch to tab 1–9', 'Ctrl 1–9'],
                ['Close tab', 'Ctrl W'],
                ['Reopen closed tab', 'Ctrl Shift T'],
                ['Toggle favorite', 'Ctrl B'],
                ['Bookmark position', 'Ctrl D'],
                ['Zoom in / out', 'Ctrl + / −'],
                ['Reset zoom', 'Ctrl 0'],
                ['Previous / next page (PDF, EPUB)', '← →'],
                ['First / last page (PDF)', 'Home / End'],
                ['Highlight', 'Select text, pick a color'],
                ['Full screen', 'F11'],
                ['Close dialog / exit full screen', 'Esc']
              ].map(([label, keys]) => (
                <div key={label} className="flex items-center justify-between border-b border-line py-2 text-[12.5px] text-muted">
                  {label}
                  <Kbd>{keys}</Kbd>
                </div>
              ))}
            </div>
          </Card>

          <Card id="About" title="About">
            <div className="flex items-start gap-4 py-5">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg">
                <BookMarked size={22} />
              </div>
              <div className="text-[13px] leading-relaxed text-muted">
                <p className="text-[15px] font-semibold text-fg">
                  Shelf <span className="text-xs font-normal text-subtle">version {info?.version}</span>
                </p>
                <p className="mt-1">Drop your documents into Shelf. Find anything. Open everything. Read without distractions.</p>
                <p className="mt-3">
                  <span className="font-medium text-fg">Private by design.</span> Shelf works entirely on this computer: no account, no analytics, no cloud and no
                  network requests. Your files are never moved, renamed, modified or uploaded — Shelf only keeps its own index, thumbnails and
                  reading data in its local database.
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
      if (r) toast.success(`Backup saved: ${plural(r.documents, 'document')}, ${plural(r.highlights, 'highlight')}, ${plural(r.notes, 'note')}`)
    } catch (e) {
      toast.error(`Backup failed: ${errorMessage(e)}`)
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
    <Card id="Backup" title="Backup">
      <Row
        label="Back up your library"
        hint="Saves highlights, notes, tags, collections, bookmarks, reading progress, statistics, settings and themes to one file. Your documents themselves are not included."
      >
        <Button size="sm" variant="primary" disabled={busy !== null} onClick={() => void backup()}>
          <Save size={13} /> {busy === 'backup' ? 'Backing up…' : 'Back up…'}
        </Button>
      </Row>
      <Row
        label="Restore from a backup"
        hint="Replaces the current library with a backup, for example on a new computer. Shelf asks before replacing anything, then restarts."
      >
        <Button size="sm" disabled={busy !== null} onClick={() => void restore()}>
          <ArchiveRestore size={13} /> {busy === 'restore' ? 'Checking backup…' : 'Restore…'}
        </Button>
      </Row>
    </Card>
  )
}

function OcrCard() {
  const lang = useApp((x) => x.settings.ocrLanguage)
  const set = useApp((x) => x.updateSettings)
  const [langs, setLangs] = useState<OcrLanguage[]>([])
  const load = (): void => {
    void api('ocr:languages').then(setLangs).catch(() => undefined)
  }
  useEffect(load, [])
  return (
    <Card id="OCR" title="Text recognition (OCR)">
      <Row
        label="Default language"
        hint="Used when you recognize text in a scanned PDF. OCR only runs when you start it, entirely on this computer."
      >
        <Select
          value={lang}
          onChange={(ocrLanguage) => void set({ ocrLanguage })}
          options={[
            ...langs.map((l) => ({ value: l.code, label: l.name })),
            ...(langs.some((l) => l.code === 'eng') && langs.some((l) => l.code === 'fra') ? [{ value: 'eng+fra', label: 'English + French' }] : [])
          ]}
        />
      </Row>
      <div className="py-3.5">
        <div className="mb-2 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13px] text-fg">Installed languages</p>
            <p className="mt-0.5 text-xs text-subtle">
              Shelf never downloads language data. To add a language, get its <span className="font-mono">.traineddata</span> file (for example from
              the tessdata_best repository) and install it here.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() =>
              void api('ocr:installLanguage')
                .then((l) => {
                  if (l) {
                    toast.success(`Installed OCR language: ${l.name}`)
                    load()
                  }
                })
                .catch((e: Error) => toast.error(e.message))
            }
          >
            Install language file…
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {langs.map((l) => (
            <span key={l.code} className="inline-flex h-6 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs text-muted">
              {l.name}
              <span className="font-mono text-2xs text-subtle">{l.code}</span>
              {l.bundled && <span className="text-2xs text-subtle">· built in</span>}
            </span>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-subtle">
          Arabic is supported: recognized Arabic text is stored in reading order and shown right-to-left in search results. Accuracy depends on
          scan quality; pages are processed one at a time in the background so Shelf stays responsive.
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
            aria-label={`Set color ${c}`}
          />
        ))}
      </div>
      <button
        className="min-w-0 flex-1 truncate text-left text-[13px] text-fg hover:underline"
        onClick={() =>
          useUi.getState().askPrompt({
            title: 'Rename tag',
            initial: name,
            confirmLabel: 'Rename',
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
            title: `Delete tag "${name}"?`,
            message: 'The tag is removed from all documents.',
            confirmLabel: 'Delete',
            danger: true,
            async onConfirm() {
              await api('tags:delete', id)
              await reload()
            }
          })
        }
        aria-label="Delete tag"
      >
        <Trash2 size={14} />
      </Button>
    </div>
  )
}
