import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileUp, History, Wand2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppearance } from '@/stores/appearance'
import { toast, useUi } from '@/stores/ui'
import { validateCss } from '@/themes/engine/css-guard'
import { Button } from '@/components/ui/button'
import { Kbd, Switch } from '@/components/ui/misc'
import { t as tx } from '@shared/i18n'

const EXAMPLE = `/* Shelf custom CSS — tokens and data-shelf hooks are documented on the right. */
:root {
  --shelf-accent: #65c7ff;
  --shelf-radius: 14px;
}

[data-shelf="document-card"]:hover [data-shelf="cover"] {
  transform: translateY(-2px);
  transition: transform 0.15s;
}

[data-shelf="page-title"] {
  letter-spacing: -0.02em;
}
`

type Tok = { t: string; c: string }

/** Small CSS tokenizer for highlighting (React elements only — never innerHTML). */
function highlight(src: string): Tok[] {
  const out: Tok[] = []
  const stack: Array<'group' | 'block'> = []
  let mode: 'selector' | 'prop' | 'value' = 'selector'
  let prelude = ''
  let i = 0
  const push = (t: string, c: string): void => {
    out.push({ t, c })
  }
  while (i < src.length) {
    const ch = src[i]
    const rest = src.slice(i)
    let m: RegExpMatchArray | null
    if ((m = rest.match(/^\/\*[\s\S]*?(\*\/|$)/))) {
      push(m[0], 'text-subtle italic')
    } else if ((m = rest.match(/^("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)/))) {
      push(m[0], 'text-[#d19a66]')
    } else if (ch === '{') {
      const isGroup = /^\s*@(media|supports|container|layer)\b/i.test(prelude)
      stack.push(isGroup ? 'group' : 'block')
      mode = isGroup ? 'selector' : 'prop'
      prelude = ''
      push(ch, 'text-muted')
    } else if (ch === '}') {
      stack.pop()
      mode = stack[stack.length - 1] === 'block' ? 'prop' : 'selector'
      prelude = ''
      push(ch, 'text-muted')
    } else if (ch === ':' && mode === 'prop') {
      mode = 'value'
      push(ch, 'text-muted')
    } else if (ch === ';') {
      if (mode === 'value') mode = 'prop'
      prelude = ''
      push(ch, 'text-muted')
    } else if ((m = rest.match(/^@[\w-]+/))) {
      prelude += m[0]
      push(m[0], 'text-[#c678dd]')
    } else if (mode === 'value' && (m = rest.match(/^#[0-9a-fA-F]{3,8}\b/))) {
      push(m[0], 'text-[#56b6c2]')
    } else if (mode === 'value' && (m = rest.match(/^-?\d*\.?\d+(px|em|rem|%|ms|s|deg|vh|vw|fr|x)?/))) {
      push(m[0], 'text-[#d19a66]')
    } else if ((m = rest.match(/^[\w-]+/))) {
      if (mode === 'selector') prelude += m[0]
      push(m[0], mode === 'prop' ? (m[0].startsWith('--') ? 'text-[#e5c07b]' : 'text-[#61afef]') : mode === 'value' ? 'text-[#98c379]' : 'text-[#e06c75]')
    } else {
      if (mode === 'selector') prelude += ch
      push(ch, mode === 'selector' ? 'text-[#e06c75]' : 'text-fg')
    }
    i += out[out.length - 1].t.length
  }
  return out
}

export function CssEditor() {
  const css = useAppearance((s) => s.state.customCss)
  const safeMode = useAppearance((s) => s.safeMode)
  const [draft, setDraft] = useState(css.css)
  const [live, setLive] = useState(true)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const preRef = useRef<HTMLPreElement>(null)
  const gutterRef = useRef<HTMLDivElement>(null)
  const report = useMemo(() => validateCss(draft), [draft])
  const tokens = useMemo(() => highlight(draft), [draft])
  const lines = draft.split('\n').length
  const dirty = draft !== css.css

  // Live preview: apply valid drafts shortly after typing stops.
  useEffect(() => {
    if (!live || !dirty || !report.ok) return
    const t = setTimeout(() => useAppearance.getState().setCustomCss({ css: draft }), 450)
    return () => clearTimeout(t)
  }, [draft, live, dirty, report.ok])

  const save = (): void => {
    if (!report.ok) {
      toast.error(tx('Fix the errors before saving.'))
      return
    }
    useAppearance.getState().setCustomCss({ css: draft, enabled: true })
    toast.success(tx('Custom CSS saved and enabled.'))
  }

  const jumpTo = (line: number): void => {
    const el = areaRef.current
    if (!el) return
    const idx = draft.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0)
    el.focus()
    el.setSelectionRange(idx, idx)
    el.scrollTop = Math.max(0, (line - 4) * 19)
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_280px]">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="mr-2 flex items-center gap-2 text-[13px] text-fg">
            <Switch checked={css.enabled} onCheckedChange={(enabled) => useAppearance.getState().setCustomCss({ enabled })} />
            Custom CSS {css.enabled ? 'enabled' : 'disabled'}
          </label>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="accent-[var(--shelf-accent)]" />
            {tx('Live preview')}
          </label>
          <div className="flex-1" />
          <Button size="sm" variant="ghost" onClick={() => setDraft(draft.trim() ? `${draft}\n\n${EXAMPLE}` : EXAMPLE)}>
            <Wand2 size={13} /> {tx('Example')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void api('appearance:importFile', 'css')
                .then((t) => t !== null && setDraft(t))
                .catch((e) => toast.error(errorMessage(e)))
            }
          >
            <FileUp size={13} /> {tx('Import')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void api('appearance:exportFile', 'css', 'shelf-custom.css', draft)
                .then((ok) => ok && toast.success(tx('CSS exported.')))
                .catch((e) => toast.error(errorMessage(e)))
            }
          >
            <Download size={13} /> {tx('Export')}
          </Button>
          <Button size="sm" variant="ghost" disabled={!css.lastGood || css.lastGood === draft} onClick={() => setDraft(css.lastGood)} title={tx('Restore the last stylesheet that worked')}>
            <History size={13} /> {tx('Last working')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              useUi.getState().askConfirm({
                title: tx('Clear custom CSS?'),
                message: tx('Your stylesheet is removed and custom CSS is disabled.'),
                confirmLabel: tx('Clear'),
                danger: true,
                onConfirm: () => {
                  setDraft('')
                  useAppearance.getState().setCustomCss({ css: '', lastGood: '', enabled: false })
                }
              })
            }
          >
            {tx('Reset')}
          </Button>
          <Button size="sm" variant="primary" disabled={!dirty && css.enabled} onClick={save}>
            {tx('Save')}
          </Button>
        </div>
        {safeMode && <p className="mb-2 rounded-md bg-warning/15 px-3 py-2 text-xs text-fg">{tx('Safe mode is on: custom CSS is not applied until Shelf restarts normally.')}</p>}
        <div className="relative flex h-[420px] overflow-hidden rounded-lg border border-line bg-[#14161a] font-mono text-[12.5px] leading-[19px] text-[#d7dae0]">
          <div ref={gutterRef} className="w-10 shrink-0 select-none overflow-hidden border-r border-white/5 py-2.5 pr-2 text-right text-[#5c6370]" aria-hidden>
            {Array.from({ length: lines }, (_, i) => (
              <div key={i} className={cn(report.errors.some((e) => e.line === i + 1) && 'text-[#e06c75]')}>
                {i + 1}
              </div>
            ))}
          </div>
          <div className="relative min-w-0 flex-1">
            <pre ref={preRef} aria-hidden className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre px-3 py-2.5">
              {tokens.map((t, i) => (
                <span key={i} className={t.c}>
                  {t.t}
                </span>
              ))}
              {'\n'}
            </pre>
            <textarea
              ref={areaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onScroll={(e) => {
                const el = e.currentTarget
                if (preRef.current) {
                  preRef.current.scrollTop = el.scrollTop
                  preRef.current.scrollLeft = el.scrollLeft
                }
                if (gutterRef.current) gutterRef.current.scrollTop = el.scrollTop
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  e.preventDefault()
                  const el = e.currentTarget
                  const { selectionStart: a, selectionEnd: b } = el
                  const next = draft.slice(0, a) + '  ' + draft.slice(b)
                  setDraft(next)
                  requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2))
                }
                if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  save()
                }
              }}
              spellCheck={false}
              wrap="off"
              aria-label={tx('Custom CSS')}
              placeholder={tx('/* Write CSS to customize Shelf. Click “Example” to start. */')}
              className="absolute inset-0 resize-none overflow-auto whitespace-pre bg-transparent px-3 py-2.5 text-transparent caret-[#e5c07b] outline-none placeholder:text-[#5c6370] selection:bg-[#3e4451] selection:text-transparent"
            />
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2 text-xs">
          {report.ok ? (
            <span className="flex items-center gap-1.5 text-success">
              <CheckCircle2 size={14} /> Valid · {report.rules} rule{report.rules === 1 ? '' : 's'}
              {dirty ? (live ? tx(' · previewing live') : tx(' · unsaved')) : css.enabled ? tx(' · applied') : ''}
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-danger">
              <AlertTriangle size={14} /> {tx('{count} error(s) — not applied', { count: report.errors.length })}
            </span>
          )}
          <span className="ml-auto text-subtle">
            {tx('Interface broken? Press')} <Kbd>{tx('Ctrl Alt Shift R')}</Kbd> {tx('to disable custom CSS.')}
          </span>
        </div>
        {(report.errors.length > 0 || report.warnings.length > 0) && (
          <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-line bg-surface p-1.5 text-xs" aria-label={tx('Problems')}>
            {report.errors.map((p, i) => (
              <Problem key={`e${i}`} kind="error" line={p.line} onClick={() => jumpTo(p.line)}>
                {p.message}
              </Problem>
            ))}
            {report.warnings.map((p, i) => (
              <Problem key={`w${i}`} kind="warning" line={p.line} onClick={() => jumpTo(p.line)}>
                {p.message}
              </Problem>
            ))}
          </ul>
        )}
      </div>
      <aside className="text-xs leading-relaxed text-muted">
        <h3 className="mb-1 text-[13px] font-semibold text-fg">{tx('Tokens')}</h3>
        <p className="mb-2">{tx('Override any design token on {selector}, for example:', { selector: ':root' })}</p>
        <code className="mb-3 block rounded bg-surface-2 p-2 font-mono text-[11px] text-fg">
          --shelf-accent, --shelf-background, --shelf-surface, --shelf-card, --shelf-text, --shelf-radius, --shelf-font-interface, --shelf-shadow
        </code>
        <h3 className="mb-1 text-[13px] font-semibold text-fg">{tx('Hooks')}</h3>
        <p className="mb-1">{tx('Target components with stable attributes:')}</p>
        <code className="mb-3 block rounded bg-surface-2 p-2 font-mono text-[11px] leading-5 text-fg">
          [data-shelf="sidebar"] · "nav-item" · "titlebar" · "tab" · "page-title" · "document-card" · "cover" · "button" · "input" · "menu" · "panel" · "reader-toolbar"
        </code>
        <h3 className="mb-1 text-[13px] font-semibold text-fg">{tx('Safety')}</h3>
        <p>
          {tx(
            'No @import, url(), external fonts, scripts or escapes. Dialogs and recovery controls can’t be hidden. If a stylesheet makes the interface unusable, Shelf restores the last working one automatically. Start Shelf with --safe-mode to skip custom styling entirely.'
          )}
        </p>
      </aside>
    </div>
  )
}

function Problem({ kind, line, onClick, children }: { kind: 'error' | 'warning'; line: number; onClick: () => void; children: ReactNode }) {
  return (
    <li>
      <button onClick={onClick} className="flex w-full gap-2 rounded px-1.5 py-1 text-left hover:bg-hover">
        <AlertTriangle size={13} className={cn('mt-px shrink-0', kind === 'error' ? 'text-danger' : 'text-warning')} />
        <span className="w-14 shrink-0 tabular-nums text-subtle">Line {line}</span>
        <span className="text-fg">{children}</span>
      </button>
    </li>
  )
}
