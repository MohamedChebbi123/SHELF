import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

type Variant = 'default' | 'primary' | 'ghost' | 'danger' | 'outline'
type Size = 'sm' | 'md' | 'icon' | 'icon-sm'

const variants: Record<Variant, string> = {
  default: 'bg-surface-2 text-fg hover:bg-surface-3 border border-line',
  primary: 'bg-accent text-accent-fg hover:bg-accent-strong font-medium',
  ghost: 'text-muted hover:text-fg hover:bg-hover',
  danger: 'bg-danger text-white hover:brightness-110 font-medium',
  outline: 'border border-line-strong text-fg hover:bg-hover'
}
const sizes: Record<Size, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5 rounded-md',
  md: 'h-8 px-3 text-[13px] gap-2 rounded-md',
  icon: 'h-8 w-8 rounded-md justify-center',
  'icon-sm': 'h-7 w-7 rounded-md justify-center'
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  active?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'default', size = 'md', active, type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      data-shelf="button"
      data-variant={variant}
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap transition-colors duration-100 disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0',
        variants[variant],
        sizes[size],
        active && 'bg-active text-fg',
        className
      )}
      {...props}
    />
  )
})
