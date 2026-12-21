import { Link2, Trash2, TriangleAlert } from 'lucide-react'
import { relink, removeDocs } from '@/lib/actions'
import { useLibrary } from '@/stores/library'
import { useTabs } from '@/stores/tabs'
import { Button } from '@/components/ui/button'
import { EmptyState, Spinner } from '@/components/ui/misc'
import { EpubReader } from './EpubReader'
import { FlowReader } from './FlowReader'
import { ImageReader } from './ImageReader'
import { PdfReader } from './PdfReader'
import { VideoReader } from './VideoReader'
import { IMAGE_TYPES } from '@shared/types'
import { t as tx } from '@shared/i18n'

/** Renders the reader for a tab (the active one by default; split view passes each pane's tab). */
export function ReaderHost({ tabId }: { tabId?: string }) {
  const tab = useTabs((s) => s.tabs.find((t) => t.id === (tabId ?? s.activeId)))
  const doc = useLibrary((s) => (tab ? s.cache.get(tab.docId) : undefined))

  if (!tab) return null
  if (!doc)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-5" />
      </div>
    )
  if (doc.missing)
    return (
      <EmptyState
        icon={<TriangleAlert />}
        title={tx('“{name}” is unavailable', { name: doc.name })}
        action={
          <>
            <Button variant="primary" onClick={() => void relink(doc)}>
              <Link2 size={14} /> {tx('Locate file…')}
            </Button>
            <Button onClick={() => removeDocs([doc.id])}>
              <Trash2 size={14} /> {tx('Remove from library')}
            </Button>
          </>
        }
      >
        {tx('It was moved, renamed or deleted outside Shelf. Its tags, bookmarks and reading progress are kept — point Shelf to the file’s new location to continue reading.')}
        <span className="mt-2 block break-all font-mono text-2xs text-subtle">{doc.path}</span>
      </EmptyState>
    )
  // A relink or a refreshed file revision must not resolve a passage against the old reader contents.
  const key = `${tab.id}:${doc.path}:${doc.modifiedAt}`
  if (doc.type === 'pdf') return <PdfReader key={key} tab={tab} doc={doc} />
  if (doc.type === 'epub') return <EpubReader key={key} tab={tab} doc={doc} />
  if (doc.type === 'video') return <VideoReader key={key} doc={doc} />
  if (IMAGE_TYPES.includes(doc.type)) return <ImageReader key={key} tab={tab} doc={doc} />
  return <FlowReader key={key} tab={tab} doc={doc} />
}
