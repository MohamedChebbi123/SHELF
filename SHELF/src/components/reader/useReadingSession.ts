import { useEffect, useMemo, useRef } from 'react'
import { isFocusedReader } from '@/lib/readerBus'
import type { DocType } from '@shared/types'

const TICK_MS = 5_000
/** Without any interaction for this long, time stops counting. */
const IDLE_MS = 90_000
/** A gap this long ends the session; reading again starts a new one. */
const SESSION_GAP_MS = 5 * 60_000
/** Sessions shorter than this are not recorded (opening a document is not reading it). */
const MIN_SESSION_MS = 10_000
/** A page counts as read after this much active time on it. */
const PAGE_DWELL_MS = 10_000
const FLUSH_EVERY_MS = 30_000

const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

interface SessionState {
  key: string
  startedAt: number | null
  endedAt: number
  activeMs: number
  startPercent: number | null
  dwell: Map<number, number>
  lastFlush: number
}

/**
 * Tracks *active* reading: time only accumulates while the window is visible and focused and the
 * reader saw input recently. Sessions are persisted incrementally so a crash loses at most ~30 s.
 */
export function useReadingSession(documentId: number, docType: DocType, tabId: string, getPercent: () => number | null) {
  const state = useRef<SessionState | null>(null)
  const lastActivity = useRef(Date.now())
  const lastTick = useRef(Date.now())
  const page = useRef<number | null>(null)
  const percentFn = useRef(getPercent)
  percentFn.current = getPercent

  useEffect(() => {
    const fresh = (): SessionState => ({ key: newKey(), startedAt: null, endedAt: Date.now(), activeMs: 0, startPercent: null, dwell: new Map(), lastFlush: Date.now() })
    state.current = fresh()
    lastActivity.current = Date.now()
    lastTick.current = Date.now()

    const flush = (): void => {
      const s = state.current
      if (!s || s.startedAt === null || s.activeMs < MIN_SESSION_MS) return
      const pagesRead = [...s.dwell.values()].filter((ms) => ms >= PAGE_DWELL_MS).length
      window.shelf.send('stats:session', {
        sessionKey: s.key,
        documentId,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        activeMs: Math.round(s.activeMs),
        pagesRead,
        startPercent: s.startPercent,
        endPercent: percentFn.current()
      })
      s.lastFlush = Date.now()
    }

    const tick = (): void => {
      const now = Date.now()
      const elapsed = Math.min(TICK_MS * 1.5, now - lastTick.current)
      lastTick.current = now
      const s = state.current!
      // With two documents side by side, only the focused one is being read.
      const active = document.visibilityState === 'visible' && document.hasFocus() && isFocusedReader(tabId) && now - lastActivity.current < IDLE_MS
      if (!active) {
        if (s.startedAt !== null && now - s.endedAt > SESSION_GAP_MS) {
          flush()
          state.current = fresh()
        }
        return
      }
      if (s.startedAt === null) {
        s.startedAt = now - elapsed
        s.startPercent = percentFn.current()
      }
      s.activeMs += elapsed
      s.endedAt = now
      if (page.current !== null) s.dwell.set(page.current, (s.dwell.get(page.current) ?? 0) + elapsed)
      if (now - s.lastFlush > FLUSH_EVERY_MS) flush()
    }

    const onActivity = (): void => {
      lastActivity.current = Date.now()
    }
    const timer = setInterval(tick, TICK_MS)
    const opts = { capture: true, passive: true } as const
    window.addEventListener('keydown', onActivity, opts)
    window.addEventListener('mousemove', onActivity, opts)
    window.addEventListener('wheel', onActivity, opts)
    window.addEventListener('scroll', onActivity, opts)
    window.addEventListener('mousedown', onActivity, opts)
    window.addEventListener('pagehide', flush)
    return () => {
      clearInterval(timer)
      tick()
      flush()
      window.removeEventListener('keydown', onActivity, opts)
      window.removeEventListener('mousemove', onActivity, opts)
      window.removeEventListener('wheel', onActivity, opts)
      window.removeEventListener('scroll', onActivity, opts)
      window.removeEventListener('mousedown', onActivity, opts)
      window.removeEventListener('pagehide', flush)
    }
  }, [documentId, docType, tabId])

  return useMemo(
    () => ({
      /** Report user interaction that does not reach the window (e.g. inside an EPUB iframe). */
      activity: () => {
        lastActivity.current = Date.now()
      },
      /** Report the page currently being read (PDF pages). */
      setPage: (p: number | null) => {
        page.current = p
      }
    }),
    []
  )
}
