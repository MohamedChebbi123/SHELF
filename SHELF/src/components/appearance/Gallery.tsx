import { Check, Eye } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useAppearance } from '@/stores/appearance'
import { presetFor, resolveTokens } from '@/themes/engine/resolve'
import { PRESETS } from '@/themes/presets'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/misc'
import { ThemePreview } from './ThemePreview'
import type { AccentColor } from '@shared/types'
import { t as tx } from '@shared/i18n'

const ACCENTS: Array<{ value: AccentColor; color: string }> = [
  { value: 'amber', color: '#c8913f' },
  { value: 'blue', color: '#4f8fe6' },
  { value: 'green', color: '#4fa874' },
  { value: 'rose', color: '#d9677a' },
  { value: 'violet', color: '#8f7ae6' },
  { value: 'slate', color: '#8b95a7' }
]

export function Gallery() {
  const settings = useApp((s) => s.settings)
  const state = useAppearance((s) => s.state)
  const preview = useAppearance((s) => s.preview)
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const activeId = state.active.kind === 'preset' ? state.active.id : null

  return (
    <div>
      <p className="mb-4 max-w-2xl text-[13px] text-muted">
        {tx(
          'Ten art-directed themes plus Classic. “Preview” tries a theme across the whole app without saving; “Apply” makes it yours. Customizations you make to a built-in theme are remembered per theme.'
        )}
      </p>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        {PRESETS.map((p) => {
          const concrete = presetFor(p.id, { theme: settings.theme, accent: settings.accent, systemDark })
          const tokens = resolveTokens(concrete, state.presetOverrides[p.id])
          const active = activeId === p.id && !preview
          const previewing = preview === p.id
          const customized = Object.keys(state.presetOverrides[p.id] ?? {}).length > 0
          return (
            <article
              key={p.id}
data-shelf="panel" data-tour="theme-card"
              data-testid={`theme-${p.id}`}
              className={cn(
                'overflow-hidden rounded-xl border bg-surface transition-shadow',
                active ? 'border-accent shadow-[0_0_0_1px_var(--shelf-accent)]' : previewing ? 'border-accent/60' : 'border-line hover:border-line-strong'
              )}
            >
              <button
                className="block w-full overflow-hidden border-b border-line"
                onClick={() => useAppearance.getState().setPreview(previewing ? null : p.id)}
                aria-label={tx('Preview {name}', { name: p.name })}
              >
                <ThemePreview preset={concrete} tokens={tokens} scale={0.4} />
              </button>
              <div className="p-3.5">
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-[14px] font-semibold text-fg">{p.name}</h3>
                  {active && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-2xs font-semibold text-accent-fg">
                      <Check size={11} strokeWidth={3} /> {tx('Active')}
                    </span>
                  )}
                  {customized && <span className="rounded-full border border-line px-1.5 text-2xs text-subtle">{tx('customized')}</span>}
                </div>
                <p className="mt-1 min-h-[34px] text-xs leading-relaxed text-muted">{tx(p.description)}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {p.identity.map((t) => (
                    <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5 text-2xs text-muted">
                      {t}
                    </span>
                  ))}
                </div>
                {p.id === 'classic' && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Segmented
                      size="sm"
                      value={settings.theme}
                      onChange={(theme) => void useApp.getState().updateSettings({ theme })}
                      options={[
                        { value: 'dark', label: tx('Dark') },
                        { value: 'light', label: tx('Light') },
                        { value: 'system', label: tx('System') }
                      ]}
                    />
                    <div className="flex gap-1.5">
                      {ACCENTS.map((a) => (
                        <button
                          key={a.value}
                          aria-label={tx('Accent {name}', { name: a.value })}
                          onClick={() => void useApp.getState().updateSettings({ accent: a.value })}
                          className={cn('size-5 rounded-full', settings.accent === a.value && 'ring-2 ring-fg/60 ring-offset-2 ring-offset-[var(--shelf-surface)]')}
                          style={{ background: a.color }}
                        />
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant={active ? 'default' : 'primary'} disabled={active} onClick={() => useAppearance.getState().applyPreset(p.id)}>
                    {active ? tx('Applied') : tx('Apply')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => useAppearance.getState().setPreview(previewing ? null : p.id)}>
                    <Eye size={13} /> {previewing ? tx('Stop preview') : tx('Preview')}
                  </Button>
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
