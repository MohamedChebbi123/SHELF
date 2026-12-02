import { forwardRef, type InputHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref
) {
  return (
    <input
      ref={ref}
      spellCheck={false}
      data-shelf="input"
      className={cn(
        'h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] text-fg placeholder:text-subtle',
        'outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/20',
        className
      )}
      {...props}
    />
  )
})
