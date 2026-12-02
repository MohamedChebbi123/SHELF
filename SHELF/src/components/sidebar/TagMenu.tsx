import { api } from '@/lib/api'
import { TAG_COLORS } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useUi, toast } from '@/stores/ui'
import { ContextItem, ContextSeparator, ContextSub } from '@/components/ui/menu'
import type { Tag } from '@shared/types'
import { t as tx } from '@shared/i18n'

/** Context-menu items for managing a tag (rename, color, delete). */
export function TagMenuItems({ tag }: { tag: Tag }) {
  const reload = (): Promise<void> => useApp.getState().loadTags()
  return (
    <>
      <ContextItem onSelect={() => useLibrary.getState().setSource({ kind: 'tag', id: tag.id })}>{tx('Show documents')}</ContextItem>
      <ContextItem
        onSelect={() =>
          useUi.getState().askPrompt({
            title: tx('Rename tag'),
            label: tx('Name'),
            initial: tag.name,
            confirmLabel: tx('Rename'),
            async onSubmit(name) {
              await api('tags:update', tag.id, { name })
              await reload()
            }
          })
        }
      >
        {tx('Rename…')}
      </ContextItem>
      <ContextSub label={tx('Color')}>
        <div className="grid grid-cols-4 gap-1.5 p-2">
          {TAG_COLORS.map((c) => (
            <button
              key={c}
              aria-label={tx('Color {value}', { value: c })}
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
            title: tx('Delete tag “{name}”?', { name: tag.name }),
            message: tx('The tag is removed from all documents. The documents themselves are not affected.'),
            confirmLabel: tx('Delete tag'),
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
        {tx('Delete tag')}
      </ContextItem>
    </>
  )
}
