import { useCallback, useEffect, useState } from 'react'
import { api, errorMessage } from '@/lib/api'
import { toast } from '@/stores/ui'
import type { Highlight, HighlightColor } from '@shared/types'

/** Loads and mutates the highlights of one document; stays in sync with changes made elsewhere (e.g. the Highlights page). */
export function useHighlights(docId: number) {
  const [highlights, setHighlights] = useState<Highlight[]>([])

  const refresh = useCallback(() => {
    void api('highlights:list', docId)
      .then(setHighlights)
      .catch((e) => toast.error(errorMessage(e)))
  }, [docId])

  useEffect(() => {
    refresh()
    return window.shelf.on('library:changed', ({ scope }) => {
      if (scope.includes('highlights')) refresh()
    })
  }, [refresh])

  const add = useCallback(
    async (h: { page: number | null; location: string; text: string; color: HighlightColor; note?: string }): Promise<Highlight | null> => {
      try {
        const created = await api('highlights:add', { documentId: docId, ...h })
        setHighlights((list) => [...list, created])
        return created
      } catch (e) {
        toast.error(errorMessage(e))
        return null
      }
    },
    [docId]
  )

  const update = useCallback(async (id: number, patch: { color?: HighlightColor; note?: string }) => {
    try {
      const updated = await api('highlights:update', id, patch)
      setHighlights((list) => list.map((h) => (h.id === id ? updated : h)))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }, [])

  const remove = useCallback(async (id: number) => {
    try {
      await api('highlights:remove', id)
      setHighlights((list) => list.filter((h) => h.id !== id))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }, [])

  return { highlights, add, update, remove, refresh }
}
