import { Layers, Star, Tag, Trash2, X, PanelTop } from 'lucide-react'
import { openDoc, removeDocs, setFavorite } from '@/lib/actions'
import { plural } from '@/lib/utils'
import { useLibrary } from '@/stores/library'
import { useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { t as tx } from '@shared/i18n'

export function BulkBar() {
  const selection = useLibrary((s) => s.selection)
  const docs = useLibrary((s) => s.docs)
  const selected = docs.filter((d) => selection.has(d.id))
  const ids = selected.map((d) => d.id)
  const allFav = selected.length > 0 && selected.every((d) => d.favorite)
  return (
    <div data-shelf="panel" className="mx-6 mb-3 flex shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-elevated px-2 py-1.5 shadow-pop animate-slide-up">
      <span className="px-2 text-[13px] font-medium text-fg">{plural(selected.length, 'document')} selected</span>
      <button onClick={() => useLibrary.getState().selectAll()} className="px-1.5 text-xs text-subtle hover:text-fg">
        {tx('Select all')}
      </button>
      <div className="flex-1" />
      <Button variant="ghost" size="sm" onClick={() => selected.filter((d) => !d.missing).forEach((d, i, a) => openDoc(d, { background: i < a.length - 1 }))}>
        <PanelTop size={14} /> {tx('Open')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => useUi.getState().showCollections(ids)}>
        <Layers size={14} /> {tx('Add to collection')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => useUi.getState().showTags(ids)}>
        <Tag size={14} /> {tx('Tags')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => void setFavorite(ids, !allFav)}>
        <Star size={14} className={allFav ? 'fill-amber-400 text-amber-400' : ''} /> {allFav ? tx('Unfavorite') : tx('Favorite')}
      </Button>
      <Button variant="ghost" size="sm" className="hover:text-danger" onClick={() => removeDocs(ids)}>
        <Trash2 size={14} /> {tx('Remove')}
      </Button>
      <div className="mx-1 h-4 w-px bg-line-strong" />
      <Button variant="ghost" size="icon-sm" onClick={() => useLibrary.getState().clearSelection()} aria-label={tx('Clear selection')} title={tx('Clear selection (Esc)')}>
        <X size={15} />
      </Button>
    </div>
  )
}
