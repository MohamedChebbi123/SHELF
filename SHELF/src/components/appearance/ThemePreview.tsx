import { memo, type CSSProperties } from 'react'
import { BookMarked, Clock, FolderPlus, Library, Search, Star } from 'lucide-react'
import { cssVarsFor, rootAttributes } from '@/themes/engine/resolve'
import { backdropVars } from '@/themes/engine/backgrounds'
import type { ThemePreset, TokenSet } from '@/themes/engine/types'
import { DEFAULT_BACKGROUND, type BackgroundSettings } from '@shared/appearance'
import { t as tx } from '@shared/i18n'

const COVERS = [
  ['#ffffff', '#d9e3f0', 'Probabilités'],
  ['#fdf6e9', '#e7d3b0', 'Databases'],
  ['#ffffff', '#c9e6d6', 'Networking'],
  ['#f5f1ff', '#d6cdf5', 'Compilers']
]

/**
 * A miniature, non-interactive Shelf window rendered with a theme's own tokens and skin
 * (the same data-shelf hooks as the real interface), scaled to fit its container.
 */
export const ThemePreview = memo(function ThemePreview({
  preset,
  tokens,
  background = DEFAULT_BACKGROUND,
  scale = 0.42,
  label
}: {
  preset: ThemePreset
  tokens: TokenSet
  background?: BackgroundSettings
  scale?: number
  label?: string
}) {
  const W = 760
  const H = 470
  const vars = { ...cssVarsFor(preset, tokens), ...backdropVars(background) } as unknown as CSSProperties
  const attrs = rootAttributes(preset, tokens)
  return (
    <div style={{ width: W * scale, height: H * scale }} className="relative overflow-hidden" aria-label={label ?? `${preset.name} preview`} role="img">
      <div
        data-preview
        {...attrs}
        className={preset.mode === 'dark' ? 'dark' : undefined}
        style={{
          ...vars,
          width: W,
          height: H,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
          position: 'absolute',
          inset: 0,
          fontFamily: 'var(--shelf-font-interface)',
          fontWeight: 'var(--shelf-weight)' as unknown as number,
          fontSize: 13,
          color: 'var(--shelf-text)',
          background: 'var(--shelf-background)',
          pointerEvents: 'none',
          isolation: 'isolate',
          overflow: 'hidden'
        }}
      >
        <div data-shelf="backdrop" style={{ position: 'absolute', zIndex: 0 }} />
        <div data-shelf="app" className="relative z-[1] flex h-full">
          <aside data-shelf="sidebar" className="flex w-[180px] shrink-0 flex-col bg-sidebar px-2">
            <div className="flex h-9 items-center gap-2 px-1">
              <span className="flex size-[20px] items-center justify-center rounded-md bg-accent text-accent-fg">
                <BookMarked size={12} />
              </span>
              <span data-shelf="brand" className="font-display text-[13px] font-semibold">
                {tx('Shelf')}
              </span>
            </div>
            <div className="mb-2 flex h-7 items-center gap-2 rounded-md border border-line bg-surface/60 px-2 text-[11px] text-subtle">
              <Search size={12} /> {tx('Search everything')}
            </div>
            {[
              [<Library key="a" size={15} />, tx('All Documents'), true],
              [<Clock key="b" size={15} />, tx('Recently Opened'), false],
              [<Star key="c" size={15} />, tx('Favorites'), false]
            ].map(([icon, text, active], i) => (
              <div key={i} data-shelf="nav-item" data-active={active} className="flex items-center gap-2.5 rounded-md px-2 text-[12.5px] [&>svg]:shrink-0">
                {icon}
                {text}
              </div>
            ))}
            <div className="mt-3 mb-0.5 px-2">
              <span data-shelf="nav-section" className="text-[10px] font-semibold uppercase tracking-[0.08em]">
                {tx('Collections')}
              </span>
            </div>
            <div data-shelf="nav-item" data-active={false} className="flex items-center gap-2.5 rounded-md px-2 text-[12.5px]">
              <span className="size-2 rounded-full bg-accent" /> {tx('Semester 1')}
            </div>
            <div data-shelf="nav-item" data-active={false} className="flex items-center gap-2.5 rounded-md px-2 text-[12.5px]">
              <span className="size-2 rounded-full" style={{ background: 'var(--shelf-accent-2)' }} /> {tx('Exam notes')}
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header data-shelf="titlebar" className="flex h-9 shrink-0 items-end gap-1 border-b border-line bg-titlebar pl-2">
              <div data-shelf="tab-home" data-active={false} className="mb-1 flex h-[26px] items-center rounded-md px-2">
                <Library size={13} />
              </div>
              <div data-shelf="tab" data-active="true" className="flex h-[28px] w-[150px] items-center rounded-t-lg bg-bg-solid px-3 text-[11.5px] text-fg">
                {tx('Course notes')}
              </div>
              <div data-shelf="tab" data-active="false" className="flex h-[28px] w-[130px] items-center rounded-t-lg px-3 text-[11.5px]">
                {tx('Thesis draft')}
              </div>
            </header>
            <main className="min-h-0 flex-1 bg-bg">
              <div data-shelf="page-header" className="px-6 pb-3 pt-5">
                <div className="flex items-start">
                  <div className="flex-1">
                    <h1 data-shelf="page-title" className="font-display font-semibold tracking-tight text-fg">
                      {tx('Library')}
                    </h1>
                    <p className="text-[11.5px] text-muted">24 documents · 6 folders</p>
                  </div>
                  <button data-shelf="button" data-variant="primary" className="inline-flex h-8 items-center gap-2 rounded-md bg-accent px-3 text-[12px] font-medium text-accent-fg">
                    <FolderPlus size={14} /> {tx('Add Folder')}
                  </button>
                </div>
                <div data-shelf="toolbar" className="mt-3 flex items-center gap-2">
                  <div data-shelf="input" className="flex h-7 w-52 items-center rounded-md border border-line bg-surface px-2.5 text-[11.5px] text-subtle">
                    {tx('Filter by name…')}
                  </div>
                  <button data-shelf="button" data-variant="default" className="inline-flex h-7 items-center rounded-md border border-line bg-surface-2 px-2.5 text-[11.5px] text-fg">
                    {tx('Search contents')}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 px-6" style={{ columnGap: 'var(--shelf-card-gap)' }}>
                {COVERS.map(([paper, ink, title], i) => (
                  <div key={i} data-shelf="document-card" data-selected={false} className={i === 1 ? 'bg-hover p-1.5 -m-1.5' : 'p-1.5 -m-1.5'}>
                    <div data-shelf="cover" className="relative h-[150px] overflow-hidden rounded-md border border-line" style={{ background: paper }}>
                      <div className="mx-3 mt-4 h-[5px] w-3/5 rounded-full" style={{ background: ink }} />
                      {Array.from({ length: 7 }).map((_, k) => (
                        <div key={k} className="mx-3 mt-2 h-[3px] rounded-full bg-black/10" style={{ width: `${70 - ((k * 13) % 35)}%` }} />
                      ))}
                    </div>
                    <p className="mt-2 truncate text-[11.5px] font-medium text-fg">{title}</p>
                    <p className="text-[10px] text-subtle">{tx('PDF · 2.1 MB')}</p>
                  </div>
                ))}
              </div>
            </main>
          </div>
        </div>
      </div>
    </div>
  )
})
