import { create } from 'zustand'
import { api, errorMessage } from '@/lib/api'
import { toast } from './ui'
import {
  DEFAULT_SETTINGS,
  type AppInfo,
  type Collection,
  type FolderRecord,
  type ScanProgress,
  type Settings,
  type Tag
} from '@shared/types'
import { t as tx } from '@shared/i18n'

interface AppState {
  ready: boolean
  info: AppInfo | null
  settings: Settings
  folders: FolderRecord[]
  tags: Tag[]
  collections: Collection[]
  scan: ScanProgress
  fullscreen: boolean

  init(): Promise<void>
  updateSettings(patch: Partial<Settings>): Promise<void>
  loadFolders(): Promise<void>
  loadTags(): Promise<void>
  loadCollections(): Promise<void>
  setScan(p: ScanProgress): void
  setFullscreen(v: boolean): void
}

const idleScan: ScanProgress = {
  phase: 'idle',
  currentFolder: null,
  currentFile: null,
  operation: '',
  discovered: 0,
  processed: 0,
  skipped: 0,
  failed: 0,
  indexTotal: 0,
  indexDone: 0
}

let settingsUpdate = 0

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  info: null,
  settings: DEFAULT_SETTINGS,
  folders: [],
  tags: [],
  collections: [],
  scan: idleScan,
  fullscreen: false,

  async init() {
    const [settings, info, folders, tags, collections, scan] = await Promise.all([
      api('settings:get'),
      api('app:info'),
      api('folders:list'),
      api('tags:list'),
      api('collections:list'),
      api('scan:status')
    ])
    set({ settings, info, folders, tags, collections, scan, ready: true })
  },

  async updateSettings(patch) {
    const revision = ++settingsUpdate
    const prev = get().settings
    set({ settings: { ...prev, ...patch } })
    try {
      const saved = await api('settings:set', patch)
      if (settingsUpdate === revision) set({ settings: saved })
    } catch (e) {
      if (settingsUpdate === revision) {
        const saved = await api('settings:get').catch(() => prev)
        if (settingsUpdate === revision) set({ settings: saved })
      }
      toast.error(tx('Could not save settings: {error}', { error: errorMessage(e) }))
    }
  },

  async loadFolders() {
    set({ folders: await api('folders:list') })
  },
  async loadTags() {
    set({ tags: await api('tags:list') })
  },
  async loadCollections() {
    set({ collections: await api('collections:list') })
  },
  setScan: (scan) => set({ scan }),
  setFullscreen: (fullscreen) => set({ fullscreen })
}))
