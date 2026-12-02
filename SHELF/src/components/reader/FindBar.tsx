import { useEffect, useRef } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { Spinner } from '@/components/ui/misc'
import { getLocale, t as tx } from '@shared/i18n'

interface Props {
  query: string
  onQuery: (q: string) => void
  total: number
  current: number
  searching: boolean
  onNext: () => void
  onPrev: () => void
  onClose: () => void
  focusNonce: number
}

export function FindBar({ query, onQuery, total, current, searching, onNext, onPrev, onClose, focusNonce }: Props) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [focusNonce])

  return (
    <div data-shelf="find-bar" className="absolute right-5 top-2 z-20 flex h-9 items-center gap-1 rounded-lg border border-line-strong bg-elevated pl-2.5 pr-1 shadow-pop animate-pop-in">
      <Search size={14} className="text-subtle" />
      <input
        ref={ref}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (e.shiftKey) onPrev()
            else onNext()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onClose()
          }
        }}
        placeholder={tx('Find in document')}
        spellCheck={false}
        className="h-full w-52 bg-transparent px-1.5 text-[13px] text-fg outline-none placeholder:text-subtle"
      />
      <span className="flex min-w-[64px] items-center justify-end gap-1.5 pr-1 text-xs tabular-nums text-subtle">
        {searching && <Spinner className="size-3" />}
        {query.trim() ? (total ? `${tx('{n} of {total}', { n: current + 1, total: total.toLocaleString(getLocale()) })}${searching ? '+' : ''}` : searching ? '' : tx('No results')) : ''}
      </span>
      <div className="h-4 w-px bg-line-strong" />
      <button onClick={onPrev} disabled={!total} className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg disabled:opacity-30" aria-label={tx('Previous match')} title={tx('Previous (Shift+Enter)')}>
        <ChevronUp size={15} />
      </button>
      <button onClick={onNext} disabled={!total} className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg disabled:opacity-30" aria-label={tx('Next match')} title={tx('Next (Enter)')}>
        <ChevronDown size={15} />
      </button>
      <button onClick={onClose} className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg" aria-label={tx('Close find')} title={tx('Close (Esc)')}>
        <X size={15} />
      </button>
    </div>
  )
}
