import { create } from 'zustand'
import { api, errorMessage } from '@/lib/api'
import { toast } from './ui'
import { sanitizeOverrides, sanitizeValue } from '@/themes/engine/resolve'
import {
  DEFAULT_APPEARANCE,
  TOKEN_DEFS,
  type AppearanceState,
  type BackgroundSettings,
  type PresetId,
  type ThemePackage,
  type ThemeProfile,
  type TokenCategory,
  type TokenOverrides,
  type TokenValue
} from '@shared/appearance'
import { t as tx } from '@shared/i18n'

interface AppearanceStore {
  loaded: boolean
  safeMode: boolean
  state: AppearanceState
  /** A preset shown temporarily from the gallery (not saved until applied). */
  preview: PresetId | null

  load(): Promise<void>
  /** The preset the current appearance is built on. */
  basePreset(): PresetId
  overrides(): TokenOverrides
  activeProfile(): ThemeProfile | null

  applyPreset(id: PresetId): void
  setPreview(id: PresetId | null): void
  setToken(key: string, value: TokenValue): void
  resetToken(key: string): void
  resetCategory(cat: TokenCategory): void
  resetTheme(): void

  createProfile(name: string, from?: PresetId): ThemeProfile
  activateProfile(id: string): void
  renameProfile(id: string, name: string): void
  deleteProfile(id: string): void
  importPackage(pkg: ThemePackage): ThemeProfile

  setBackground(patch: Partial<BackgroundSettings>): void
  setCustomCss(patch: Partial<AppearanceState['customCss']>): void
  /** Emergency reset: Classic theme, custom CSS disabled. */
  recover(): void
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
const newId = (): string => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

export const useAppearance = create<AppearanceStore>((set, get) => {
  /** Applies a change immediately and persists it shortly after (sliders produce many updates). */
  const commit = (next: AppearanceState): void => {
    set({ state: next })
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      void api('appearance:set', get().state).catch((e) => toast.error(tx('Could not save appearance: {error}', { error: errorMessage(e) })))
    }, 350)
  }

  /** Writes overrides to the active profile, or to the active preset's customization slot. */
  const writeOverrides = (fn: (o: TokenOverrides) => TokenOverrides): void => {
    const s = get().state
    if (s.active.kind === 'profile') {
      const id = s.active.id
      commit({
        ...s,
        profiles: s.profiles.map((p) => (p.id === id ? { ...p, overrides: sanitizeOverrides(fn(p.overrides)), updatedAt: Date.now() } : p))
      })
    } else {
      const id = s.active.id
      commit({ ...s, presetOverrides: { ...s.presetOverrides, [id]: sanitizeOverrides(fn(s.presetOverrides[id] ?? {})) } })
    }
  }

  return {
    loaded: false,
    safeMode: false,
    state: DEFAULT_APPEARANCE,
    preview: null,

    async load() {
      const [state, info] = await Promise.all([api('appearance:get'), api('app:info')])
      // A profile that no longer exists falls back to its preset (or Classic).
      if (state.active.kind === 'profile' && !state.profiles.some((p) => p.id === (state.active as { id: string }).id)) {
        state.active = { kind: 'preset', id: 'classic' }
      }
      set({ state, safeMode: info.safeMode, loaded: true })
    },

    basePreset() {
      const { state, preview } = get()
      if (preview) return preview
      if (state.active.kind === 'profile') return get().activeProfile()?.base ?? 'classic'
      return state.active.id
    },
    overrides() {
      const { state, preview, safeMode } = get()
      if (safeMode) return {}
      if (preview) return state.presetOverrides[preview] ?? {}
      if (state.active.kind === 'profile') return get().activeProfile()?.overrides ?? {}
      return state.presetOverrides[state.active.id] ?? {}
    },
    activeProfile() {
      const s = get().state
      return s.active.kind === 'profile' ? (s.profiles.find((p) => p.id === (s.active as { id: string }).id) ?? null) : null
    },

    applyPreset(id) {
      set({ preview: null })
      commit({ ...get().state, active: { kind: 'preset', id } })
    },
    setPreview: (preview) => set({ preview }),

    setToken(key, value) {
      const def = TOKEN_DEFS.find((d) => d.key === key)
      if (!def) return
      const clean = sanitizeValue(def, value)
      if (clean === undefined) return
      writeOverrides((o) => ({ ...o, [key]: clean }))
    },
    resetToken(key) {
      writeOverrides((o) => {
        const next = { ...o }
        delete next[key]
        return next
      })
    },
    resetCategory(cat) {
      const keys = new Set(TOKEN_DEFS.filter((d) => d.category === cat).map((d) => d.key))
      writeOverrides((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.has(k))))
    },
    resetTheme() {
      writeOverrides(() => ({}))
    },

    createProfile(name, from) {
      const s = get().state
      const base = from ?? get().basePreset()
      const overrides = from ? (s.presetOverrides[from] ?? {}) : get().overrides()
      const profile: ThemeProfile = { id: newId(), name: name.trim().slice(0, 80) || tx('My theme'), base, overrides: { ...overrides }, createdAt: Date.now(), updatedAt: Date.now() }
      if (s.profiles.length >= 50) throw new Error('You can keep up to 50 custom profiles.')
      set({ preview: null })
      commit({ ...s, profiles: [...s.profiles, profile], active: { kind: 'profile', id: profile.id } })
      return profile
    },
    activateProfile(id) {
      set({ preview: null })
      commit({ ...get().state, active: { kind: 'profile', id } })
    },
    renameProfile(id, name) {
      const s = get().state
      commit({ ...s, profiles: s.profiles.map((p) => (p.id === id ? { ...p, name: name.trim().slice(0, 80) || p.name, updatedAt: Date.now() } : p)) })
    },
    deleteProfile(id) {
      const s = get().state
      const p = s.profiles.find((x) => x.id === id)
      const active = s.active.kind === 'profile' && s.active.id === id ? { kind: 'preset' as const, id: p?.base ?? ('classic' as PresetId) } : s.active
      commit({ ...s, profiles: s.profiles.filter((x) => x.id !== id), active })
    },
    importPackage(pkg) {
      const s = get().state
      if (s.profiles.length >= 50) throw new Error('You can keep up to 50 custom profiles.')
      const names = new Set(s.profiles.map((p) => p.name))
      let name = pkg.name
      for (let n = 2; names.has(name); n++) name = `${pkg.name} (${n})`
      const profile: ThemeProfile = { id: newId(), name, base: pkg.base, overrides: sanitizeOverrides(pkg.overrides), createdAt: Date.now(), updatedAt: Date.now() }
      commit({ ...s, profiles: [...s.profiles, profile], active: { kind: 'profile', id: profile.id } })
      return profile
    },

    setBackground(patch) {
      const s = get().state
      commit({ ...s, background: { ...s.background, ...patch } })
    },
    setCustomCss(patch) {
      const s = get().state
      commit({ ...s, customCss: { ...s.customCss, ...patch } })
    },
    recover() {
      const s = get().state
      set({ preview: null })
      commit({ ...s, active: { kind: 'preset', id: 'classic' }, customCss: { ...s.customCss, enabled: false } })
      toast.info(tx('Appearance reset: Classic theme, custom CSS disabled. Your CSS and profiles are kept.'))
    }
  }
})
