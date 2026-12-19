import { useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import { Keyboard, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/misc'
import { useApp } from '@/stores/app'
import { bindingsFor, formatShortcut, hasShortcutConflict, SHORTCUT_ACTIONS, shortcutFromEvent, validShortcut, type ShortcutAction, type ShortcutOverrides } from '@shared/shortcuts'
import { t as tx } from '@shared/i18n'

function shortcutName(action: ShortcutAction): string {
  const names: Record<ShortcutAction, string> = {
    find: tx('Search or find in document'),
    search: tx('Search inside documents'),
    palette: tx('Command palette'),
    openFiles: tx('Open documents'),
    addFolder: tx('Add folder'),
    nextTab: tx('Next tab'),
    previousTab: tx('Previous tab'),
    tab1: tx('Switch to tab {number}', { number: 1 }),
    tab2: tx('Switch to tab {number}', { number: 2 }),
    tab3: tx('Switch to tab {number}', { number: 3 }),
    tab4: tx('Switch to tab {number}', { number: 4 }),
    tab5: tx('Switch to tab {number}', { number: 5 }),
    tab6: tx('Switch to tab {number}', { number: 6 }),
    tab7: tx('Switch to tab {number}', { number: 7 }),
    tab8: tx('Switch to tab {number}', { number: 8 }),
    lastTab: tx('Switch to last tab'),
    closeTab: tx('Close tab'),
    reopenTab: tx('Reopen closed tab'),
    favorite: tx('Toggle favorite'),
    bookmark: tx('Add bookmark'),
    selectAll: tx('Select all'),
    zoomIn: tx('Zoom in'),
    zoomOut: tx('Zoom out'),
    resetZoom: tx('Reset zoom'),
    previousPage: tx('Previous page'),
    nextPage: tx('Next page'),
    firstPage: tx('First page'),
    lastPage: tx('Last page'),
    splitView: tx('Toggle split view'),
    fullscreen: tx('Toggle full screen'),
    settings: tx('Settings')
  }
  return names[action]
}

export function ShortcutSettings() {
  const shortcuts = useApp((s) => s.settings.shortcuts)
  const update = useApp((s) => s.updateSettings)
  const [editing, setEditing] = useState<ShortcutAction | null>(null)
  const [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)

  const edit = (action: ShortcutAction | null): void => {
    setEditing(action)
    setError('')
  }

  const save = (action: ShortcutAction, value: string | null | undefined): void => {
    const next: ShortcutOverrides = { ...shortcuts }
    if (value === undefined) delete next[action]
    else next[action] = value
    if (hasShortcutConflict(next)) {
      const owner = SHORTCUT_ACTIONS.find((id) => id !== action && bindingsFor(next, id).some((key) => bindingsFor(next, action).includes(key)))
      if (owner) setError(tx('This shortcut is already assigned to {action}.', { action: shortcutName(owner) }))
      return
    }
    void update({ shortcuts: next })
    edit(null)
  }

  return (
    <>
      <div className="flex justify-end border-b border-line py-3">
        <Button size="sm" disabled={!Object.keys(shortcuts).length} onClick={() => void update({ shortcuts: {} })}>
          <RotateCcw size={14} /> {tx('Reset all shortcuts')}
        </Button>
      </div>
      <Dialog.Root open={editing !== null} onOpenChange={(open) => { if (!open) edit(null) }}>
        <ul className="divide-y divide-line">
          {SHORTCUT_ACTIONS.map((action) => {
            const label = shortcutName(action)
            const keys = bindingsFor(shortcuts, action)
            return (
              <li key={action} className="flex items-center justify-between gap-3 py-2">
                <span className="text-[13px] text-fg">{label}</span>
                <Button size="sm" variant="ghost" aria-label={tx('Change shortcut for {action}', { action: label })} onClick={(event) => { trigger.current = event.currentTarget; edit(action) }}>
                  {keys.length ? keys.map((key) => <Kbd key={key}>{formatShortcut(key)}</Kbd>) : tx('Unassigned')}
                  <Keyboard size={14} />
                </Button>
              </li>
            )
          })}
        </ul>
        <Dialog.Portal>
          <Dialog.Overlay data-shelf="overlay" className="fixed inset-0 z-50 bg-black/40" />
          {editing && (
            <Dialog.Content
              data-shelf="dialog"
              data-shortcut-dialog
              className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-elevated p-5 shadow-pop"
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                trigger.current?.focus()
              }}
            >
              <Dialog.Title className="font-display text-base font-semibold text-fg">{shortcutName(editing)}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted">{tx('Press the keys you want to use, or press Esc to cancel.')}</Dialog.Description>
              <input
                readOnly
                aria-label={tx('New shortcut')}
                placeholder={tx('Press a shortcut')}
                className="mt-4 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
                onKeyDown={(event) => {
                  if (event.key === 'Escape' || (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey)) return
                  event.preventDefault()
                  event.stopPropagation()
                  const binding = shortcutFromEvent(event.nativeEvent)
                  if (!binding) return
                  if (!validShortcut(editing, binding)) {
                    setError(tx('Use Ctrl or Alt with another key, or choose a function key.'))
                    return
                  }
                  save(editing, binding)
                }}
              />
              {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button size="sm" onClick={() => save(editing, null)}>{tx('Clear shortcut')}</Button>
                <Button size="sm" onClick={() => save(editing, undefined)}>{tx('Reset to default')}</Button>
                <Dialog.Close asChild><Button size="sm" variant="ghost">{tx('Cancel')}</Button></Dialog.Close>
              </div>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
