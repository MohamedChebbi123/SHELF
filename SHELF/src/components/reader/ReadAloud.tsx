import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, errorMessage } from '@/lib/api'
import { useUi } from '@/stores/ui'
import { t as tx } from '@shared/i18n'

export function ReadAloud() {
  const target = useUi((state) => state.readAloud)
  return target ? <SpeechControls key={`${target.docId}:${target.page}`} {...target} /> : null
}

function speechChunks(text: string): string[] {
  // Short utterances prevent the system speech engine from dropping long passages.
  return text.trim().match(/.{1,240}(?:\s+|$)|.{1,240}/gu) ?? []
}

function SpeechControls({ docId, page, name }: { docId: number; page: number; name: string }) {
  const engine = window.speechSynthesis
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voiceId, setVoiceId] = useState('')
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [error, setError] = useState('')
  const playback = useRef({ generation: 0 }).current
  const cancelUtterance = useRef<(() => void) | null>(null)
  const currentUtterance = useRef<SpeechSynthesisUtterance | null>(null)

  useEffect(() => {
    const load = () => setVoices(engine?.getVoices().filter((voice) => voice.localService) ?? [])
    load()
    engine?.addEventListener('voiceschanged', load)
    return () => {
      playback.generation++
      cancelUtterance.current?.()
      engine?.cancel()
      engine?.removeEventListener('voiceschanged', load)
    }
  }, [engine, playback])

  function stop() {
    playback.generation++
    cancelUtterance.current?.()
    cancelUtterance.current = null
    engine.cancel()
    currentUtterance.current = null
    setState('idle')
  }

  const voice = voices.find((v) => v.voiceURI === voiceId) ?? voices.find((v) => v.default) ?? voices[0]
  async function play() {
    if (!voice) return
    const token = ++playback.generation
    engine.cancel()
    engine.resume()
    setError('')
    setState('playing')
    let cursor = page
    let spoke = false
    try {
      while (playback.generation === token) {
        const rows = await api('docs:speechText', docId, cursor)
        if (!rows.length) break
        for (const row of rows) {
          for (const chunk of speechChunks(row.text)) {
            if (playback.generation !== token) return
            await new Promise<void>((resolve, reject) => {
              const utterance = new SpeechSynthesisUtterance(chunk)
              currentUtterance.current = utterance
              utterance.voice = voice
              utterance.lang = voice.lang
              cancelUtterance.current = resolve
              utterance.onend = () => resolve()
              utterance.onerror = () => reject(new Error(tx('The selected voice could not read this text.')))
              engine.speak(utterance)
            })
            spoke = true
          }
          cursor = row.page + 1
        }
      }
      if (playback.generation === token && !spoke) setError(tx('No indexed text is available here. Run OCR on scanned pages.'))
    } catch (cause) {
      if (playback.generation === token) setError(errorMessage(cause))
    } finally {
      if (playback.generation === token) {
        cancelUtterance.current = null
        currentUtterance.current = null
        setState('idle')
      }
    }
  }

  return <section aria-label={tx('Read aloud')} className="fixed bottom-6 right-6 z-40 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-line bg-elevated p-3 shadow-pop">
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-sm font-medium">{tx('Read aloud')}</p>
        <p className="truncate text-xs text-subtle">{name}</p>
      </div>
      <Button variant="ghost" size="icon-sm" aria-label={tx('Close')} onClick={() => useUi.getState().showReadAloud(null)}><X size={15} /></Button>
    </div>
    {!voices.length ? <p className="mt-2 text-sm text-subtle">{tx('No offline system voices are available.')}</p> : <>
      <label className="mt-2 grid gap-1 text-xs text-subtle">{tx('System voice')}
        <select className="rounded-md border border-line bg-surface p-1 text-fg" value={voice?.voiceURI}
          disabled={state !== 'idle'} onChange={(event) => setVoiceId(event.target.value)}>
          {voices.map((item) => <option key={item.voiceURI} value={item.voiceURI}>{item.name} ({item.lang})</option>)}
        </select>
      </label>
      <div className="mt-2 flex gap-2">
        {state === 'idle' ? <Button size="sm" onClick={() => void play()}>{tx('Play')}</Button>
          : <>
            <Button size="sm" onClick={() => {
              if (state === 'paused') { engine.resume(); setState('playing') }
              else { engine.pause(); setState('paused') }
            }}>{state === 'paused' ? tx('Resume') : tx('Pause')}</Button>
            <Button size="sm" onClick={stop}>{tx('Stop')}</Button>
          </>}
      </div>
    </>}
    {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
  </section>
}
