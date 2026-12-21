import { useLayoutEffect, useRef, useState } from 'react'
import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t as tx } from '@shared/i18n'

export interface TourStep {
  selector: string
  title: string
  description: string
}

const margin = 12
const gap = 26
const tourLabel = 'Page tour'
const previousLabel = 'Previous'
const nextLabel = 'Next'
const doneLabel = 'Done'
const tutorialsLabel = 'Getting started'
const emptyLabel = 'There are no controls to show in this view yet.'

type Point = { x: number; y: number }

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))

function locate(target: DOMRect, width: number, height: number) {
  const w = window.innerWidth
  const h = window.innerHeight
  const x = target.left + target.width / 2
  const y = target.top + target.height / 2
  const centeredX = clamp(x - width / 2, margin, w - width - margin)
  const centeredY = clamp(y - height / 2, margin, h - height - margin)

  if (target.bottom + gap + height <= h - margin) {
    return { left: centeredX, top: target.bottom + gap, from: { x: clamp(x, centeredX + 14, centeredX + width - 14), y: target.bottom + gap }, to: { x, y: target.bottom + 4 } }
  }
  if (target.top - gap - height >= margin) {
    return { left: centeredX, top: target.top - gap - height, from: { x: clamp(x, centeredX + 14, centeredX + width - 14), y: target.top - gap }, to: { x, y: target.top - 4 } }
  }
  const right = w - target.right >= target.left
  const edge = right ? target.right : target.left
  const left = clamp(right ? edge + gap : edge - gap - width, margin, w - width - margin)
  return {
    left,
    top: centeredY,
    from: { x: right ? left : left + width, y: clamp(y, centeredY + 14, centeredY + height - 14) },
    to: { x: edge + (right ? 4 : -4), y }
  }
}

function Connector({ from, to }: { from: Point; to: Point }) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  return (
    <div aria-hidden className="pointer-events-none fixed z-[91] h-0.5 origin-left bg-accent"
      style={{ left: from.x, top: from.y, width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(dy, dx)}rad)` }}>
      <span className="absolute right-0 top-1/2 size-2 -translate-y-1/2 rotate-45 border-r-2 border-t-2 border-accent" />
    </div>
  )
}

export function PageTour({ steps, onClose, onTutorials }: { steps: TourStep[]; onClose: () => void; onTutorials?: () => void }) {
  const [trigger] = useState(() => document.activeElement)
  const [targets] = useState(() => steps.flatMap((step) => {
    const element = Array.from(document.querySelectorAll<HTMLElement>(step.selector))
      .find((node) => node.offsetWidth > 0 && node.offsetHeight > 0 && getComputedStyle(node).visibility === 'visible')
    return element ? [{ ...step, element }] : []
  }))
  const [index, setIndex] = useState(0)
  const [target, setTarget] = useState<DOMRect | null>(null)
  const [size, setSize] = useState({ width: 340, height: 160 })
  const panel = useRef<HTMLDivElement>(null)
  const step = targets[index]
  const last = index >= targets.length - 1

  useLayoutEffect(() => {
    if (!step) return
    const element = step.element
    element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    const update = () => {
      setTarget(element.isConnected && element.getClientRects().length ? element.getBoundingClientRect() : null)
      const rect = panel.current?.getBoundingClientRect()
      if (rect) setSize({ width: rect.width, height: rect.height })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (panel.current) observer.observe(panel.current)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [step])

  const position = target && locate(target, size.width, size.height)
  const previous = () => setIndex((value) => Math.max(0, value - 1))
  const next = () => setIndex((value) => Math.min(targets.length - 1, value + 1))

  return (
    <D.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <D.Portal>
        <D.Overlay className="no-drag fixed inset-0 z-[90]" style={target ? undefined : { background: 'rgb(0 0 0 / 45%)' }} />
        {target && position && (
          <>
            <div aria-hidden className="pointer-events-none fixed z-[91] rounded-md border-2 border-accent"
              style={{ left: target.left - 3, top: target.top - 3, width: target.width + 6, height: target.height + 6, boxShadow: '0 0 0 200vmax rgb(0 0 0 / 52%)' }} />
            <Connector from={position.from} to={position.to} />
          </>
        )}
        <D.Content ref={panel} data-shelf="dialog" data-testid="page-tour" data-shortcut-dialog
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (trigger instanceof HTMLElement && !trigger.closest('[aria-hidden="true"]')) trigger.focus({ preventScroll: true })
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') { event.preventDefault(); previous() }
            if (event.key === 'ArrowRight' && !last) { event.preventDefault(); next() }
          }}
          style={position ? { left: position.left, top: position.top } : { left: '50%', top: '20%', transform: 'translateX(-50%)' }}
          className="no-drag fixed z-[92] w-[340px] max-w-[calc(100vw-24px)] rounded-xl border border-line-strong bg-elevated p-4 text-fg shadow-pop outline-none">
          <div className="flex items-start justify-between gap-3">
            <D.Title className="text-sm font-semibold">{tx(step?.title ?? tourLabel)}</D.Title>
            <D.Close asChild>
              <Button variant="ghost" size="icon-sm" className="-mr-1 -mt-1" aria-label={tx('Close')}><X size={16} /></Button>
            </D.Close>
          </div>
          <D.Description aria-live="polite" className="mt-1 text-[13px] leading-relaxed text-muted">
            {tx(step?.description ?? emptyLabel)}
          </D.Description>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-muted">{step && `${index + 1} / ${targets.length}`}</span>
            <div className="flex gap-1">
              {index > 0 && <Button variant="ghost" size="sm" onClick={previous}>{tx(previousLabel)}</Button>}
              <Button variant="primary" size="sm" onClick={last ? onClose : next}>{tx(last ? doneLabel : nextLabel)}</Button>
            </div>
          </div>
          {onTutorials && <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={onTutorials}>{tx(tutorialsLabel)}</Button>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
