import {
  BookOpenText,
  BookMarked,
  FileText,
  FileType2,
  FileCode2,
  FileType,
  FileSpreadsheet,
  Globe,
  Image,
  Images,
  Presentation,
  Video,
  type LucideIcon
} from 'lucide-react'
import type { DocType } from '@shared/types'
import { cn } from '@/lib/utils'

export const TYPE_COLOR: Record<DocType, string> = {
  pdf: '#e0685c',
  epub: '#3aa6a6',
  mobi: '#d9944a',
  fb2: '#4f9fd1',
  docx: '#5b8def',
  odt: '#3f7fd0',
  rtf: '#8c7ae6',
  pptx: '#e07a4a',
  xlsx: '#3f9e5f',
  csv: '#6aa84f',
  html: '#c9a227',
  txt: '#9a9aa2',
  md: '#59a87c',
  image: '#c46cc4',
  cbz: '#d0587e',
  video: '#717fe0'
}

const ICON: Record<DocType, LucideIcon> = {
  pdf: FileType2,
  epub: BookOpenText,
  mobi: BookMarked,
  fb2: BookOpenText,
  docx: FileType,
  odt: FileType,
  rtf: FileType,
  pptx: Presentation,
  xlsx: FileSpreadsheet,
  csv: FileSpreadsheet,
  html: Globe,
  txt: FileText,
  md: FileCode2,
  image: Image,
  cbz: Images,
  video: Video
}

const BADGE: Partial<Record<DocType, string>> = { image: 'IMG' }

export function DocIcon({ type, size = 15, className }: { type: DocType; size?: number; className?: string }) {
  const Icon = ICON[type] ?? FileText
  return <Icon size={size} className={cn('shrink-0', className)} style={{ color: TYPE_COLOR[type] }} />
}

export function TypeBadge({ type, className }: { type: DocType; className?: string }) {
  const label = BADGE[type] ?? type.toUpperCase()
  return (
    <span
      className={cn('inline-flex h-4 items-center rounded px-1 text-[9.5px] font-semibold tracking-wide', className)}
      style={{ color: TYPE_COLOR[type], background: `color-mix(in srgb, ${TYPE_COLOR[type]} 16%, transparent)` }}
    >
      {label}
    </span>
  )
}
