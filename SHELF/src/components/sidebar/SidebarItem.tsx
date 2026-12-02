import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { getLocale } from '@shared/i18n'
import { Tip } from '@/components/ui/misc'

export const DOC_DRAG_MIME = 'application/x-shelf-docs'

function readDragIds(e: React.DragEvent): number[] {
  try {
    return JSON.parse(e.dataTransfer.getData(DOC_DRAG_MIME)) as number[]
  } catch {
    return []
  }
}

export function SidebarItem({
  icon,
  label,
  count,
  active,
  collapsed,
  onClick,
  onDropDocs,
  indent = 0,
  trailing,
  className
}: {
  icon: ReactNode
  label: string
  count?: number
  active?: boolean
  collapsed?: boolean
  onClick?: () => void
  onDropDocs?: (ids: number[]) => void
  indent?: number
  trailing?: ReactNode
  className?: string
}) {
  const [over, setOver] = useState(false)
  const btn = (
    <button
      type="button"
      data-shelf="nav-item"
      data-active={Boolean(active)}
      onClick={onClick}
      onDragOver={
        onDropDocs
          ? (e) => {
              if (!e.dataTransfer.types.includes(DOC_DRAG_MIME)) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'link'
              setOver(true)
            }
          : undefined
      }
      onDragLeave={onDropDocs ? () => setOver(false) : undefined}
      onDrop={
        onDropDocs
          ? (e) => {
              setOver(false)
              const ids = readDragIds(e)
              if (ids.length) {
                e.preventDefault()
                onDropDocs(ids)
              }
            }
          : undefined
      }
      style={indent ? { paddingLeft: 8 + indent * 14 } : undefined}
      className={cn(
        'group flex w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-muted transition-colors duration-100',
        'hover:bg-hover hover:text-fg [&>svg]:size-4 [&>svg]:shrink-0',
        active && 'font-medium [&>svg]:text-accent',
        over && 'bg-accent-soft text-fg ring-1 ring-accent/50',
        collapsed && 'justify-center px-0',
        className
      )}
    >
      {icon}
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && trailing}
      {!collapsed && count !== undefined && count > 0 && (
        <span className="text-2xs tabular-nums text-subtle">{count.toLocaleString(getLocale())}</span>
      )}
    </button>
  )
  return collapsed ? (
    <Tip label={label} side="right">
      {btn}
    </Tip>
  ) : (
    btn
  )
}

