import type { ReactNode } from 'react'
import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { t as tx } from '@shared/i18n'

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
}

export function Dialog({ open, onOpenChange, title, description, children, footer, className }: DialogProps) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay data-shelf="overlay" className="fixed inset-0 z-50 bg-black/45 animate-fade-in" />
        <D.Content
          data-shelf="dialog"
          onOpenAutoFocus={(e) => {
            // Focus the first input if present, otherwise keep focus on the dialog itself.
            const el = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('input,textarea')
            if (el) {
              e.preventDefault()
              el.focus()
            }
          }}
          className={cn(
            'fixed left-1/2 top-[14%] z-50 w-[440px] max-w-[calc(100vw-32px)] -translate-x-1/2',
            'rounded-xl border border-line-strong bg-elevated shadow-pop animate-pop-in outline-none',
            className
          )}
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-4">
            <div className="min-w-0">
              <D.Title className="text-[15px] font-semibold tracking-tight text-fg">{title}</D.Title>
              {description ? (
                <D.Description className="mt-1 text-[13px] text-muted">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">{tx('Dialog')}</D.Description>
              )}
            </div>
            <D.Close className="-mr-1.5 rounded-md p-1 text-subtle hover:bg-hover hover:text-fg" aria-label={tx('Close')}>
              <X size={16} />
            </D.Close>
          </div>
          <div className="px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
