// Applies the active appearance to the document: tokens on :root, root attributes, window chrome colors,
// interface scale, backdrop and (validated) custom CSS. Runs outside React rendering for instant switching.
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { useApp } from '@/stores/app'
import { useAppearance } from '@/stores/appearance'
import { toast } from '@/stores/ui'
import { backdropVars } from './backgrounds'
import { parseColor } from './contrast'
import { validateCss } from './css-guard'
import { cssVarsFor, DENSITY, presetFor, resolveTokens, rootAttributes } from './resolve'
import type { ThemePreset, TokenSet } from './types'

let appliedKeys = new Set<string>()

function applyVars(vars: Record<string, string>): void {
  const style = document.documentElement.style
  for (const k of appliedKeys) if (!(k in vars)) style.removeProperty(k)
  for (const [k, v] of Object.entries(vars)) style.setProperty(k, v)
  appliedKeys = new Set(Object.keys(vars))
}

const toHex = (c: string, fallback: string): string => {
  const p = parseColor(c)
  return p ? `#${p.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}` : fallback
}

/** True when the main interface is visible and reachable (used to reject harmful custom CSS). */
export function interfaceHealthy(): boolean {
  const app = document.querySelector<HTMLElement>('[data-shelf="app"]')
  const main = document.querySelector<HTMLElement>('main')
  if (!app || !main) return true
  for (const el of [app, main]) {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.3 || r.width < 200 || r.height < 120) return false
  }
  const r = main.getBoundingClientRect()
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 200))
  if (hit && !main.contains(hit) && !hit.closest('[role="dialog"],[data-radix-popper-content-wrapper]')) return false
  const bodyColor = getComputedStyle(document.body).color
  return bodyColor !== getComputedStyle(document.body).backgroundColor
}

export function currentPreset(): { preset: ThemePreset; tokens: TokenSet } {
  const app = useApp.getState().settings
  const ap = useAppearance.getState()
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const preset = presetFor(ap.basePreset(), { theme: app.theme, accent: app.accent, systemDark })
  return { preset, tokens: resolveTokens(preset, ap.overrides()) }
}

export function useAppearanceRuntime(): void {
  const settings = useApp((s) => s.settings)
  const ap = useAppearance()
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = (): void => setSystemDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const base = ap.basePreset()
  const overrides = ap.overrides()
  const preset = presetFor(base, { theme: settings.theme, accent: settings.accent, systemDark })
  const tokens = resolveTokens(preset, overrides)
  const varsKey = JSON.stringify([preset.id, preset.mode, tokens, ap.state.background, ap.safeMode])

  // Tokens, attributes, backdrop.
  useEffect(() => {
    const vars = { ...cssVarsFor(preset, tokens), ...backdropVars(ap.safeMode ? { ...ap.state.background, kind: 'theme' } : ap.state.background) }
    applyVars(vars)
    const root = document.documentElement
    for (const [k, v] of Object.entries(rootAttributes(preset, tokens))) root.setAttribute(k, v)
    root.classList.toggle('dark', preset.mode === 'dark')
    void api('app:titlebar', {
      color: toHex(String(tokens.titlebar), preset.mode === 'dark' ? '#141416' : '#f7f6f3'),
      symbolColor: toHex(String(tokens.titlebarText), preset.mode === 'dark' ? '#a1a1aa' : '#66666c')
    }).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [varsKey])

  // Interface scale from the base font size (13 px = 100 %).
  const zoom = Math.round((Number(tokens.fontSize) / 13) * 1000) / 1000
  useEffect(() => {
    void api('app:zoom', Math.min(1.4, Math.max(0.7, zoom))).catch(() => undefined)
  }, [zoom])

  // Custom CSS: validated text in a <style> element; reverted automatically if it breaks the interface.
  const css = ap.state.customCss
  useEffect(() => {
    let el = document.getElementById('shelf-custom-css') as HTMLStyleElement | null
    if (!el) {
      el = document.createElement('style')
      el.id = 'shelf-custom-css'
      document.head.appendChild(el)
    }
    if (!css.enabled || ap.safeMode || !css.css.trim()) {
      el.textContent = ''
      return
    }
    const candidate = validateCss(css.css).ok ? css.css : css.lastGood
    el.textContent = candidate
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (interfaceHealthy()) {
          if (candidate !== css.lastGood) useAppearance.getState().setCustomCss({ lastGood: candidate })
          return
        }
        el!.textContent = css.lastGood && css.lastGood !== candidate ? css.lastGood : ''
        toast.error('That custom CSS made the interface unusable, so Shelf restored your previous working stylesheet.')
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [css.css, css.enabled, css.lastGood, ap.safeMode])

  // Recovery shortcut that works even if the interface is unreadable: Ctrl+Alt+Shift+R.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.altKey && e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault()
        useAppearance.getState().recover()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

/** Layout metrics for JS-sized views (virtualized grid/list) derived from the active tokens. */
export function useLayoutMetrics(): { density: number; cardGap: number; spacing: number } {
  const settings = useApp((s) => s.settings)
  useAppearance((s) => s.state)
  useAppearance((s) => s.preview)
  const ap = useAppearance.getState()
  const preset = presetFor(ap.basePreset(), { theme: settings.theme, accent: settings.accent, systemDark: window.matchMedia('(prefers-color-scheme: dark)').matches })
  const t = resolveTokens(preset, ap.overrides())
  return { density: DENSITY[String(t.density)] ?? 1, cardGap: Number(t.cardSpacing) || 20, spacing: Number(t.spacing) || 1 }
}
