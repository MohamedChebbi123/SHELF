import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, errorMessage } from '@/lib/api'
import { useUi } from '@/stores/ui'
import { paintSpokenWord, speechWords, spokenRange, type SpeechTarget, type SpeechWord } from '@/lib/speechText'
import { collectText, type TextMap } from '@/lib/textMatch'
import { t as tx } from '@shared/i18n'

export function ReadAloud() {
  const target = useUi((state) => state.readAloud)
  const version = useUi((state) => state.readAloudVersion)
  return target ? <SpeechControls key={version} {...target} /> : null
}

let preferredVoice = ''

function SpeechControls({ docId, page, name, selection, source }: SpeechTarget) {
  const engine = window.speechSynthesis
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voiceId, setVoiceId] = useState(preferredVoice)
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [error, setError] = useState('')
  const [spoken, setSpoken] = useState<{ text: string; word: SpeechWord } | null>(null)
  const playback = useRef({ generation: 0 }).current
  const selectionStarted = useRef(false)
  const clearWord = useRef<(() => void) | null>(null)
  const cancelUtterance = useRef<(() => void) | null>(null)
  const currentUtterance = useRef<SpeechSynthesisUtterance | null>(null)

  useEffect(() => {
    const load = () => setVoices(engine?.getVoices().filter((voice) => voice.localService) ?? [])
    load()
    engine?.addEventListener('voiceschanged', load)
    return () => {
      playback.generation++
      clearWord.current?.()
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
    clearWord.current?.()
    setSpoken(null)
    setState('idle')
  }

  const voice = voices.find((v) => v.voiceURI === voiceId) ?? voices.find((v) => v.default) ?? voices[0]
  const play = useCallback(async () => {
    if (!voice) return
    const token = ++playback.generation
    engine.cancel()
    engine.resume()
    setError('')
    setState('playing')
    let cursor = page
    let spoke = false
    let wordEvents: boolean | undefined

    async function readText(text: string, number: number) {
      const words = speechWords(text, voice!.lang)
      if (!words.length) return
      const maps = new Map<HTMLElement, TextMap>()
      const showWord = (word: SpeechWord) => {
        if (playback.generation !== token) return
        clearWord.current?.()
        clearWord.current = null
        setSpoken({ text, word })
        let range = selection && spokenRange(selection, text, word)
        if (!selection) {
          for (const root of source?.roots(number) ?? []) {
            let map = maps.get(root)
            if (!map?.nodes[0]?.isConnected) {
              map = collectText(root, true)
              if (map.nodes.length) maps.set(root, map)
            }
            range = spokenRange(map, text, word)
            if (range) break
          }
        }
        if (range?.startContainer.isConnected) {
          clearWord.current = paintSpokenWord(range)
          range.startContainer.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }
      }

      let i = 0
      while (i < words.length && playback.generation === token) {
        const start = i === 0 ? 0 : words[i].start
        let endWord = i + 1
        // Test boundary events on the first word. Voices without events read one word at a time.
        if (wordEvents) {
          while (endWord < words.length && words[endWord].end - start <= 240) endWord++
        }
        const end = words[endWord]?.start ?? text.length
        const batch = words.slice(i, endWord)
        let receivedWord = false
        await new Promise<void>((resolve, reject) => {
          const utterance = new SpeechSynthesisUtterance(text.slice(start, end))
          currentUtterance.current = utterance
          utterance.voice = voice!
          utterance.lang = voice!.lang
          cancelUtterance.current = resolve
          utterance.onstart = () => showWord(batch[0])
          utterance.onboundary = (event) => {
            if (event.name && event.name !== 'word') return
            const offset = start + event.charIndex
            const word = batch.find((part) => part.end > offset)
            if (!word) return
            receivedWord = true
            showWord(word)
          }
          utterance.onend = () => resolve()
          utterance.onerror = () => reject(new Error(tx('The selected voice could not read this text.')))
          engine.speak(utterance)
        })
        wordEvents = receivedWord
        spoke = true
        i = endWord
      }
    }
    try {
      if (selection) await readText(selection.text, page)
      while (!selection && playback.generation === token) {
        const rows = await api('docs:speechText', docId, cursor)
        if (!rows.length) break
        for (const row of rows) {
          if (playback.generation !== token) return
          await source?.reveal?.(row.page)
          await readText(row.text, row.page)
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
        clearWord.current?.()
        setSpoken(null)
        setState('idle')
      }
    }
  }, [docId, page, selection, source, voice, engine, playback])

  useEffect(() => {
    if (!selection || !voice || selectionStarted.current) return
    const timer = window.setTimeout(() => {
      selectionStarted.current = true
      void play()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [play, selection, voice])

  return <section aria-label={tx('Read aloud')} className="fixed bottom-6 right-6 z-40 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-line bg-elevated p-3 shadow-pop">
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-sm font-medium">{selection ? tx('Read selection') : tx('Read aloud')}</p>
        <p className="truncate text-xs text-subtle">{name}</p>
      </div>
      <Button variant="ghost" size="icon-sm" aria-label={tx('Close')} onClick={() => useUi.getState().showReadAloud(null)}><X size={15} /></Button>
    </div>
    {!voices.length ? <p className="mt-2 text-sm text-subtle">{tx('No offline system voices are available.')}</p> : <>
      <label className="mt-2 grid gap-1 text-xs text-subtle">{tx('System voice')}
        <select className="rounded-md border border-line bg-surface p-1 text-fg" value={voice?.voiceURI}
          disabled={state !== 'idle'} onChange={(event) => { preferredVoice = event.target.value; setVoiceId(event.target.value) }}>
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
    {spoken && <p className="mt-2 text-sm leading-relaxed text-muted" dir="auto">
      {spoken.text.slice(Math.max(0, spoken.word.start - 55), spoken.word.start)}
      <mark className="rounded-sm bg-amber-300 text-neutral-950">{spoken.text.slice(spoken.word.start, spoken.word.end)}</mark>
      {spoken.text.slice(spoken.word.end, spoken.word.end + 65)}
    </p>}
    {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
  </section>
}
