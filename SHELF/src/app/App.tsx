import { useEffect } from 'react'
import { FolderInput } from 'lucide-react'
import { useBootstrap } from '@/hooks/useBootstrap'
import { resolveLanguage, setLanguage } from '@shared/i18n'
import { useDropImport } from '@/hooks/useDropImport'
import { useShortcuts } from '@/hooks/useShortcuts'
import { useAppearanceRuntime } from '@/themes/engine/runtime'
import { useAppearance } from '@/stores/appearance'
import { PRESET_BY_ID } from '@/themes/presets'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { inSplit, useTabs } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import { TooltipProvider } from '@/components/ui/misc'
import { Toaster } from '@/components/ui/toaster'
import { Sidebar } from '@/components/sidebar/Sidebar'
import { TopBar } from '@/components/layout/TopBar'
import { LibraryView } from '@/components/library/LibraryView'
import { ReaderHost } from '@/components/reader/ReaderHost'
import { SplitView, TabDropZones } from '@/components/reader/SplitView'
import { SettingsView } from '@/components/settings/SettingsView'
import { HighlightsView } from '@/components/highlights/HighlightsView'
import { StatsView } from '@/components/stats/StatsView'
import { AppearanceStudio } from '@/components/appearance/AppearanceStudio'
import { SearchOverlay } from '@/components/search/SearchOverlay'
import { CommandPalette } from '@/components/search/CommandPalette'
import { Dialogs } from '@/components/dialogs/Dialogs'
import { OcrDialogs } from '@/components/dialogs/OcrDialogs'
import { LibraryTools } from '@/components/dialogs/LibraryTools'
import { ReadAloud } from '@/components/reader/ReadAloud'
import { HelpCenter } from '@/components/help/HelpCenter'
import { t as tx } from '@shared/i18n'

export function App() {
  const bootstrapped = useBootstrap()
  useAppearanceRuntime()
  useShortcuts()
  useDropImport()

  const ready = useApp((s) => s.ready)
  const activeId = useTabs((s) => s.activeId)
  const showSplit = useTabs((s) => inSplit(s.split, s.activeId))
  const view = useTabs((s) => s.view)
  const focus = useUi((s) => s.focusMode)
  // Interface language: set before rendering; changing it remounts the interface so every text is re-translated.
  const language = useApp((s) => resolveLanguage(s.settings.language, navigator.language))
  setLanguage(language)
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  // Reading progress is saved silently; refresh the library whenever it becomes visible again.
  useEffect(() => {
    if (ready && activeId === null && view === 'library') void useLibrary.getState().refresh()
  }, [ready, activeId, view])

  return (
    <TooltipProvider key={language} delayDuration={450} skipDelayDuration={150}>
      <div data-shelf="backdrop" aria-hidden />
      <div className="flex h-full" data-shelf="app">
        {!focus && <Sidebar />}
        <div className="flex min-w-0 flex-1 flex-col">
          {!focus && <TopBar />}
          <main className="relative min-h-0 flex-1">
            {!ready ? null : showSplit ? (
              <SplitView />
            ) : activeId ? (
              <ReaderHost />
            ) : view === 'settings' ? (
              <SettingsView />
            ) : view === 'highlights' ? (
              <HighlightsView />
            ) : view === 'stats' ? (
              <StatsView />
            ) : view === 'appearance' ? (
              <AppearanceStudio />
            ) : (
              <LibraryView />
            )}
            <TabDropZones />
          </main>
        </div>
      </div>
      <CommandPalette />
      <SearchOverlay />
      <Dialogs />
      <OcrDialogs />
      <LibraryTools />
      <ReadAloud />
      <HelpCenter bootstrapped={bootstrapped} />
      <Toaster />
      <DropOverlay />
      <PreviewBar />
    </TooltipProvider>
  )
}

function DropOverlay() {
  const over = useUi((s) => s.dragOver)
  if (!over) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-bg/70 backdrop-blur-[2px] animate-fade-in">
      <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-accent/70 bg-elevated px-12 py-10 shadow-pop">
        <FolderInput size={30} className="text-accent" />
        <p className="mt-3 text-[15px] font-semibold text-fg">{tx('Drop to add to Shelf')}</p>
        <p className="mt-1 text-[13px] text-muted">{tx('Folders are added to your library · documents open in a new tab')}</p>
      </div>
    </div>
  )
}

/** Shown while a theme is previewed from the gallery. Protected from custom CSS. */
function PreviewBar() {
  const preview = useAppearance((s) => s.preview)
  if (!preview) return null
  const p = PRESET_BY_ID[preview]
  return (
    <div
      data-shelf="recovery"
      role="status"
      className="fixed bottom-5 left-1/2 z-[85] flex -translate-x-1/2 items-center gap-3 rounded-full border border-line-strong bg-elevated py-1.5 pl-4 pr-1.5 text-[13px] text-fg shadow-pop"
    >
      <span>
        {tx('Previewing')} <strong>{p?.name ?? preview}</strong>
      </span>
      <button onClick={() => useAppearance.getState().applyPreset(preview)} className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-fg hover:bg-accent-strong">
        {tx('Apply')}
      </button>
      <button onClick={() => useAppearance.getState().setPreview(null)} className="rounded-full px-3 py-1 text-xs text-muted hover:bg-hover hover:text-fg">
        {tx('Cancel')}
      </button>
    </div>
  )
}
