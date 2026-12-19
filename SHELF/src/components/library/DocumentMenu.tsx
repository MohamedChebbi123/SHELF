import { useEffect, useState } from 'react'
import { AppWindow, AppWindowMac, Clipboard, Columns2, ExternalLink, FolderOpen, Info, Layers, Link2, PanelTop, Plus, RefreshCw, Star, StarOff, Tag as TagIcon, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import {
  addToCollection,
  canOpenWith,
  copyPath,
  newCollection,
  newTag,
  openDoc,
  openExternal,
  openWith,
  reindex,
  relink,
  removeDocs,
  setFavorite,
  showInFolder
} from '@/lib/actions'
import { plural } from '@/lib/utils'
import { useShortcutLabel } from '@/hooks/useShortcuts'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useUi, toast } from '@/stores/ui'
import { ContextCheck, ContextItem, ContextLabel, ContextSeparator, ContextSub } from '@/components/ui/menu'
import type { DocumentRecord } from '@shared/types'
import { t as tx } from '@shared/i18n'

/** Context menu body for one document or the current multi-selection. */
export function DocumentMenu({ docs }: { docs: DocumentRecord[] }) {
  const tags = useApp((s) => s.tags)
  const collections = useApp((s) => s.collections)
  const source = useLibrary((s) => s.source)
  const favoriteShortcut = useShortcutLabel('favorite')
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
            {tx('Open')}
          </ContextItem>
          <ContextItem icon={<Plus />} onSelect={() => openDoc(single, { newTab: true })}>
            {tx('Open in new tab')}
          </ContextItem>
          <ContextItem icon={<AppWindow />} onSelect={() => openDoc(single, { current: true })}>
            {tx('Open in current tab')}
          </ContextItem>
          <ContextItem icon={<Columns2 />} onSelect={() => openDoc(single, { split: true })}>
            {tx('Open in split view')}
          </ContextItem>
          <ContextSeparator />
        </>
      )}
      {docs.length > 1 && (
        <ContextItem
          icon={<PanelTop />}
          onSelect={() => docs.filter((d) => !d.missing).forEach((d, i, a) => openDoc(d, { background: i < a.length - 1 }))}
        >
          {tx('Open all in tabs')}
        </ContextItem>
      )}
      <ContextItem icon={allFav ? <StarOff /> : <Star />} shortcut={favoriteShortcut} onSelect={() => void setFavorite(ids, !allFav)}>
        {allFav ? tx('Remove from Favorites') : tx('Add to Favorites')}
      </ContextItem>
      <ContextSub icon={<Layers />} label={tx('Collections')}>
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
          {tx('New collection…')}
        </ContextItem>
      </ContextSub>
      <ContextSub icon={<TagIcon />} label={tx('Tags')}>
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
          {tx('New tag…')}
        </ContextItem>
      </ContextSub>
      {source.kind === 'collection' && (
        <ContextItem
          icon={<Layers />}
          onSelect={() =>
            void api('collections:removeDocs', source.id, ids)
              .then(() => toast.info(tx('Removed from collection')))
              .catch((e: Error) => toast.error(e.message))
          }
        >
          {tx('Remove from this collection')}
        </ContextItem>
      )}
      <ContextSeparator />
      <ContextItem icon={<Clipboard />} onSelect={() => void copyPath(ids)}>
        Copy file path{docs.length > 1 ? 's' : ''}
      </ContextItem>
      {single && (
        <>
          <ContextItem icon={<FolderOpen />} disabled={single.missing} onSelect={() => void showInFolder(single.id)}>
            {tx('Show in Explorer')}
          </ContextItem>
          <ContextItem icon={<ExternalLink />} disabled={single.missing} onSelect={() => void openExternal(single.id)}>
            {tx('Open with default app')}
          </ContextItem>
          {canOpenWith && (
            <ContextItem icon={<AppWindowMac />} disabled={single.missing} onSelect={() => void openWith(single.id)}>
              {tx('Open with…')}
            </ContextItem>
          )}
          <ContextItem icon={<Info />} onSelect={() => useUi.getState().showDetails(single.id)}>
            {tx('Details and metadata')}
          </ContextItem>
          {single.missing && (
            <ContextItem icon={<Link2 />} onSelect={() => void relink(single)}>
              {tx('Relink file…')}
            </ContextItem>
          )}
        </>
      )}
      <ContextItem icon={<RefreshCw />} onSelect={() => void reindex(ids)}>
        {tx('Re-index')}
      </ContextItem>
      <ContextSeparator />
      <ContextItem icon={<Trash2 />} danger onSelect={() => removeDocs(ids)}>
        {tx('Remove from library…')}
      </ContextItem>
    </>
  )
}
