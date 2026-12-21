import type { Entry } from './core'
import { readingKana } from './pitch'

export function cycle<T>(items: T[], index: number, step: number) {
  return items[(index + step + items.length) % items.length]
}
export function readingKey(e: Entry) {
  if (e.kind === 'kanji') return JSON.stringify([e.term, 'kanji'])
  const kana = readingKana(e.reading)
  return JSON.stringify([e.term, kana, e.kind])
}
export type Source = { name: string; items: Entry[] }
export type Form = {
  key: string
  term: string
  surface?: string
  reading: string
  kind: string
  sources: Source[]
}
export function lexicalForms(entries: Entry[]) {
  const forms = new Map<string, Form>()
  for (const e of entries) {
    const key = readingKey(e)
    let form = forms.get(key)
    if (!form) {
      form = { key, term: e.term, surface: e.surface, reading: e.reading, kind: e.kind, sources: [] }
      forms.set(key, form)
    }
    let source = form.sources.find((s) => s.name === e.source)
    if (!source) {
      source = { name: e.source, items: [] }
      form.sources.push(source)
    }
    source.items.push(e)
  }
  // Rank readings of the same headword by coverage. Keep the original order
  // for ties and never promote a shorter, unrelated surface over the match.
  const order = new Map<string, number>()
  for (const f of forms.values()) {
    if (f.kind !== 'kanji' && !order.has(f.term)) order.set(f.term, order.size)
  }
  const rank = (f: Form) => (f.kind === 'kanji' ? order.size : order.get(f.term)!)
  return Array.from(forms.values()).sort(
    (a, b) => rank(a) - rank(b) || b.sources.length - a.sources.length,
  )
}

// All renderers use the same order. Selection only affects the capture target.
export function dictionaryFlow(entries: Entry[]) {
  const forms = lexicalForms(entries)
  const groups = forms.flatMap((form) => form.sources.map((source) => ({ form, source })))
  const items = groups.flatMap((group) => group.source.items)
  return { forms, groups, items }
}

export function shortName(name: string) {
  return name.replace(/ \[\d{4}-[\d-]+\]$/, '')
}
