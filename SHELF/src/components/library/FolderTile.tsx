import { memo } from 'react'
import { ChevronRight, Folder } from 'lucide-react'
import { cn, plural } from '@/lib/utils'
import { useLibrary } from '@/stores/library'
import type { SubfolderEntry } from '@shared/types'

/** Opens a subfolder of the folder currently being browsed. */
export function openSubfolder(path: string): void {
  const s = useLibrary.getState().source
  if (s.kind === 'folder') useLibrary.getState().setSource({ kind: 'folder', id: s.id, dir: path })
}

/** A subfolder shown while browsing a library folder (grid view). */
export const FolderTile = memo(function FolderTile({ folder }: { folder: SubfolderEntry }) {
  return (
    <button
      type="button"
      onClick={() => openSubfolder(folder.path)}
      title={folder.path}
      data-shelf="folder-tile"
      className="group flex h-full min-w-0 items-center gap-3 rounded-lg border border-line bg-surface px-3 text-left transition-colors hover:border-line-strong hover:bg-hover"
    >
      <Folder size={22} className="shrink-0 fill-accent/20 text-accent" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-fg">{folder.name}</span>
        <span className="block text-2xs text-subtle">{plural(folder.docCount, 'document')}</span>
      </span>
      <ChevronRight size={15} className={cn('shrink-0 text-subtle opacity-0 transition-opacity group-hover:opacity-100')} />
    </button>
  )
})
