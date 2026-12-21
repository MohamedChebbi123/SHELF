import { Layers, PencilLine, ScanText, Star, Tag, Trash2, X, PanelTop } from 'lucide-react'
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
  const ocrIds = selected.filter((doc) => !doc.missing && (doc.type === 'pdf' || doc.type === 'image')).map((doc) => doc.id)
  const allFav = selected.length > 0 && selected.every((d) => d.favorite)
  return (
    <div
      data-shelf="panel" data-tour="bulk"
      className="@container/bulk mx-6 mb-3 flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-line-strong bg-elevated px-2 py-1.5 shadow-pop animate-slide-up"
    >
      <span className="px-2 text-[13px] font-medium text-fg">{tx('{count} selected', { count: plural(selected.length, 'document') })}</span>
      <button onClick={() => useLibrary.getState().selectAll()} className="px-1.5 text-xs text-subtle hover:text-fg">
        {tx('Select all')}
      </button>
      <div className="flex-1" />
      {ocrIds.length > 0 && <Button variant="ghost" size="sm" title={tx('Batch OCR')} onClick={() => useUi.getState().showOcrPanel(ocrIds)}>
        <ScanText size={14} /> <span className="@max-[1000px]/bulk:sr-only">{tx('Batch OCR')}</span>
      </Button>}
      <Button title={tx('Open')} variant="ghost" size="sm" onClick={() => selected.filter((d) => !d.missing).forEach((d, i, a) => openDoc(d, { background: i < a.length - 1 }))}>
        <PanelTop size={14} /> <span className="@max-[1000px]/bulk:sr-only">{tx('Open')}</span>
      </Button>
      <Button title={tx('Add to collection')} variant="ghost" size="sm" onClick={() => useUi.getState().showCollections(ids)}>
        <Layers size={14} /> <span className="@max-[1000px]/bulk:sr-only">{tx('Add to collection')}</span>
      </Button>
      <Button title={tx('Tags')} variant="ghost" size="sm" onClick={() => useUi.getState().showTags(ids)}>
        <Tag size={14} /> <span className="@max-[1000px]/bulk:sr-only">{tx('Tags')}</span>
      </Button>
      <Button title={tx('Edit details')} variant="ghost" size="sm" onClick={() => useUi.getState().editMetadata(ids)}>
        <PencilLine size={14} /> <span className="@max-[700px]/bulk:sr-only">{tx('Edit details')}</span>
      </Button>
      <Button title={allFav ? tx('Unfavorite') : tx('Favorite')} variant="ghost" size="sm" onClick={() => void setFavorite(ids, !allFav)}>
        <Star size={14} className={allFav ? 'fill-amber-400 text-amber-400' : ''} /> <span className="@max-[1000px]/bulk:sr-only">{allFav ? tx('Unfavorite') : tx('Favorite')}</span>
      </Button>
      <Button title={tx('Remove')} variant="ghost" size="sm" className="hover:text-danger" onClick={() => removeDocs(ids)}>
        <Trash2 size={14} /> <span className="@max-[1000px]/bulk:sr-only">{tx('Remove')}</span>
      </Button>
      <div className="mx-1 h-4 w-px bg-line-strong" />
      <Button variant="ghost" size="icon-sm" onClick={() => useLibrary.getState().clearSelection()} aria-label={tx('Clear selection')} title={tx('Clear selection (Esc)')}>
        <X size={15} />
      </Button>
    </div>
  )
}
