import { api } from '@/lib/api'
import { TAG_COLORS } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useUi, toast } from '@/stores/ui'
import { ContextItem, ContextSeparator, ContextSub } from '@/components/ui/menu'
import type { Tag } from '@shared/types'

/** Context-menu items for managing a tag (rename, color, delete). */
export function TagMenuItems({ tag }: { tag: Tag }) {
  const reload = (): Promise<void> => useApp.getState().loadTags()
  return (
    <>
      <ContextItem onSelect={() => useLibrary.getState().setSource({ kind: 'tag', id: tag.id })}>Show documents</ContextItem>
      <ContextItem
        onSelect={() =>
          useUi.getState().askPrompt({
            title: 'Rename tag',
            label: 'Name',
            initial: tag.name,
            confirmLabel: 'Rename',
            async onSubmit(name) {
              await api('tags:update', tag.id, { name })
              await reload()
            }
          })
        }
      >
        Rename…
      </ContextItem>
      <ContextSub label="Color">
        <div className="grid grid-cols-4 gap-1.5 p-2">
          {TAG_COLORS.map((c) => (
            <button
              key={c}
              aria-label={`Color ${c}`}
              onClick={() => void api('tags:update', tag.id, { color: c }).then(reload)}
              className="size-6 rounded-full ring-offset-2 ring-offset-[var(--bg-elevated)] hover:ring-2 hover:ring-line-strong"
              style={{ background: c, outline: tag.color === c ? '2px solid var(--fg)' : undefined, outlineOffset: 2 }}
            />
          ))}
        </div>
      </ContextSub>
      <ContextSeparator />
      <ContextItem
        danger
        onSelect={() =>
          useUi.getState().askConfirm({
            title: `Delete tag "${tag.name}"?`,
            message: 'The tag is removed from all documents. The documents themselves are not affected.',
            confirmLabel: 'Delete tag',
            danger: true,
            async onConfirm() {
              try {
                await api('tags:delete', tag.id)
                await reload()
                const lib = useLibrary.getState()
                if (lib.source.kind === 'tag' && lib.source.id === tag.id) lib.setSource({ kind: 'nav', key: 'all' })
              } catch (e) {
                toast.error((e as Error).message)
              }
            }
          })
        }
      >
        Delete tag
      </ContextItem>
    </>
  )
}
