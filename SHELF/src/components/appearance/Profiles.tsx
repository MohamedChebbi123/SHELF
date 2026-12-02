import { useState } from 'react'
import { Copy, Download, FileUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { timeAgo } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useAppearance } from '@/stores/appearance'
import { toast, useUi } from '@/stores/ui'
import { presetFor, resolveTokens } from '@/themes/engine/resolve'
import { exportPackage, parsePackage } from '@/themes/engine/theme-package'
import { PRESETS, PRESET_BY_ID } from '@/themes/presets'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/misc'
import { ThemePreview } from './ThemePreview'
import type { PresetId } from '@shared/appearance'
import { t as tx } from '@shared/i18n'

export async function importThemeFile(): Promise<void> {
  try {
    const text = await api('appearance:importFile', 'theme')
    if (text === null) return
    const res = parsePackage(text)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    const p = useAppearance.getState().importPackage(res.pkg)
    toast.success(res.dropped ? tx('Imported “{name}” ({count} unknown or unsafe values ignored).', { name: p.name, count: res.dropped }) : tx('Imported “{name}”.', { name: p.name }))
  } catch (e) {
    toast.error(errorMessage(e))
  }
}

export async function exportCurrentTheme(): Promise<void> {
  const ap = useAppearance.getState()
  const profile = ap.activeProfile()
  const base = ap.basePreset()
  const name = profile?.name ?? `My ${PRESET_BY_ID[base].name}`
  try {
    const ok = await api('appearance:exportFile', 'theme', `${name.replace(/[^\w\- ]+/g, '').trim() || 'theme'}.shelftheme.json`, exportPackage({ name, base, overrides: ap.overrides() }))
    if (ok) toast.success(tx('Theme exported.'))
  } catch (e) {
    toast.error(errorMessage(e))
  }
}

const askName = (title: string, initial: string, run: (name: string) => void): void =>
  useUi.getState().askPrompt({ title, label: tx('Profile name'), initial, confirmLabel: tx('Save'), onSubmit: (v) => run(v) })

export function Profiles() {
  const state = useAppearance((s) => s.state)
  const settings = useApp((s) => s.settings)
  const [dupFrom, setDupFrom] = useState<PresetId>('frutiger-aero')
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => askName(tx('Save current appearance as a profile'), tx('My theme'), (n) => useAppearance.getState().createProfile(n))}>
          <Plus size={14} /> {tx('Save current as profile')}
        </Button>
        <div className="flex items-center gap-1.5">
          <select
            aria-label={tx('Built-in theme to duplicate')}
            value={dupFrom}
            onChange={(e) => setDupFrom(e.target.value as PresetId)}
            className="h-8 rounded-md border border-line bg-surface px-2 text-[13px] text-fg outline-none"
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Button onClick={() => askName(tx('Duplicate built-in theme'), tx('My {name}', { name: PRESET_BY_ID[dupFrom].name }), (n) => useAppearance.getState().createProfile(n, dupFrom))}>
            <Copy size={14} /> {tx('Duplicate')}
          </Button>
        </div>
        <Button variant="ghost" onClick={() => void importThemeFile()}>
          <FileUp size={14} /> {tx('Import theme…')}
        </Button>
      </div>
      {state.profiles.length === 0 ? (
        <div className="h-64 rounded-xl border border-dashed border-line">
          <EmptyState icon={<Copy />} title={tx('No custom profiles yet')}>
            {tx('Save your current look, or duplicate a built-in theme to start a profile you can tweak, rename and share as a file.')}
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-2.5">
          {state.profiles.map((p) => {
            const preset = presetFor(p.base, { theme: settings.theme, accent: settings.accent, systemDark })
            const active = state.active.kind === 'profile' && state.active.id === p.id
            return (
              <div key={p.id} data-shelf="panel" className={`flex items-center gap-4 rounded-xl border bg-surface p-3 ${active ? 'border-accent' : 'border-line'}`}>
                <div className="overflow-hidden rounded-md border border-line">
                  <ThemePreview preset={preset} tokens={resolveTokens(preset, p.overrides)} scale={0.2} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-fg">{p.name}</p>
                  <p className="text-xs text-subtle">
                    Based on {PRESET_BY_ID[p.base].name} · {Object.keys(p.overrides).length} customized tokens · edited {timeAgo(p.updatedAt)}
                  </p>
                </div>
                <Button size="sm" variant={active ? 'default' : 'primary'} disabled={active} onClick={() => useAppearance.getState().activateProfile(p.id)}>
                  {active ? tx('Active') : tx('Use')}
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={tx('Rename profile')} onClick={() => askName(tx('Rename profile'), p.name, (n) => useAppearance.getState().renameProfile(p.id, n))}>
                  <Pencil size={13} />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={tx('Export profile')}
                  onClick={() =>
                    void api('appearance:exportFile', 'theme', `${p.name.replace(/[^\w\- ]+/g, '').trim() || 'theme'}.shelftheme.json`, exportPackage(p))
                      .then((ok) => ok && toast.success(tx('Profile exported.')))
                      .catch((e) => toast.error(errorMessage(e)))
                  }
                >
                  <Download size={13} />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="hover:text-danger"
                  aria-label={tx('Delete profile')}
                  onClick={() =>
                    useUi.getState().askConfirm({
                      title: tx('Delete “{name}”?', { name: p.name }),
                      message: tx('The profile is removed. Built-in themes are not affected.'),
                      confirmLabel: tx('Delete'),
                      danger: true,
                      onConfirm: () => useAppearance.getState().deleteProfile(p.id)
                    })
                  }
                >
                  <Trash2 size={13} />
                </Button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
