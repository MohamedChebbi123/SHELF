import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, Folder, FolderOpen, FolderX } from 'lucide-react'
import { api } from '@/lib/api'
import { removeFolder, setFolderSidecar } from '@/lib/actions'
import { cn } from '@/lib/utils'
import type { Source } from '@/stores/library'
import { toast } from '@/stores/ui'
import { ContextContent, ContextItem, ContextMenu, ContextSeparator, ContextTrigger } from '@/components/ui/menu'
import { SidebarItem } from './SidebarItem'
import type { FolderRecord } from '@shared/types'
import { t as tx } from '@shared/i18n'

interface Node {
  name: string
  path: string
  children: Node[]
}

function buildTree(dirs: string[]): Node[] {
  const root: Node = { name: '', path: '', children: [] }
  const index = new Map<string, Node>([['', root]])
  for (const d of dirs) {
    const parts = d.split('/')
    const parentPath = parts.slice(0, -1).join('/')
    const node: Node = { name: parts[parts.length - 1], path: d, children: [] }
    index.set(d, node)
    ;(index.get(parentPath) ?? root).children.push(node)
  }
  return root.children
}

interface Props {
  folders: FolderRecord[]
  collapsed: boolean
  isActive: (s: Source) => boolean
  goTo: (s: Source) => void
}

export function FolderTree({ folders, collapsed, isActive, goTo }: Props) {
  return (
    <div className="space-y-px">
      {folders.map((f) => (
        <FolderRoot key={f.id} folder={f} collapsed={collapsed} isActive={isActive} goTo={goTo} />
      ))}
    </div>
  )
}

function FolderRoot({ folder, collapsed, isActive, goTo }: { folder: FolderRecord } & Omit<Props, 'folders'>) {
  const [open, setOpen] = useState(false)
  const [dirs, setDirs] = useState<string[] | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open) return
    let alive = true
    void api('folders:tree', folder.id).then((d) => alive && setDirs(d))
    return () => {
      alive = false
    }
  }, [open, folder.id, folder.docCount])

  const tree = useMemo(() => buildTree(dirs ?? []), [dirs])
  const toggle = (p: string): void => {
    const next = new Set(expanded)
    if (next.has(p)) next.delete(p)
    else next.add(p)
    setExpanded(next)
  }

  const chevron = (isOpen: boolean, onClick: () => void, visible = true) => (
    <span
      role="button"
      aria-label={isOpen ? tx('Collapse') : tx('Expand')}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={cn('-ml-1 flex size-4 items-center justify-center rounded text-subtle hover:text-fg', !visible && 'invisible')}
    >
      <ChevronRight size={13} className={cn('transition-transform duration-150', isOpen && 'rotate-90')} />
    </span>
  )

  const renderNode = (n: Node, depth: number) => {
    const isOpen = expanded.has(n.path)
    return (
      <div key={n.path}>
        <SidebarItem
          indent={depth}
          icon={chevron(isOpen, () => toggle(n.path), n.children.length > 0)}
          label={n.name}
          trailing={null}
          active={isActive({ kind: 'folder', id: folder.id, dir: n.path })}
          onClick={() => goTo({ kind: 'folder', id: folder.id, dir: n.path })}
        />
        {isOpen && n.children.map((c) => renderNode(c, depth + 1))}
      </div>
    )
  }

  return (
    <div>
      <ContextMenu>
        <ContextTrigger asChild>
          <div title={folder.path}>
            <SidebarItem
              collapsed={collapsed}
              icon={
                collapsed ? (
                  folder.missing ? <FolderX className="!text-danger" /> : <Folder />
                ) : (
                  <span className="flex items-center gap-1">
                    {chevron(open, () => setOpen(!open))}
                    {folder.missing ? (
                      <FolderX size={16} className="text-danger" />
                    ) : open ? (
                      <FolderOpen size={16} />
                    ) : (
                      <Folder size={16} />
                    )}
                  </span>
                )
              }
              label={folder.name}
              count={folder.docCount}
              active={isActive({ kind: 'folder', id: folder.id, dir: null })}
              onClick={() => goTo({ kind: 'folder', id: folder.id, dir: null })}
            />
          </div>
        </ContextTrigger>
        <ContextContent>
          <ContextItem onSelect={() => goTo({ kind: 'folder', id: folder.id, dir: null })}>{tx('Show documents')}</ContextItem>
          <ContextItem
            onSelect={() =>
              void api('folders:refresh', folder.id)
                .then(() => toast.info(tx('Refreshing “{name}”…', { name: folder.name })))
                .catch((e: Error) => toast.error(e.message))
            }
          >
            {tx('Refresh folder')}
          </ContextItem>
          <ContextItem onSelect={() => void api('folders:open', folder.id).catch((e: Error) => toast.error(e.message))}>
            {tx('Open in Explorer')}
          </ContextItem>
          <ContextItem disabled={folder.missing} onSelect={() => void setFolderSidecar(folder, !folder.sidecar)}>
            {folder.sidecar ? tx('Stop saving tags next to files') : tx('Save tags next to files…')}
          </ContextItem>
          <ContextSeparator />
          <ContextItem danger onSelect={() => removeFolder(folder.id, folder.name)}>
            {tx('Remove from Shelf…')}
          </ContextItem>
        </ContextContent>
      </ContextMenu>
      {open && !collapsed && <div className="space-y-px">{tree.map((n) => renderNode(n, 1))}</div>}
    </div>
  )
}
