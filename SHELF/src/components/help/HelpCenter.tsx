import { useEffect, useState } from 'react'
import { CircleHelp, FolderPlus, Search } from 'lucide-react'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useTabs } from '@/stores/tabs'
import { useUi, type HelpPage } from '@/stores/ui'
import { addFolder } from '@/lib/actions'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Tip } from '@/components/ui/misc'
import { PageTour } from './PageTour'
import { pageTours } from './pageTours'
import { t as tx } from '@shared/i18n'

const ONBOARDING_KEY = 'shelf.onboarding.seen'

const lessons = {
  library: {
    title: 'Library tips',
    steps: [
      'Add a folder to index its supported documents, or open individual files from your computer.',
      'Filter or sort the library, then save the view to reuse those settings from the sidebar.',
      'Select several documents to tag them or edit their metadata together.'
    ]
  },
  reader: {
    title: 'Reader tips',
    steps: [
      'Use Find in document to search the open file. Use Search documents to search the whole library.',
      'Select text in a PDF, EPUB, Word document, or Markdown file, then choose a highlight color. Open the highlights panel to add a note.',
      'If a scanned PDF or image has no searchable text, use the OCR banner to choose a language and start recognition.'
    ]
  },
  split: {
    title: 'Split view tips',
    steps: [
      'Drag a document tab onto a reading pane or choose a document in the pane picker.',
      'Drag the divider to resize panes. Click a pane before using reading shortcuts.',
      'Close a pane to return to fewer documents. Its document stays open in a tab.'
    ]
  },
  highlights: {
    title: 'Highlights tips',
    steps: [
      'Search or filter your saved highlights to find a passage or note.',
      'Open a highlight to return to the passage in its document.',
      'Export your highlights and notes as Markdown to use them outside Shelf.'
    ]
  },
  stats: {
    title: 'Statistics tips',
    steps: [
      'Use the reading activity chart to see how your reading changes over time.',
      'Shelf counts active reading time. Time spent away from the reader is excluded.'
    ]
  },
  appearance: {
    title: 'Appearance Studio tips',
    steps: [
      'Preview a theme before applying it. Cancel the preview to return to your current theme.',
      'Use the Reader section to adjust the reading theme and typography independently from the app.'
    ]
  },
  settings: {
    title: 'Settings tips',
    steps: [
      'Use Library settings to manage watched folders and choose optional file types to index.',
      'Use Keyboard shortcuts to change bindings or restore their defaults.',
      'Use Backup and restore to save your library data and settings. Keep a separate copy of the original documents.'
    ]
  },
  annotate: {
    title: 'Highlight and annotate',
    steps: [
      'Open a PDF, EPUB, Word document, or Markdown file and select a passage.',
      'Choose a highlight color from the selection toolbar, then open the highlights panel to add a note.',
      'Open Highlights from the sidebar and select your saved passage to return to it.'
    ]
  },
  ocr: {
    title: 'Make a scan searchable',
    steps: [
      'Open a scanned PDF or image with no selectable text.',
      'In the OCR banner, choose the language of the text and start recognition. Shelf processes the document on your computer.',
      'When recognition finishes, search the library for a word you can see on the scanned page and open the result.'
    ]
  }
} as const

type Lesson = keyof typeof lessons
const tutorials: Lesson[] = ['annotate', 'ocr', 'split', 'library']
const helpLabel = 'Page tips'
const tutorialsLabel = 'Getting started'

export function PageHelpButton({ page, className }: { page: HelpPage; className?: string }) {
  return (
    <Tip label={tx(helpLabel)}>
      <Button variant="ghost" size="icon-sm" className={className} aria-label={tx(helpLabel)} aria-haspopup="dialog"
        onClick={() => useUi.getState().showHelp(page)}>
        <CircleHelp size={16} />
      </Button>
    </Tip>
  )
}

export function HelpCenter({ bootstrapped }: { bootstrapped: boolean }) {
  const page = useUi((s) => s.help)
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [stage, setStage] = useState<'welcome' | 'search' | null>(null)
  const [picking, setPicking] = useState(false)
  const ready = useLibrary((s) => s.loaded)
  const documents = useLibrary((s) => s.docs.length)
  const tabs = useTabs((s) => s.tabs.length)
  const folders = useApp((s) => s.folders.length)
  const firstRun = useApp((s) => s.ready) && bootstrapped && ready && documents === 0 && tabs === 0 && folders === 0
  const searchOpen = useUi((s) => s.search.open)
  const paletteOpen = useUi((s) => s.palette)

  useEffect(() => {
    if (firstRun && !page && !searchOpen && !paletteOpen && !localStorage.getItem(ONBOARDING_KEY)) setStage('welcome')
  }, [firstRun, page, searchOpen, paletteOpen])

  const finish = () => {
    localStorage.setItem(ONBOARDING_KEY, '1')
    setStage(null)
  }

  const chooseFolder = async () => {
    setPicking(true)
    try {
      if (await addFolder()) setStage('search')
    } finally {
      setPicking(false)
    }
  }

  const closeHelp = () => {
    setLesson(null)
    useUi.getState().showHelp(null)
  }

  if (stage) {
    return (
      <Dialog
        open
        onOpenChange={(open) => { if (!open && !picking) finish() }}
        title={tx(stage === 'welcome' ? 'Welcome to Shelf' : 'Search your library')}
        description={tx(stage === 'welcome'
          ? 'Start with the folder where you keep your books, documents, or scans.'
          : 'Shelf indexes the folder in the background. Once a document is indexed, search for a word or phrase inside it, then open a match to jump to that passage.')}
        footer={
          <>
            <Button variant="ghost" disabled={picking} onClick={finish}>{tx('Skip')}</Button>
            {stage === 'welcome' && folders === 0 ? (
              <Button variant="primary" disabled={picking} onClick={() => void chooseFolder()}>
                <FolderPlus size={15} />{tx('Add folder')}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => {
                if (stage === 'welcome') {
                  setStage('search')
                } else {
                  finish()
                  useUi.getState().openSearch('')
                }
              }}>
                <Search size={15} />{tx('Search documents')}
              </Button>
            )}
          </>
        }
      >
        <p className="text-[13px] text-muted">{tx('You can replay this walkthrough from the question-mark button.')}</p>
      </Dialog>
    )
  }

  if (!page) return null
  if (page !== 'tutorials') {
    return <PageTour key={page} steps={pageTours[page]} onClose={closeHelp} onTutorials={() => useUi.getState().showHelp('tutorials')} />
  }

  const current = lesson
  return (
    <Dialog
      open
      onOpenChange={(open) => { if (!open) closeHelp() }}
      title={tx(current ? lessons[current].title : tutorialsLabel)}
      footer={current ? (
        <Button variant="ghost" onClick={() => {
          setLesson(null)
        }}>{tx(tutorialsLabel)}</Button>
      ) : undefined}
    >
      {current ? (
        <ol className="list-decimal space-y-3 pl-5 text-[13px] text-fg">
          {lessons[current].steps.map((step) => <li key={step} className="pl-1">{tx(step)}</li>)}
        </ol>
      ) : (
        <div className="grid gap-2">
          <Button variant="primary" className="justify-start" onClick={() => {
            closeHelp()
            setStage('welcome')
          }}>{tx('Replay first-run walkthrough')}</Button>
          {tutorials.map((id) => (
            <Button key={id} variant="outline" className="justify-start" onClick={() => setLesson(id)}>
              {tx(lessons[id].title)}
            </Button>
          ))}
        </div>
      )}
    </Dialog>
  )
}
