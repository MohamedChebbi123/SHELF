import { useCallback, useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { clearHighlights, setHighlights } from '@/lib/highlights'
import { collectText, rangesFor } from '@/lib/textMatch'
import { HIGHLIGHT_COLORS, type Highlight } from '@shared/types'
import { anchorFromSelection, offsetAtPoint, parseAnchor, resolveAnchor } from './pdfAnchors'
import { HighlightToolbar, type ToolbarAnchor } from './HighlightToolbar'
import { useHighlights } from './useHighlights'
import { selectedSpeechText } from '@/lib/speechText'
import { useUi } from '@/stores/ui'
import { useLibrary } from '@/stores/library'

type Selection =
  | (ToolbarAnchor & { mode: 'create'; location: string; text: string; range: Range })
  | (ToolbarAnchor & { mode: 'edit'; id: number })

export function useFlowHighlights(docId: number, owner: string, articleRef: RefObject<HTMLElement | null>, content: unknown, html: string | null, enabled: boolean, page?: number) {
  const { highlights, add, update, remove } = useHighlights(docId)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [resolved, setResolved] = useState<Array<{ highlight: Highlight; range: Range; start: number; end: number }>>([])
  const group = `${owner}:annotation:`
  const visibleHighlights = useMemo(() => enabled ? highlights.filter((highlight) => page === undefined || highlight.page === page) : [], [enabled, highlights, page])

  useLayoutEffect(() => {
    const article = articleRef.current
    if (!article || !content || visibleHighlights.length === 0) {
      setResolved([])
      return
    }
    const map = collectText(article)
    const next = visibleHighlights.flatMap((highlight) => {
      const parsed = parseAnchor(highlight.location)
      const position = parsed && resolveAnchor(map, parsed, highlight.text)
      const range = position && rangesFor(map, [position])[0]
      return range && position ? [{ highlight, range, start: position[0], end: position[1] }] : []
    })
    setResolved(next)
    for (const color of HIGHLIGHT_COLORS) {
      setHighlights(group + color, next.filter((item) => item.highlight.color === color).map((item) => item.range), null, color)
    }
    return () => clearHighlights(group)
  }, [articleRef, content, html, group, visibleHighlights])

  const onSelection = (): void => {
    if (!enabled) return
    const article = articleRef.current
    const selected = document.getSelection()
    if (!article || !selected || selected.isCollapsed || !selected.rangeCount) return
    const range = selected.getRangeAt(0)
    if (!article.contains(range.startContainer) || !article.contains(range.endContainer)) return
    const anchored = anchorFromSelection(article, range)
    if (!anchored) return
    setSelection({ mode: 'create', location: JSON.stringify(anchored.anchor), text: anchored.text, range: range.cloneRange(), rect: range.getBoundingClientRect() })
  }

  const onClick = (event: React.MouseEvent): void => {
    const article = articleRef.current
    if (!enabled || !article || !resolved.length || document.getSelection()?.isCollapsed === false) return
    const offset = offsetAtPoint(article, event.clientX, event.clientY)
    const item = offset === null ? undefined : resolved.find((entry) => offset >= entry.start && offset < entry.end)
    if (item) setSelection({ mode: 'edit', id: item.highlight.id, rect: item.range.getBoundingClientRect() })
  }

  const rangeForHighlight = useCallback((highlight: Highlight): Range | undefined =>
    resolved.find((item) => item.highlight.id === highlight.id)?.range, [resolved])

  const close = (): void => setSelection(null)
  const editing = selection?.mode === 'edit' ? visibleHighlights.find((h) => h.id === selection.id) : undefined
  const toolbar = selection?.mode === 'create' ? (
    <HighlightToolbar mode="create" rect={selection.rect} text={selection.text} onClose={close}
      onRead={() => {
        const doc = useLibrary.getState().cache.get(docId)
        if (!doc) return
        useUi.getState().showReadAloud({ docId, page: page ?? 1, name: doc.title || doc.name, selection: selectedSpeechText(selection.range) })
        document.getSelection()?.removeAllRanges()
      }}
      onCreate={(color, note) => {
        void add({ page: page ?? null, location: selection.location, text: selection.text, color, note })
        document.getSelection()?.removeAllRanges()
        close()
      }}
    />
  ) : selection?.mode === 'edit' && editing ? (
    <HighlightToolbar mode="edit" rect={selection.rect} highlight={editing} onClose={close}
      onUpdate={(patch) => void update(editing.id, patch)}
      onDelete={() => { void remove(editing.id); close() }}
    />
  ) : null

  return { highlights: visibleHighlights, update, remove, onSelection, onClick, rangeForHighlight, toolbar }
}
