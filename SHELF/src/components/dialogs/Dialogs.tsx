import { useEffect, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { addToCollection, newCollection, newTag } from '@/lib/actions'
import { cn, plural } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useUi, toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DetailsDialog } from './DetailsDialog'
import { BulkMetadataDialog } from './BulkMetadataDialog'
import { t as tx } from '@shared/i18n'

export function Dialogs() {
  return (
    <>
      <PromptDialog />
      <ConfirmDialog />
      <DetailsDialog />
      <TagsDialog />
      <CollectionsDialog />
      <BulkMetadataDialog />
    </>
  )
}

function PromptDialog() {
  const req = useUi((s) => s.prompt)
  const close = (): void => useUi.getState().askPrompt(null)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setValue(req?.initial ?? '')
    setError(null)
  }, [req])

  const submit = async (): Promise<void> => {
    if (!req || !value.trim()) return
    setBusy(true)
    try {
      await req.onSubmit(value.trim())
      close()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={Boolean(req)}
      onOpenChange={(o) => !o && close()}
      title={req?.title ?? ''}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {tx('Cancel')}
          </Button>
          <Button variant="primary" disabled={!value.trim() || busy} onClick={() => void submit()}>
            {req?.confirmLabel ?? tx('Save')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {req?.label && <label className="mb-1.5 block text-xs font-medium text-muted">{req.label}</label>}
        <Input
          autoFocus
          value={value}
          maxLength={120}
          placeholder={req?.placeholder}
          onChange={(e) => {
            setValue(e.target.value)
            setError(null)
          }}
          onFocus={(e) => e.currentTarget.select()}
        />
        {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      </form>
    </Dialog>
  )
}

function ConfirmDialog() {
  const req = useUi((s) => s.confirm)
  const close = (): void => useUi.getState().askConfirm(null)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog
      open={Boolean(req)}
      onOpenChange={(o) => !o && close()}
      title={req?.title ?? ''}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {tx('Cancel')}
          </Button>
          <Button
            autoFocus
            variant={req?.danger ? 'danger' : 'primary'}
            disabled={busy}
            onClick={async () => {
              if (!req) return
              setBusy(true)
              try {
                await req.onConfirm()
                close()
              } catch (e) {
                toast.error(errorMessage(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            {req?.confirmLabel ?? tx('Confirm')}
          </Button>
        </>
      }
    >
      <p className="whitespace-pre-line text-[13px] leading-relaxed text-muted">{req?.message}</p>
    </Dialog>
  )
}

function TagsDialog() {
  const ids = useUi((s) => s.tagDocIds)
  const tags = useApp((s) => s.tags)
  const docs = useLibrary((s) => s.docs)
  const close = (): void => useUi.getState().showTags(null)
  const selected = docs.filter((d) => ids?.includes(d.id))
  const stateOf = (tagId: number): 'all' | 'some' | 'none' => {
    const n = selected.filter((d) => d.tagIds.includes(tagId)).length
    return n === 0 ? 'none' : n === selected.length ? 'all' : 'some'
  }
  return (
    <Dialog
      open={Boolean(ids)}
      onOpenChange={(o) => !o && close()}
      title={tx('Tags')}
      description={ids ? tx('Applies to {count}', { count: plural(ids.length, 'document') }) : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={() => ids && newTag(ids)}>
            <Plus size={14} /> {tx('New tag')}
          </Button>
          <div className="flex-1" />
          <Button variant="primary" onClick={close}>
            {tx('Done')}
          </Button>
        </>
      }
    >
      {tags.length === 0 ? (
        <p className="text-[13px] text-muted">{tx('You don’t have any tags yet. Create one to start organizing.')}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => {
            const st = stateOf(t.id)
            return (
              <button
                key={t.id}
                onClick={() => ids && void api('tags:assign', ids, t.id, st !== 'all').catch((e: Error) => toast.error(e.message))}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] transition-colors',
                  st === 'all' ? 'border-accent/60 bg-accent-soft text-fg' : st === 'some' ? 'border-line-strong bg-surface-2 text-fg' : 'border-line text-muted hover:border-line-strong hover:text-fg'
                )}
              >
                <span className="size-2 rounded-full" style={{ background: t.color ?? 'var(--fg-subtle)' }} />
                {t.name}
                {st === 'all' && <Check size={12} className="text-accent" />}
                {st === 'some' && <span className="text-2xs text-subtle">{tx('some')}</span>}
              </button>
            )
          })}
        </div>
      )}
    </Dialog>
  )
}

function CollectionsDialog() {
  const ids = useUi((s) => s.collectionDocIds)
  const collections = useApp((s) => s.collections)
  const close = (): void => useUi.getState().showCollections(null)
  return (
    <Dialog
      open={Boolean(ids)}
      onOpenChange={(o) => !o && close()}
      title={tx('Add to collection')}
      description={ids ? tx('{count} · files are not moved', { count: plural(ids.length, 'document') }) : undefined}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              if (ids) newCollection(ids)
              close()
            }}
          >
            <Plus size={14} /> {tx('New collection')}
          </Button>
          <div className="flex-1" />
          <Button onClick={close}>{tx('Cancel')}</Button>
        </>
      }
    >
      {collections.length === 0 ? (
        <p className="text-[13px] text-muted">{tx('No collections yet — create one to group documents without moving them.')}</p>
      ) : (
        <div className="-mx-2 max-h-72 overflow-y-auto">
          {collections.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                if (ids) void addToCollection(c.id, ids)
                close()
              }}
              className="flex h-9 w-full items-center justify-between rounded-md px-2 text-left text-[13px] text-fg hover:bg-hover"
            >
              {c.name}
              <span className="text-xs text-subtle">{plural(c.count, 'document')}</span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  )
}

// Re-exported for the settings page.
export { errorMessage }
