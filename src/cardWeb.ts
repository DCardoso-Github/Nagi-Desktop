import { type Card, type Example, mastery } from './core'

export const spelling = (value: string) => value.normalize('NFKC').trim()
const isHan = /\p{Script=Han}/u
export const characters = (text: string) => [
  ...new Set(Array.from(spelling(text)).filter((c) => isHan.test(c))),
]
export function pronunciation(card: Pick<Card, 'term' | 'reading'>) {
  const form = spelling(card.reading || card.term)
  if (!/^[ぁ-ゖァ-ヶー・\s]+$/u.test(form)) return ''
  return form
    .replace(/[\s・]+/gu, '')
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
}
export function expressions(line?: string | null) {
  return [
    ...new Set(
      (line || '')
        .split(/[,，、;；\n]+/u)
        .map(spelling)
        .filter(Boolean),
    ),
  ]
}
export function references(text: string) {
  const refs: string[] = []
  // Only explicit cross-references, never a free translation or arbitrary words.
  for (const match of text.matchAll(/[→⇒⇔↔☞]\s*([\p{Script=Han}ぁ-ゖァ-ヶー々〆〇／/]+)/gu)) {
    refs.push(...match[1].split(/[／/]/u).map(spelling).filter(Boolean))
  }
  return [...new Set(refs)]
}

function append<T>(map: Map<string, T[]>, key: string, value: T) {
  if (!key) return
  const set = map.get(key)
  if (set) set.push(value)
  else map.set(key, [value])
}

// Keep the order of the first occurrence in the list, but open a personal
// example first when a later import also contains that term.
function personalFirst(group: Card[]) {
  if (group.length > 1) group.sort((a, b) => Number(!!a.anki) - Number(!!b.anki))
  return group
}

export function groupTerms(cards: Card[], grouped: boolean) {
  if (!grouped) return cards.map((c) => [c])
  const map = new Map<string, Card[]>()
  for (const c of cards) append(map, JSON.stringify([c.deck, spelling(c.term) || c.id]), c)
  return [...map.values()].map(personalFirst)
}

export function indexCards(cards: Card[]) {
  const terms = new Map<string, Card[]>(),
    kana = new Map<string, Card[]>(),
    han = new Map<string, Card[]>(),
    backlinks = new Map<string, Card[]>()
  for (const c of cards) {
    append(terms, spelling(c.term), c)
    append(kana, pronunciation(c), c)
    for (const k of characters(c.term)) append(han, k, c)
    for (const term of new Set([...expressions(c.related), ...references(c.definition)]))
      append(backlinks, term, c)
  }
  for (const group of terms.values()) personalFirst(group)
  return { terms, kana, han, backlinks }
}
const cache = new WeakMap<Card[], ReturnType<typeof indexCards>>()
export function cardIndex(cards: Card[]) {
  let index = cache.get(cards)
  if (!index) {
    index = indexCards(cards)
    cache.set(cards, index)
  }
  return index
}
const byCard = new WeakMap<Example[], Map<string, Example[]>>()
export function contexts(examples: Example[]) {
  let index = byCard.get(examples)
  if (!index) {
    index = new Map()
    for (const ex of examples) append(index, ex.card, ex)
    byCard.set(examples, index)
  }
  return index
}

export function gallery(cards: Card[], examples: Example[]) {
  const index = contexts(examples)
  return cards.flatMap<{ card: Card; ex?: Example; i: number }>((card) => {
    const list = index.get(card.id)
    return list?.length ? list.map((ex, i) => ({ card, ex, i })) : [{ card, ex: undefined, i: 0 }]
  })
}

export type Link = { term: string; reason: string; cards: Card[] }
export function linksFor(index: ReturnType<typeof cardIndex>, card: Card) {
  const term = spelling(card.term),
    kana = pronunciation(card)
  const links = new Map<string, Link>()
  function add(word: string, reason: string) {
    const key = spelling(word)
    if (!key || key === term || links.has(key)) return
    const cards = index.terms.get(key) || []
    links.set(key, { term: cards[0]?.term || key, reason, cards })
  }
  for (const v of expressions(card.related)) add(v, 'Vínculo pessoal')
  for (const v of references(card.definition)) add(v, 'Dicionário')
  for (const v of index.backlinks.get(term) || []) add(v.term, 'Cita este termo')
  for (const v of index.kana.get(kana) || []) add(v.term, 'Mesma leitura')
  const shared = new Map<string, number>()
  for (const k of characters(term)) {
    const seen = new Set<string>()
    for (const v of index.han.get(k) || []) {
      const word = spelling(v.term)
      if (seen.has(word)) continue
      seen.add(word)
      shared.set(word, (shared.get(word) || 0) + 1)
    }
  }
  for (const [word, n] of [...shared].sort((a, b) => b[1] - a[1])) {
    if (word.includes(term) || term.includes(word)) add(word, 'Termo em comum')
    else if (n >= 2) add(word, n + ' kanji em comum')
  }
  if (links.size < 2) {
    for (const word of shared.keys()) {
      add(word, 'Kanji em comum')
      if (links.size >= 2) break
    }
  }
  return Array.from(links.values())
}

export function kanjiProgress(cards: Card[]) {
  const groups = groupTerms(cards, true)
  return {
    total: groups.length,
    known: groups.filter((g) => g.every((c) => mastery(c) === 'Dominado')).length,
  }
}
