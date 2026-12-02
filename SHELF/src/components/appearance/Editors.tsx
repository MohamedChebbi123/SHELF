// Token editors (colors, typography, layout, effects), background editor and reader appearance editor.
import { ImagePlus, Trash2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useAppearance } from '@/stores/appearance'
import { toast } from '@/stores/ui'
import { BUILTIN_GRADIENTS } from '@/themes/engine/backgrounds'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/misc'
import { ColorInput, FieldRow, Section, TokenField, useCurrentAppearance } from './fields'
import { TOKEN_DEFS, DEFAULT_BACKGROUND, type TokenCategory } from '@shared/appearance'
import { t as tx } from '@shared/i18n'

const CATEGORY_COPY: Record<TokenCategory, { title: string; description: string }> = {
  colors: { title: 'Colors', description: 'Base colors. Hover, selection and border shades are derived automatically.' },
  typography: { title: 'Typography', description: 'Fonts ship with Windows — nothing is downloaded.' },
  layout: { title: 'Layout', description: 'Density, corners and spacing.' },
  effects: { title: 'Effects', description: 'Depth, glass and decoration. Effects are applied to a few surfaces only, to keep Shelf fast.' }
}

export function TokenEditor({ category }: { category: TokenCategory }) {
  const { tokens, overrides } = useCurrentAppearance()
  const preview = useAppearance((s) => s.preview)
  const sidebarWidth = useApp((s) => s.settings.sidebarWidth)
  const defs = TOKEN_DEFS.filter((d) => d.category === category)
  const changed = defs.some((d) => d.key in overrides)
  const copy = CATEGORY_COPY[category]
  return (
    <Section
      title={tx(copy.title)}
      description={tx(copy.description)}
      action={
        <Button size="sm" variant="ghost" disabled={!changed || Boolean(preview)} onClick={() => useAppearance.getState().resetCategory(category)}>
          {tx('Reset {category}', { category: tx(copy.title).toLowerCase() })}
        </Button>
      }
    >
      {preview && <p className="border-b border-line py-2.5 text-xs text-warning">{tx('Apply or cancel the theme preview to customize it.')}</p>}
      <fieldset disabled={Boolean(preview)} className="contents">
        {defs.map((d) => (
          <TokenField key={d.key} def={d} tokens={tokens} overrides={overrides} />
        ))}
        {category === 'layout' && (
          <FieldRow label={tx('Sidebar width')} changed={sidebarWidth !== 248} onReset={() => void useApp.getState().updateSettings({ sidebarWidth: 248 })}>
            <input
              type="range"
              aria-label={tx('Sidebar width')}
              min={208}
              max={380}
              step={4}
              value={sidebarWidth}
              onChange={(e) => void useApp.getState().updateSettings({ sidebarWidth: Number(e.target.value) })}
              className="w-40 accent-[var(--shelf-accent)]"
            />
            <span className="w-14 text-right text-xs tabular-nums text-muted">{sidebarWidth}px</span>
          </FieldRow>
        )}
      </fieldset>
    </Section>
  )
}

export function BackgroundEditor() {
  const bg = useAppearance((s) => s.state.background)
  const { tokens } = useCurrentAppearance()
  const set = useAppearance((s) => s.setBackground)
  const pick = async (): Promise<void> => {
    try {
      const image = await api('appearance:pickBackground')
      if (!image) return
      // Photos are busy: start with a tint strong enough to keep text readable (adjustable below).
      set({ kind: 'image', image, overlay: Math.max(bg.overlay, 0.55) })
      // A background is only visible through translucent panels.
      if (Number(tokens.surfaceOpacity) > 0.85) {
        useAppearance.getState().setToken('surfaceOpacity', 0.8)
        toast.info(tx('Panels were made slightly translucent so the background shows through. Adjust “Panel opacity” below.'))
      }
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  return (
    <Section
      title={tx('Background')}
      description={tx('Local images only — Shelf copies the file into its own folder and never loads backgrounds from the internet.')}
      action={
        <Button size="sm" variant="ghost" onClick={() => set(DEFAULT_BACKGROUND)}>
          {tx('Reset background')}
        </Button>
      }
    >
      <FieldRow label={tx('Source')}>
        <Segmented
          size="sm"
          value={bg.kind}
          onChange={(kind) => set({ kind })}
          options={[
            { value: 'theme', label: tx('Theme art') },
            { value: 'solid', label: tx('Solid') },
            { value: 'gradient', label: tx('Gradient') },
            { value: 'image', label: tx('Image') }
          ]}
        />
      </FieldRow>
      {bg.kind === 'solid' && (
        <FieldRow label={tx('Color')}>
          <ColorInput label={tx('Background color')} value={bg.color} onChange={(color) => set({ color })} />
        </FieldRow>
      )}
      {bg.kind === 'gradient' && (
        <div className="grid grid-cols-4 gap-2 border-b border-line py-3">
          {BUILTIN_GRADIENTS.map((g) => (
            <button
              key={g.key}
              onClick={() => set({ gradient: g.key })}
              className={cn('h-14 rounded-lg border text-left text-2xs font-medium text-white', bg.gradient === g.key ? 'border-accent ring-2 ring-accent/50' : 'border-line')}
              style={{ background: g.css }}
            >
              <span className="m-1.5 inline-block rounded bg-black/40 px-1.5 py-0.5">{tx(g.label)}</span>
            </button>
          ))}
        </div>
      )}
      {bg.kind === 'image' && (
        <FieldRow label={tx('Image')} hint={bg.image ? tx('Stored in Shelf’s data folder.') : tx('PNG, JPEG or WebP, up to 12 MB.')}>
          {bg.image && <img src={`shelf://bg/${bg.image}`} alt="" className="h-10 w-16 rounded border border-line object-cover" />}
          <Button size="sm" onClick={() => void pick()}>
            <ImagePlus size={13} /> {bg.image ? tx('Change…') : tx('Choose image…')}
          </Button>
          {bg.image && (
            <Button size="icon-sm" variant="ghost" aria-label={tx('Remove image')} onClick={() => set({ image: null, kind: 'theme' })}>
              <Trash2 size={13} />
            </Button>
          )}
        </FieldRow>
      )}
      {bg.kind === 'image' && (
        <FieldRow label={tx('Fit')}>
          <Segmented
            size="sm"
            value={bg.fit}
            onChange={(fit) => set({ fit })}
            options={[
              { value: 'cover', label: tx('Cover') },
              { value: 'contain', label: tx('Contain') },
              { value: 'center', label: tx('Center') },
              { value: 'tile', label: tx('Tile') }
            ]}
          />
        </FieldRow>
      )}
      {bg.kind !== 'theme' && (
        <>
          <Slider label={tx('Opacity')} value={bg.opacity} min={0} max={1} step={0.05} onChange={(opacity) => set({ opacity })} />
          <Slider label={tx('Overlay')} hint={tx('Tints the background with the theme color for readability.')} value={bg.overlay} min={0} max={0.9} step={0.05} onChange={(overlay) => set({ overlay })} />
          <Slider label={tx('Blur')} value={bg.blur} min={0} max={30} step={1} unit="px" onChange={(blur) => set({ blur })} />
        </>
      )}
      <Slider
        label={tx('Panel opacity')}
        hint={tx('How much of the background shows through the main panels.')}
        value={Number(tokens.surfaceOpacity)}
        min={0.4}
        max={1}
        step={0.02}
        onChange={(v) => useAppearance.getState().setToken('surfaceOpacity', v)}
      />
    </Section>
  )
}

function Slider({ label, hint, value, min, max, step, unit, onChange }: { label: string; hint?: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <FieldRow label={label} hint={hint}>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-40 accent-[var(--shelf-accent)]" />
      <span className="w-14 text-right text-xs tabular-nums text-muted">
        {Math.round(value * 100) / 100}
        {unit ?? ''}
      </span>
    </FieldRow>
  )
}

const READER_SAMPLE: Record<string, { bg: string; fg: string }> = {
  light: { bg: '#fbfaf6', fg: '#26241f' },
  sepia: { bg: '#f3ead8', fg: '#4a3a28' },
  dark: { bg: '#18181b', fg: '#dedee3' }
}

export function ReaderEditor() {
  const s = useApp((x) => x.settings)
  const set = useApp((x) => x.updateSettings)
  const sample = s.readerTheme === 'follow' ? { bg: 'var(--shelf-reader-bg)', fg: 'var(--shelf-reader-fg)' } : READER_SAMPLE[s.readerTheme]
  const font = { theme: 'var(--shelf-font-reading)', book: 'var(--shelf-font-reading)', sans: 'var(--shelf-font-interface)', serif: 'var(--shelf-font-serif)', mono: 'var(--shelf-font-mono)' }[s.readerFont]
  return (
    <>
      <Section title={tx('Documents and books')} description={tx('Independent of the application theme. Applies to EPUB, Word, Markdown and text documents.')}>
        <FieldRow label={tx('Reading theme')}>
          <Segmented
            size="sm"
            value={s.readerTheme}
            onChange={(readerTheme) => void set({ readerTheme })}
            options={[
              { value: 'follow', label: tx('Follow app') },
              { value: 'light', label: tx('Light') },
              { value: 'sepia', label: tx('Sepia') },
              { value: 'dark', label: tx('Dark') }
            ]}
          />
        </FieldRow>
        <FieldRow label={tx('Font family')} hint={tx('“Book” keeps an EPUB’s own fonts.')}>
          <select
            aria-label={tx('Reader font')}
            value={s.readerFont}
            onChange={(e) => void set({ readerFont: e.target.value as typeof s.readerFont })}
            className="h-8 rounded-md border border-line bg-surface px-2 text-[12.5px] text-fg outline-none"
          >
            <option value="theme">{tx('Theme reading font')}</option>
            <option value="book">{tx('Book / document default')}</option>
            <option value="sans">{tx('Sans-serif')}</option>
            <option value="serif">{tx('Serif')}</option>
            <option value="mono">{tx('Monospace')}</option>
          </select>
        </FieldRow>
        <Slider label={tx('Font size')} value={s.readerFontSize} min={12} max={26} step={1} unit="px" onChange={(readerFontSize) => void set({ readerFontSize })} />
        <Slider label={tx('Line height')} value={s.readerLineHeight} min={1.2} max={2.2} step={0.05} onChange={(readerLineHeight) => void set({ readerLineHeight })} />
        <Slider label={tx('Reading width')} value={s.readerWidth} min={480} max={1200} step={20} unit="px" onChange={(readerWidth) => void set({ readerWidth })} />
        <Slider label={tx('Paragraph spacing')} value={s.readerParagraphSpacing} min={0} max={2.5} step={0.1} unit="em" onChange={(readerParagraphSpacing) => void set({ readerParagraphSpacing })} />
        <FieldRow label={tx('Text alignment')}>
          <Segmented
            size="sm"
            value={s.readerAlign}
            onChange={(readerAlign) => void set({ readerAlign })}
            options={[
              { value: 'left', label: tx('Left') },
              { value: 'justify', label: tx('Justified') }
            ]}
          />
        </FieldRow>
        <div className="border-b border-line py-3">
          <div
            className="rounded-lg border border-line px-6 py-4"
            style={{ background: sample.bg, color: sample.fg, fontFamily: font, fontSize: s.readerFontSize, lineHeight: s.readerLineHeight, textAlign: s.readerAlign }}
          >
            <p style={{ marginBottom: `${s.readerParagraphSpacing}em` }}>
              {tx('Database normalization reduces redundancy and improves integrity. Each normal form removes a specific kind of dependency.')}
            </p>
            <p>{tx('Les étudiants révisent la théorie des probabilités avant l’examen.')}</p>
          </div>
        </div>
      </Section>
      <Section title={tx('PDF')} description={tx('The page itself is never covered by translucent app surfaces.')}>
        <FieldRow label={tx('Page tone')} hint={tx('Warm softens white pages; Dark inverts them for night reading.')}>
          <Segmented
            size="sm"
            value={s.pdfPageTone}
            onChange={(pdfPageTone) => void set({ pdfPageTone })}
            options={[
              { value: 'original', label: tx('Original') },
              { value: 'warm', label: tx('Warm') },
              { value: 'dark', label: tx('Dark') }
            ]}
          />
        </FieldRow>
        <FieldRow label={tx('Canvas around pages')}>
          <Segmented
            size="sm"
            value={s.pdfCanvas}
            onChange={(pdfCanvas) => void set({ pdfCanvas })}
            options={[
              { value: 'theme', label: tx('Theme') },
              { value: 'light', label: tx('Light') },
              { value: 'gray', label: tx('Gray') },
              { value: 'dark', label: tx('Dark') }
            ]}
          />
        </FieldRow>
        <FieldRow label={tx('Default zoom')}>
          <Segmented
            size="sm"
            value={s.readerZoom}
            onChange={(readerZoom) => void set({ readerZoom })}
            options={[
              { value: 'fit-width', label: tx('Fit width') },
              { value: 'fit-page', label: tx('Fit page') },
              { value: 'actual', label: tx('Actual size') }
            ]}
          />
        </FieldRow>
        <FieldRow label={tx('Default reading mode')}>
          <Segmented
            size="sm"
            value={s.pdfMode}
            onChange={(pdfMode) => void set({ pdfMode })}
            options={[
              { value: 'continuous', label: tx('Continuous') },
              { value: 'single', label: tx('Single page') }
            ]}
          />
        </FieldRow>
      </Section>
    </>
  )
}
