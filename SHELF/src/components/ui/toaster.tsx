import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { useUi } from '@/stores/ui'
import { cn } from '@/lib/utils'
import { t as tx } from '@shared/i18n'

export function Toaster() {
  const toasts = useUi((s) => s.toasts)
  const dismiss = useUi((s) => s.dismiss)
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[360px] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          data-shelf="toast"
          className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line-strong bg-elevated px-3 py-2.5 text-[13px] shadow-pop animate-slide-up"
        >
          <span className={cn('mt-px', t.kind === 'error' ? 'text-danger' : t.kind === 'success' ? 'text-success' : 'text-accent')}>
            {t.kind === 'error' ? <TriangleAlert size={16} /> : t.kind === 'success' ? <CheckCircle2 size={16} /> : <Info size={16} />}
          </span>
          <p className="flex-1 select-text text-fg">{t.message}</p>
          {t.action && (
            <button
              className="shrink-0 rounded px-1.5 text-[12px] font-medium text-accent hover:bg-hover"
              onClick={() => {
                t.action!.run()
                dismiss(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
          <button onClick={() => dismiss(t.id)} className="shrink-0 text-subtle hover:text-fg" aria-label={tx('Dismiss')}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
