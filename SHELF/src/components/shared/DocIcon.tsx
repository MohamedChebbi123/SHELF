import { BookOpenText, FileText, FileType2, FileCode2, FileType } from 'lucide-react'
import type { DocType } from '@shared/types'
import { cn } from '@/lib/utils'

export const TYPE_COLOR: Record<DocType, string> = {
  pdf: '#e0685c',
  epub: '#3aa6a6',
  docx: '#5b8def',
  txt: '#9a9aa2',
  md: '#59a87c'
}

export function DocIcon({ type, size = 15, className }: { type: DocType; size?: number; className?: string }) {
  const Icon = type === 'pdf' ? FileType2 : type === 'epub' ? BookOpenText : type === 'docx' ? FileType : type === 'md' ? FileCode2 : FileText
  return <Icon size={size} className={cn('shrink-0', className)} style={{ color: TYPE_COLOR[type] }} />
}

export function TypeBadge({ type, className }: { type: DocType; className?: string }) {
  const label = type === 'docx' ? 'DOCX' : type.toUpperCase()
  return (
    <span
      className={cn('inline-flex h-4 items-center rounded px-1 text-[9.5px] font-semibold tracking-wide', className)}
      style={{ color: TYPE_COLOR[type], background: `color-mix(in srgb, ${TYPE_COLOR[type]} 16%, transparent)` }}
    >
      {label}
    </span>
  )
}
