import type { Entry } from './core'
import { senses, wholeArticle } from './mining'
import { dictionaryFlow } from './senseNavigation'
import { readingKana } from './pitch'

export type Definition = { definition: string; definitionRich: string; source: string }
export type Word = { term: string; reading: string; kind: string }

export function definitionChoices(entries: Entry[], word: Word, source: string) {
  const { groups } = dictionaryFlow(senses(entries.filter((e) => e.definition.trim())))
  const score = ({ form, source: dict }: (typeof groups)[number]) =>
    Number(form.term === word.term.trim()) * 8 +
    Number(readingKana(form.reading) === readingKana(word.reading.trim())) * 4 +
    Number(form.kind === word.kind) * 2 +
    Number(dict.name === source)
  return groups.sort((a, b) => score(b) - score(a))
}

// Scope selection to one dictionary and one reading. Preserve the shared
// heading once even when the first sense of a numbered section is omitted.
export function selectedArticle(items: Entry[], selection: number[]) {
  if (!selection.length) return wholeArticle(items)
  const included = new Set(selection)
  const selected: Entry[] = []
  let heading: string | undefined
  for (const [index, entry] of items.entries()) {
    if (entry.heading !== undefined || entry.prefix == null) heading = entry.heading
    if (!included.has(index)) continue
    selected.push(heading ? { ...entry, heading } : entry)
    heading = undefined
  }
  return wholeArticle(selected)
}

export function senseLabel(entry: Entry) {
  return wholeArticle([
    {
      ...entry,
      heading: undefined,
      definition:
        entry.prefix && entry.definition.startsWith(entry.prefix + '\n')
          ? entry.definition.slice(entry.prefix.length + 1)
          : entry.definition,
    },
  ]).definition
}
