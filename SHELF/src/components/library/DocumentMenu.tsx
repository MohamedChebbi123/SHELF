import { useEffect, useState } from 'react'
import { AppWindow, Clipboard, Columns2, ExternalLink, FolderOpen, Info, Layers, Link2, PanelTop, Plus, RefreshCw, Star, StarOff, Tag as TagIcon, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import {
  addToCollection,
  copyPath,
  newCollection,
  newTag,
  openDoc,
  openExternal,
  reindex,
  relink,
  removeDocs,
  setFavorite,
  showInFolder
} from '@/lib/actions'
import { plural } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useUi, toast } from '@/stores/ui'
import { ContextCheck, ContextItem, ContextLabel, ContextSeparator, ContextSub } from '@/components/ui/menu'
import type { DocumentRecord } from '@shared/types'

/** Context menu body for one document or the current multi-selection. */
export function DocumentMenu({ docs }: { docs: DocumentRecord[] }) {
  const tags = useApp((s) => s.tags)
  const collections = useApp((s) => s.collections)
  const source = useLibrary((s) => s.source)
  const [inCollections, setInCollections] = useState<number[]>([])
  const ids = docs.map((d) => d.id)
  const single = docs.length === 1 ? docs[0] : null
  const allFav = docs.every((d) => d.favorite)

  useEffect(() => {
    void api('collections:ofDocs', ids)
      .then(setInCollections)
      .catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')])

  return (
    <>
      {docs.length > 1 && <ContextLabel>{plural(docs.length, 'document')} selected</ContextLabel>}
      {single && (
        <>
          <ContextItem icon={<PanelTop />} onSelect={() => openDoc(single)}>
            Open
          </ContextItem>
          <ContextItem icon={<Plus />} onSelect={() => openDoc(single, { newTab: true })}>
            Open in new tab
          </ContextItem>
          <ContextItem icon={<AppWindow />} onSelect={() => openDoc(single, { current: true })}>
            Open in current tab
          </ContextItem>
          <ContextItem icon={<Columns2 />} onSelect={() => openDoc(single, { split: true })}>
            Open in split view
          </ContextItem>
          <ContextSeparator />
        </>
      )}
      {docs.length > 1 && (
        <ContextItem
          icon={<PanelTop />}
          onSelect={() => docs.filter((d) => !d.missing).forEach((d, i, a) => openDoc(d, { background: i < a.length - 1 }))}
        >
          Open all in tabs
        </ContextItem>
      )}
      <ContextItem icon={allFav ? <StarOff /> : <Star />} shortcut="Ctrl+B" onSelect={() => void setFavorite(ids, !allFav)}>
        {allFav ? 'Remove from Favorites' : 'Add to Favorites'}
      </ContextItem>
      <ContextSub icon={<Layers />} label="Collections">
        {collections.map((c) => (
          <ContextCheck
            key={c.id}
            checked={inCollections.includes(c.id)}
            onCheckedChange={(v) => {
              if (v) {
                void addToCollection(c.id, ids)
                setInCollections([...inCollections, c.id])
              } else {
                void api('collections:removeDocs', c.id, ids).catch((e: Error) => toast.error(e.message))
                setInCollections(inCollections.filter((x) => x !== c.id))
              }
            }}
          >
            {c.name}
          </ContextCheck>
        ))}
        {collections.length > 0 && <ContextSeparator />}
        <ContextItem icon={<Plus />} onSelect={() => newCollection(ids)}>
          New collection…
        </ContextItem>
      </ContextSub>
      <ContextSub icon={<TagIcon />} label="Tags">
        {tags.map((t) => {
          const has = docs.every((d) => d.tagIds.includes(t.id))
          return (
            <ContextCheck
              key={t.id}
              checked={has}
              onCheckedChange={(v) => void api('tags:assign', ids, t.id, v).catch((e: Error) => toast.error(e.message))}
            >
              <span className="mr-2 inline-block size-2 rounded-full" style={{ background: t.color ?? 'var(--fg-subtle)' }} />
              {t.name}
            </ContextCheck>
          )
        })}
        {tags.length > 0 && <ContextSeparator />}
        <ContextItem icon={<Plus />} onSelect={() => newTag(ids)}>
          New tag…
        </ContextItem>
      </ContextSub>
      {source.kind === 'collection' && (
        <ContextItem
          icon={<Layers />}
          onSelect={() =>
            void api('collections:removeDocs', source.id, ids)
              .then(() => toast.info(`Removed from collection`))
              .catch((e: Error) => toast.error(e.message))
          }
        >
          Remove from this collection
        </ContextItem>
      )}
      <ContextSeparator />
      <ContextItem icon={<Clipboard />} onSelect={() => void copyPath(ids)}>
        Copy file path{docs.length > 1 ? 's' : ''}
      </ContextItem>
      {single && (
        <>
          <ContextItem icon={<FolderOpen />} disabled={single.missing} onSelect={() => void showInFolder(single.id)}>
            Show in Explorer
          </ContextItem>
          <ContextItem icon={<ExternalLink />} disabled={single.missing} onSelect={() => void openExternal(single.id)}>
            Open with default app
          </ContextItem>
          <ContextItem icon={<Info />} onSelect={() => useUi.getState().showDetails(single.id)}>
            Details
          </ContextItem>
          {single.missing && (
            <ContextItem icon={<Link2 />} onSelect={() => void relink(single)}>
              Relink file…
            </ContextItem>
          )}
        </>
      )}
      <ContextItem icon={<RefreshCw />} onSelect={() => void reindex(ids)}>
        Re-index
      </ContextItem>
      <ContextSeparator />
      <ContextItem icon={<Trash2 />} danger onSelect={() => removeDocs(ids)}>
        Remove from library…
      </ContextItem>
    </>
  )
}
