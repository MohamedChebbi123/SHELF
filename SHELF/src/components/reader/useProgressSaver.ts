import { useCallback, useEffect, useRef } from 'react'
import { useApp } from '@/stores/app'

interface Progress {
  page: number | null
  scroll: number
  percent: number
  location?: string | null
}

/** Debounced reading-progress persistence; flushes on tab switch, unmount and window close. */
export function useProgressSaver(documentId: number): (p: Progress) => void {
  const pending = useRef<Progress | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const p = pending.current
    pending.current = null
    if (!p || !useApp.getState().settings.rememberPosition) return
    window.shelf.send('progress:save', {
      documentId,
      page: p.page,
      scroll: Math.min(1, Math.max(0, p.scroll)),
      percent: Math.min(1, Math.max(0, p.percent)),
      location: p.location ?? null
    })
  }, [documentId])

  useEffect(() => {
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', flush)
      flush()
    }
  }, [flush])

  return useCallback(
    (p: Progress) => {
      pending.current = p
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(flush, 700)
    },
    [flush]
  )
}
