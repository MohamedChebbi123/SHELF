import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useAppearance } from '@/stores/appearance'
import { presetFor, resolveTokens } from '@/themes/engine/resolve'
import { parseColor } from '@/themes/engine/contrast'
import { FONT_CHOICES } from '@/themes/presets'
import { Segmented, Switch, Tip } from '@/components/ui/misc'
import type { ThemePreset, TokenSet } from '@/themes/engine/types'
import type { TokenDef, TokenOverrides, TokenValue } from '@shared/appearance'
import { t as tx } from '@shared/i18n'

/** The appearance currently shown (preview or active), reactive. */
export function useCurrentAppearance(): { preset: ThemePreset; tokens: TokenSet; overrides: TokenOverrides } {
  const settings = useApp((s) => s.settings)
  useAppearance((s) => s.state)
  useAppearance((s) => s.preview)
  const ap = useAppearance.getState()
  const preset = presetFor(ap.basePreset(), { theme: settings.theme, accent: settings.accent, systemDark: window.matchMedia('(prefers-color-scheme: dark)').matches })
  const overrides = ap.overrides()
  return { preset, tokens: resolveTokens(preset, overrides), overrides }
}

export function FieldRow({ label, hint, changed, onReset, children }: { label: string; hint?: string; changed?: boolean; onReset?: () => void; children: ReactNode }) {
  return (
    <div data-field={label} className="flex min-h-11 items-center gap-4 border-b border-line py-2 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[13px] text-fg">
          {label}
          {changed && <span className="size-1.5 rounded-full bg-accent" title={tx('Customized')} />}
        </p>
        {hint && <p className="text-2xs text-subtle">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
      <div className="w-7 shrink-0">
        {changed && onReset && (
          <Tip label={tx('Reset to theme default')}>
            <button onClick={onReset} className="flex size-7 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-fg" aria-label={`Reset ${label}`}>
              <RotateCcw size={13} />
            </button>
          </Tip>
        )}
      </div>
    </div>
  )
}

const toHex = (c: string): string => {
  const p = parseColor(c)
  return p ? `#${p.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}` : '#000000'
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <label className="relative size-7 cursor-pointer overflow-hidden rounded-md border border-line-strong" style={{ background: value }} title={tx('Pick a color')}>
        <input type="color" aria-label={label} value={toHex(value)} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <input
        aria-label={`${label} value`}
        defaultValue={value}
        key={value}
        spellCheck={false}
        onBlur={(e) => e.target.value.trim() !== value && onChange(e.target.value.trim())}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className="h-7 w-[150px] rounded-md border border-line bg-surface px-2 font-mono text-[11.5px] text-fg outline-none focus:border-accent/60"
      />
    </div>
  )
}

/** A control for one design token from the registry. */
export function TokenField({ def, tokens, overrides }: { def: TokenDef; tokens: TokenSet; overrides: TokenOverrides }) {
  const set = (v: TokenValue): void => useAppearance.getState().setToken(def.key, v)
  const reset = (): void => useAppearance.getState().resetToken(def.key)
  const value = tokens[def.key]
  const changed = def.key in overrides

  let control: ReactNode
  switch (def.type) {
    case 'color':
      control = <ColorInput label={tx(def.label)} value={String(value)} onChange={set} />
      break
    case 'font': {
      const known = FONT_CHOICES.some((f) => f.value === value)
      control = (
        <select
          aria-label={tx(def.label)}
          value={known ? String(value) : '__theme'}
          onChange={(e) => (e.target.value === '__theme' ? reset() : set(e.target.value))}
          className="h-8 w-[190px] rounded-md border border-line bg-surface px-2 text-[12.5px] text-fg outline-none focus:border-accent/60"
          style={{ fontFamily: String(value) }}
        >
          {!known && <option value="__theme">{tx('Theme default')}</option>}
          {FONT_CHOICES.map((f) => (
            <option key={f.label} value={f.value} style={{ fontFamily: f.value }}>
              {f.label}
            </option>
          ))}
        </select>
      )
      break
    }
    case 'number':
      control = (
        <div className="flex items-center gap-2.5">
          <input
            type="range"
            aria-label={tx(def.label)}
            min={def.min}
            max={def.max}
            step={def.step}
            value={Number(value)}
            onChange={(e) => set(Number(e.target.value))}
            className="w-40 accent-[var(--shelf-accent)]"
          />
          <span className="w-14 text-right text-xs tabular-nums text-muted">
            {Number(value)}
            {def.unit ?? ''}
          </span>
        </div>
      )
      break
    case 'choice':
      control = <Segmented size="sm" value={String(value)} onChange={set} options={def.options} />
      break
    case 'toggle':
      control = <Switch checked={value === true} onCheckedChange={set} />
      break
  }
  return (
    <FieldRow label={tx(def.label)} hint={def.hint ? tx(def.hint) : undefined} changed={changed} onReset={reset}>
      {control}
    </FieldRow>
  )
}

export function Section({ title, description, action, children, className }: { title: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mb-6', className)}>
      <div className="mb-2 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[15px] font-semibold text-fg">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-subtle">{description}</p>}
        </div>
        {action}
      </div>
      <div data-shelf="panel" className="rounded-xl border border-line bg-surface px-4">
        {children}
      </div>
    </section>
  )
}
