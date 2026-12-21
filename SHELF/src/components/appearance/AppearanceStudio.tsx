import { useState, type ReactNode } from 'react'
import { AlertTriangle, BookOpen, Code2, Download, FileUp, Image, LayoutGrid, Layers, Palette, RotateCcw, Sparkles, SwatchBook, Type, UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppearance } from '@/stores/appearance'
import { useUi } from '@/stores/ui'
import { contrastIssues } from '@/themes/engine/contrast'
import { PRESET_BY_ID } from '@/themes/presets'
import { Button } from '@/components/ui/button'
import { BackgroundEditor, ReaderEditor, TokenEditor } from './Editors'
import { CssEditor } from './CssEditor'
import { Gallery } from './Gallery'
import { exportCurrentTheme, importThemeFile, Profiles } from './Profiles'
import { ThemePreview } from './ThemePreview'
import { useCurrentAppearance } from './fields'
import { t as tx } from '@shared/i18n'

type Tab = 'themes' | 'colors' | 'typography' | 'layout' | 'effects' | 'background' | 'reader' | 'css' | 'profiles'

const TABS: Array<{ id: Tab; label: string; icon: ReactNode; group: string }> = [
  { id: 'themes', label: 'Themes', icon: <SwatchBook size={15} />, group: 'Theme' },
  { id: 'colors', label: 'Colors', icon: <Palette size={15} />, group: 'Customize' },
  { id: 'typography', label: 'Typography', icon: <Type size={15} />, group: 'Customize' },
  { id: 'layout', label: 'Layout', icon: <LayoutGrid size={15} />, group: 'Customize' },
  { id: 'effects', label: 'Effects', icon: <Sparkles size={15} />, group: 'Customize' },
  { id: 'background', label: 'Background', icon: <Image size={15} />, group: 'Customize' },
  { id: 'reader', label: 'Reader', icon: <BookOpen size={15} />, group: 'Reading' },
  { id: 'css', label: 'Custom CSS', icon: <Code2 size={15} />, group: 'Advanced' },
  { id: 'profiles', label: 'Profiles', icon: <UserRound size={15} />, group: 'Advanced' }
]

export function AppearanceStudio() {
  const [tab, setTab] = useState<Tab>('themes')
  const state = useAppearance((s) => s.state)
  const preview = useAppearance((s) => s.preview)
  const { preset, tokens, overrides } = useCurrentAppearance()
  const profile = useAppearance.getState().activeProfile()
  const issues = contrastIssues(tokens)
  const customizedCount = Object.keys(overrides).length
  const current = profile ? `${profile.name} (based on ${PRESET_BY_ID[profile.base].name})` : PRESET_BY_ID[state.active.kind === 'preset' ? state.active.id : 'classic'].name
  const withPreview = ['colors', 'typography', 'layout', 'effects', 'background'].includes(tab)

  let group = ''
  return (
    <div className="flex h-full bg-bg">
      <nav className="w-52 shrink-0 border-r border-line px-3 pt-6" aria-label={tx('Appearance Studio sections')}>
        <p className="mb-1 px-2 font-display text-[17px] font-semibold text-fg">{tx('Appearance Studio')}</p>
        <p className="mb-3 px-2 text-2xs text-subtle">{tx('Make Shelf yours.')}</p>
        {TABS.map((t) => {
          const header = t.group !== group ? (group = t.group) : null
          return (
            <div key={t.id}>
              {header && <p className="mb-0.5 mt-3 px-2 text-2xs font-semibold uppercase tracking-wider text-subtle">{tx(header)}</p>}
              <button
                data-tour={`appearance-${t.id}`}
                onClick={() => setTab(t.id)}
                aria-current={tab === t.id}
                className={cn('flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-fg', tab === t.id && 'bg-active text-fg')}
              >
                {t.icon}
                {tx(t.label)}
                {t.id === 'css' && state.customCss.enabled && <span className="ml-auto size-1.5 rounded-full bg-success" title={tx('Enabled')} />}
                {t.id === 'profiles' && state.profiles.length > 0 && <span className="ml-auto text-2xs text-subtle">{state.profiles.length}</span>}
              </button>
            </div>
          )
        })}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1180px] px-8 pb-16">
          <header data-shelf="page-header" className="sticky top-0 z-10 -mx-8 mb-5 flex flex-wrap items-end gap-3 border-b border-line bg-bg-solid/95 px-8 pb-4 backdrop-blur">
            <div className="min-w-[260px] flex-1">
              <h1 data-shelf="page-title" className="font-display font-semibold tracking-tight text-fg">
                {tx(TABS.find((t) => t.id === tab)?.label ?? '')}
              </h1>
              <p className="mt-0.5 truncate text-[12.5px] text-muted">
                {tx('Current:')} <span className="text-fg">{current}</span>
                {customizedCount > 0 && ` · ${tx('{count} customized token(s)', { count: customizedCount })}`}
                {preview && ` · ${tx('previewing {name}', { name: PRESET_BY_ID[preview].name })}`}
              </p>
            </div>
            <Button variant="ghost" size="sm" data-tour="theme-import" onClick={() => void importThemeFile()}>
              <FileUp size={13} /> {tx('Import theme')}
            </Button>
            <Button variant="ghost" size="sm" data-tour="theme-export" onClick={() => void exportCurrentTheme()}>
              <Download size={13} /> {tx('Export theme')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-tour="theme-reset"
              disabled={customizedCount === 0 || Boolean(preview)}
              onClick={() =>
                useUi.getState().askConfirm({
                  title: tx('Reset all customizations?'),
                  message: tx('Every customized token of {name} returns to the theme defaults. Background and custom CSS are kept.', { name: profile ? `“${profile.name}”` : PRESET_BY_ID[preset.id].name }),
                  confirmLabel: tx('Reset theme'),
                  danger: true,
                  onConfirm: () => useAppearance.getState().resetTheme()
                })
              }
            >
              <RotateCcw size={13} /> {tx('Reset theme')}
            </Button>
          </header>

          <div className={cn(withPreview && 'grid items-start gap-6 xl:grid-cols-[1fr_340px]')}>
            <div className="min-w-0">
              {tab === 'themes' && <Gallery />}
              {tab === 'colors' && <TokenEditor category="colors" />}
              {tab === 'typography' && <TokenEditor category="typography" />}
              {tab === 'layout' && <TokenEditor category="layout" />}
              {tab === 'effects' && <TokenEditor category="effects" />}
              {tab === 'background' && <BackgroundEditor />}
              {tab === 'reader' && <ReaderEditor />}
              {tab === 'css' && <CssEditor />}
              {tab === 'profiles' && <Profiles />}
            </div>
            {withPreview && (
              <aside className="sticky top-28 space-y-3">
                <div className="overflow-hidden rounded-xl border border-line shadow-pop">
                  <ThemePreview preset={preset} tokens={tokens} background={state.background} scale={0.447} label={tx('Live preview')} />
                </div>
                <p className="flex items-center gap-1.5 text-2xs text-subtle">
                  <Layers size={12} /> {tx('Live preview — the whole app updates as you change settings.')}
                </p>
                {issues.length > 0 ? (
                  <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs" role="status">
                    <p className="mb-1 flex items-center gap-1.5 font-semibold text-fg">
                      <AlertTriangle size={13} className="text-warning" /> {tx('Readability warnings')}
                    </p>
                    <ul className="space-y-0.5 text-muted">
                      {issues.map((i) => (
                        <li key={i.pair}>
                          {i.pair}: <span className="tabular-nums text-fg">{i.ratio}:1</span> (recommended {i.min}:1)
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-2xs text-success">{tx('All text colors meet recommended contrast.')}</p>
                )}
              </aside>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
