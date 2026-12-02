import type React from 'react'
import { openDoc } from '@/lib/actions'
import { useLibrary } from '@/stores/library'
import { DOC_DRAG_MIME } from '@/components/sidebar/SidebarItem'
import type { DocumentRecord } from '@shared/types'

/** Documents targeted by a context menu / drag: the selection if the item is part of it, else the item alone. */
export function targetsFor(doc: DocumentRecord): DocumentRecord[] {
  const { selection, docs } = useLibrary.getState()
  if (selection.has(doc.id) && selection.size > 1) return docs.filter((d) => selection.has(d.id))
  return [doc]
}

/** Click = open (or toggle while selecting) · Ctrl = toggle · Shift = range · middle-click = background tab. */
export function itemHandlers(doc: DocumentRecord) {
  return {
    onClick(e: React.MouseEvent) {
      const lib = useLibrary.getState()
      if (e.shiftKey) return lib.select(doc.id, 'range')
      if (e.ctrlKey || e.metaKey) return lib.select(doc.id, 'toggle')
      if (lib.selection.size > 0) return lib.select(doc.id, 'toggle')
      openDoc(doc)
    },
    onMouseDown(e: React.MouseEvent) {
      if (e.button === 1) {
        e.preventDefault()
        openDoc(doc, { newTab: true, background: true })
      }
    },
    onContextMenu() {
      const lib = useLibrary.getState()
      if (!lib.selection.has(doc.id)) {
        if (lib.selection.size > 0) lib.clearSelection()
      }
    },
    onDragStart(e: React.DragEvent) {
      const ids = targetsFor(doc).map((d) => d.id)
      e.dataTransfer.setData(DOC_DRAG_MIME, JSON.stringify(ids))
      e.dataTransfer.effectAllowed = 'copyLink'
    }
  }
}
