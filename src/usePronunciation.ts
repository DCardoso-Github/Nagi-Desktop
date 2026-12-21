import { useState, useEffect } from 'react'
import { call, type Entry } from './core'
type Voice = { id: string; source: string; display: string; exact: boolean }
const names: Record<string, string> = {
  nhk16: 'NHK',
  shinmeikai8: 'Shinmeikai',
  jpod: 'JPod',
  forvo: 'Forvo',
  daijisen: 'Daijisen',
}

function voiceKey(term: string, reading: string) {
  return JSON.stringify([
    term,
    reading.replace(/[ァ-ヶ]/gu, (k) => String.fromCharCode(k.charCodeAt(0) - 96)),
  ])
}

export function usePronunciation(term: string, reading: string, enabled: boolean, saved: boolean) {
  const [choices, select] = useState(new Map<string, string>())
  const key = voiceKey(term, reading)
  const choiceFor = (word: string, kana: string) => choices.get(voiceKey(word, kana)) || ''
  const [bank, setBank] = useState<{ term: string; reading: string; voices: Voice[] }>()
  useEffect(() => {
    if (!enabled || !term || !reading) return
    let active = true
    call<Voice[]>('audioOptions', { term, reading })
      .then((voices) => {
        if (active) setBank({ term, reading, voices })
      })
      .catch(() => {
        if (active) setBank(undefined)
      })
    return () => {
      active = false
    }
  }, [term, reading, enabled])
  const bankMatches = bank?.term === term && bank.reading === reading
  const voices = bankMatches ? bank.voices : []
  const id = choices.get(key) || ''
  const counter = new Map<string, number>()
  const options = voices.map((v) => {
    const n = (counter.get(v.source) || 0) + 1
    counter.set(v.source, n)
    const source = names[v.source] || v.source
    const name = source + (v.display ? ' · ' + v.display : ' · ' + n)
    return { ...v, source, label: name + (v.exact ? '' : ' · leitura não confirmada') }
  })
  const primary = options.find((v) => v.exact)
  const chosen = options.find((v) => v.id === id)
  const fallback = saved ? 'Cartão' : primary?.source || 'Síntese'
  function apply(entry: Entry) {
    const voice = choiceFor(entry.term, entry.reading || entry.term)
    return voice && entry.kind !== 'kanji' ? { ...entry, voice } : entry
  }
  const displayed = chosen || (saved ? undefined : primary)
  const tone = displayed?.display.match(/\[(\d+)\]/)
  return {
    accent: tone ? Number(tone[1]) : undefined,
    options,
    choiceFor,
    fallback,
    id,
    apply,
    source: chosen?.source || fallback,
    label: chosen?.label || 'Automático · ' + fallback,
    set: (id: string) => select((prev) => new Map(prev).set(key, id)),
  }
}
