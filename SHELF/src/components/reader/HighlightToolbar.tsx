import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, Link2, MessageSquarePlus, Trash2, Volume2 } from 'lucide-react'
import { copyHighlightLink } from '@/lib/readerLinks'
import { cn } from '@/lib/utils'
import { HIGHLIGHT_COLORS, HIGHLIGHT_HEX, type Highlight, type HighlightColor } from '@shared/types'
import { t as tx } from '@shared/i18n'

export interface ToolbarAnchor {
  /** Viewport coordinates of the selection / highlight rectangle. */
  rect: { left: number; top: number; bottom: number; width: number }
}

type Props = ToolbarAnchor &
  (
    | { mode: 'create'; text: string; onCreate: (color: HighlightColor, note?: string) => void; onClose: () => void; onRead?: () => void }
    | {
        mode: 'edit'
        highlight: Highlight
        onUpdate: (patch: { color?: HighlightColor; note?: string }) => void
        onDelete: () => void
        onClose: () => void
      }
  )

/** Floating toolbar shown over a text selection (create) or a clicked highlight (edit). */
export function HighlightToolbar(props: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [noteOpen, setNoteOpen] = useState(props.mode === 'edit' && props.highlight.note.length > 0)
  const [note, setNote] = useState(props.mode === 'edit' ? props.highlight.note : '')
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 })
  const current = props.mode === 'edit' ? props.highlight.color : null

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const { rect } = props
    let left = rect.left + rect.width / 2 - w / 2
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left))
    let top = rect.top - h - 8
    if (top < 56) top = rect.bottom + 8
    top = Math.min(window.innerHeight - h - 8, top)
    setPos({ left, top })
  }, [props, noteOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        props.onClose()
      }
    }
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown, true)
    }
  }, [props])

  const saveNote = (): void => {
    if (props.mode === 'edit') {
      if (note !== props.highlight.note) props.onUpdate({ note })
      props.onClose()
    }
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={props.mode === 'create' ? tx('Highlight selection') : tx('Edit highlight')}
      className="fixed z-[60] w-max max-w-[320px] rounded-lg border border-line-strong bg-elevated p-1 shadow-pop animate-pop-in"
      style={pos}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-0.5">
        {HIGHLIGHT_COLORS.map((c) => (
          <button
            key={c}
            title={tx('Highlight {color}', { color: tx(c) })}
            aria-label={tx('Highlight {color}', { color: tx(c) })}
            onClick={() => {
              if (props.mode === 'create') props.onCreate(c, noteOpen ? note : undefined)
              else props.onUpdate({ color: c })
            }}
            className="flex size-7 items-center justify-center rounded-md hover:bg-hover"
          >
            <span className="flex size-[18px] items-center justify-center rounded-full ring-1 ring-black/10" style={{ background: HIGHLIGHT_HEX[c] }}>
              {current === c && <Check size={11} strokeWidth={3} className="text-black/70" />}
            </span>
          </button>
        ))}
        <div className="mx-0.5 h-4 w-px bg-line-strong" />
        <button
          title={props.mode === 'edit' && props.highlight.note ? tx('Edit note') : tx('Add a note')}
          aria-label={tx('Note')}
          onClick={() => setNoteOpen(!noteOpen)}
          className={cn('flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg', noteOpen && 'bg-active text-fg')}
        >
          <MessageSquarePlus size={15} />
        </button>
        <button
          title={tx('Copy text')}
          aria-label={tx('Copy text')}
          onClick={() => {
            void navigator.clipboard.writeText(props.mode === 'create' ? props.text : props.highlight.text).catch(() => undefined)
            props.onClose()
          }}
          className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg"
        >
          <Copy size={14} />
        </button>
        {props.mode === 'create' && props.onRead && (
          <button title={tx('Read selection')} aria-label={tx('Read selection')}
            onClick={() => { props.onRead?.(); props.onClose() }}
            className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg">
            <Volume2 size={15} />
          </button>
        )}
        {props.mode === 'edit' && (
          <>
            <button title={tx('Copy Shelf link')} aria-label={tx('Copy Shelf link')}
              onClick={() => { void copyHighlightLink(props.highlight.id); props.onClose() }}
              className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg">
              <Link2 size={14} />
            </button>
            <button
              title={tx('Delete highlight')}
              aria-label={tx('Delete highlight')}
              onClick={props.onDelete}
              className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-danger"
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>
      {noteOpen && (
        <div className="p-1 pt-1.5">
          <textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                if (props.mode === 'edit') saveNote()
                else props.onCreate('yellow', note)
              }
            }}
            placeholder={props.mode === 'create' ? tx('Note for this highlight (pick a color to save)…') : tx('Write a note…')}
            rows={3}
            className="w-[280px] resize-none rounded-md border border-line bg-surface p-2 text-[12.5px] leading-snug text-fg outline-none placeholder:text-subtle focus:border-accent/60"
          />
          {props.mode === 'edit' && (
            <div className="mt-1 flex justify-end">
              <button onClick={saveNote} className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-accent-fg hover:bg-accent-strong">
                {tx('Save note')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
