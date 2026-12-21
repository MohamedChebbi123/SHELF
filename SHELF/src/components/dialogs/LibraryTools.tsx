import { useEffect, useState } from 'react'
import { api, errorMessage } from '@/lib/api'
import { useLibrary } from '@/stores/library'
import { useTabs } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import type { DuplicateFile, StudySession } from '@shared/types'
import { t as tx } from '@shared/i18n'

const close = () => useUi.getState().showLibraryTool(null)

export function LibraryTools() {
  const tool = useUi((state) => state.libraryTool)
  if (tool === 'study') return <StudySessions />
  if (tool === 'duplicates') return <Duplicates />
  return null
}

function StudySessions() {
  const [sessions, setSessions] = useState<StudySession[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(true)
  const hasTabs = useTabs((state) => state.tabs.length > 0)

  useEffect(() => {
    void api('study:list').then(setSessions).catch((error) => toast.error(errorMessage(error))).finally(() => setBusy(false))
  }, [])

  async function save() {
    const { tabs, activeId, lastId, split } = useTabs.getState()
    setBusy(true)
    try {
      const session = await api('study:save', name.trim(), { tabs, activeTabId: activeId ?? lastId, split })
      setSessions((previous) => [...previous, session])
      setName('')
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function open(session: StudySession) {
    setBusy(true)
    try {
      const docs = await api('docs:get', session.layout.tabs.map((tab) => tab.docId))
      const ids = new Set(docs.map((doc) => doc.id))
      const tabs = session.layout.tabs.filter((tab) => ids.has(tab.docId))
      if (!tabs.length) {
        toast.error(tx('No documents from this session are in the library.'))
        return
      }
      await useLibrary.getState().ensureDocs([...ids])
      useTabs.getState().restore({
        ...session.layout,
        tabs,
        activeTabId: tabs.find((tab) => tab.id === session.layout.activeTabId)?.id ?? tabs[0].id
      })
      close()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  function forget(session: StudySession) {
    setBusy(true)
    void api('study:delete', session.id)
      .then(() => setSessions((previous) => previous.filter((item) => item.id !== session.id)))
      .catch((error) => toast.error(errorMessage(error))).finally(() => setBusy(false))
  }

  return <Dialog open onOpenChange={(visible) => { if (!visible) close() }} title={tx('Study sessions')}
    description={tx('Save your open tabs and split layout. Opening a session replaces the current tabs.')}>
    <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (!busy && hasTabs && name.trim()) void save() }}>
      <input className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-sm" aria-label={tx('Session name')}
        maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
      <Button variant="primary" type="submit" disabled={busy || !hasTabs || !name.trim()}>{tx('Save')}</Button>
    </form>
    <ul className="mt-3 max-h-[45vh] divide-y divide-line overflow-auto">
      {sessions.map((session) => <li key={session.id} className="flex items-center gap-2 py-2">
        <span className="min-w-0 flex-1 break-words text-sm">{session.name}</span>
        <Button size="sm" disabled={busy} onClick={() => void open(session)}>{tx('Open')}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => forget(session)}>{tx('Delete')}</Button>
      </li>)}
    </ul>
  </Dialog>
}

function Duplicates() {
  const [groups, setGroups] = useState<DuplicateFile[][] | null>(null)
  const [hidden, setHidden] = useState<DuplicateFile[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState(new Set<number>())

  useEffect(() => {
    let active = true
    void Promise.all([api('docs:duplicates'), api('docs:hiddenDuplicates')])
      .then(([result, copies]) => { if (active) { setGroups(result); setHidden(copies) } })
      .catch((cause) => { if (active) setError(errorMessage(cause)) })
    return () => { active = false }
  }, [revision])

  async function update(ids: number[], hide: boolean) {
    setBusy(true)
    setError('')
    try {
      await api('docs:setDuplicatesHidden', ids, hide)
      if (hide) ids.forEach((id) => useTabs.getState().closeDoc(id))
      setSelected(new Set())
      setGroups(null)
      setRevision((value) => value + 1)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function toggle(id: number) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const keepingCopy = groups?.every((group) => group.some((file) => !selected.has(file.id)))
  return <Dialog open onOpenChange={(visible) => { if (!visible) close() }} title={tx('Duplicate finder')}
    className="w-[680px]" description={tx('Choose copies to hide. Keep at least one copy in each group.')}
    footer={<Button disabled={busy || !selected.size || !keepingCopy} onClick={() => void update([...selected], true)}>
      {tx('Hide selected copies')}
    </Button>}>
    {error && <p role="alert">{error}</p>}
    <div className="max-h-[50vh] space-y-3 overflow-auto">
    {!groups ? (!error && <p role="status">{tx('Comparing files…')}</p>)
      : !groups.length ? <p role="status">{tx('No duplicate files found.')}</p>
        : <>
          {groups.map((group) => <fieldset key={group[0].id} className="space-y-1 rounded-md border border-line p-2">
            <legend className="px-1 text-xs text-subtle">{tx('Matching copies')}</legend>
            {group.map((file) => <label key={file.id} className="flex items-start gap-2 break-all text-sm">
              <input type="checkbox" checked={selected.has(file.id)} onChange={() => toggle(file.id)} />
              {file.path}
            </label>)}
          </fieldset>)}
        </>}
      {hidden.length > 0 && <ul className="space-y-2 border-t border-line pt-2">
        {hidden.map((file) => <li key={file.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 break-all text-sm">{file.path}</span>
          <Button size="sm" disabled={busy || !groups} onClick={() => void update([file.id], false)}>{tx('Show in library')}</Button>
        </li>)}
      </ul>}
    </div>
  </Dialog>
}
