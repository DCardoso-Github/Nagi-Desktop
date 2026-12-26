import type { Card, Cue } from './core'
import { mastery } from './core'
import type { Knowledge } from './sentenceIndex'
import { termScanner } from './studyQueue'
export type Level = { term: string; reading: string; level: string }
export type Phrase = { term: string; surface: string; at: number }
const variants: [RegExp, string][] = [
  [
    /(?:てしま(?:った|って|います|いました|う|おう)|でしま(?:った|って|う)|ちゃ(?:う|った|って|います)|じゃ(?:う|った|って))/gu,
    'てしまう',
  ],
  [/(?:て|で)も(?:いい|良い)/gu, 'てもいい'],
  [/(?:て|で)(?:いる|いた|います|いました)/gu, 'ている'],
  [/(?:なくちゃ|なきゃ|なければ)(?:いけない|ならない)/gu, 'なければならない'],
  [/(?:ちゃ|じゃ)(?:だめ|いけない)|(?:て|で)はいけない/gu, 'てはいけない'],
  [/ことにし(?:ました|ます|た|よう)/gu, 'ことにする'],
  [/ようにな(?:った|って|りました|ります)/gu, 'ようになる'],
  [/しか(?!し)[^。！？!?\n]{1,18}?(?:ない|なかった|ません(?:でした)?)/gu, 'しか〜ない'],
]
export function grammarIndex(patterns: { term: string }[]) {
  const known = new Set(patterns.map((x) => x.term))
  const buckets = new Map<string, string[]>()
  for (const term of known) {
    const key = term.slice(0, 2)
    const group = buckets.get(key) || []
    group.push(term)
    buckets.set(key, group)
  }
  return (s: string) => {
    const out: Phrase[] = []
    for (const [re, term] of variants)
      if (known.has(term))
        for (const m of s.matchAll(re)) out.push({ term, surface: m[0], at: m.index! })
    for (let i = 0; i < s.length - 1; i++) {
      for (const term of buckets.get(s.slice(i, i + 2)) || []) {
        if (s.startsWith(term, i) && !out.some((h) => h.at === i && h.term === term))
          out.push({ term, surface: term, at: i })
      }
    }
    return out.sort((a, b) => b.surface.length - a.surface.length || a.at - b.at)
  }
}
// JLPT headings can contain several spellings of one construction. Resolve
// them back to the original topic without counting across example boundaries.
export function grammarSightings(topics: {term:string; key:string}[], examples: {sentence:string}[]) {
  const keys = new Map<string, Set<string>>()
  for (const topic of topics) {
    for (const alternative of topic.term.split(/[/／]/u)) {
      const term = alternative.trim().replace(/^[〜～~…]+/u, '').replace(/[～~…]/gu, '〜')
      if (term.length < 2) continue
      const group = keys.get(term) || new Set<string>()
      group.add(topic.key)
      keys.set(term, group)
    }
  }
  const scan = grammarIndex(Array.from(keys.keys(), term => ({term})))
  const found = new Set<string>()
  for (const example of examples) {
    for (const hit of scan(example.sentence))
      for (const key of keys.get(hit.term) || []) found.add(key)
    if (found.size === topics.length) break
  }
  return found
}
export type Hit = Phrase & {
  places?: {line:number; at:number; surface:string}[]
  reading?: string
  uncertain?: boolean
  line: number
  count: number
  kind: string
  level: string
  state: string
  sentence: string
}
export function inspect(
  sentences: string[],
  levels: Level[],
  patterns: { term: string }[],
  cards: Card[],
  context?: Knowledge,
) {
  const scanTerms = termScanner(levels)
  const scan = grammarIndex(patterns),
    hits = new Map<string, Hit>()
  const states = new Map<string, Card[]>()
  for (const c of cards) {
    const k = c.kind + ':' + c.term
    states.set(k, [...(states.get(k) || []), c])
  }
  sentences.forEach((sentence, line) => {
    const add = (p: Phrase, kind: string, level: string, reading?: string) => {
      const k = kind + ':' + p.term,
        existing = hits.get(k)
      if (existing) {
        existing.count++
        if (existing.places && existing.places.length < 400)
          existing.places.push({line, at:p.at, surface:p.surface})
        return
      }
      const uncertain = kind === 'term' && !reading
      const saved = (states.get(k) || []).filter(
        (c) => kind !== 'term' || (!!reading && c.reading === reading),
      )
      const state = uncertain
        ? 'Leitura incerta'
        : (context && kind === 'term' ? context.state(p.term, reading) === 'known'
          : saved.some((c) => mastery(c) === 'Dominado'))
          ? 'Dominado'
          : saved.length
            ? 'Com cartão'
            : 'Sem cartão'
      const places = context ? [{line,at:p.at,surface:p.surface}] : undefined
      hits.set(k, { ...p, kind, reading, uncertain, level, state, line, sentence, count: 1, places })
    }
    for (const p of scan(sentence)) add(p, 'grammar', '')
    scanTerms(sentence, p => add(p,'term',p.level,p.reading))
  })
  return [...hits.values()].sort((a, b) => b.count - a.count || a.line - b.line)
}
// Split speech at measured pauses. When the text and audio disagree,
// use nearby gaps or proportional interpolation, leaving every boundary editable.
export function align(
  lines: string[],
  duration: number,
  gaps: number[][],
  from = 0,
  to = duration,
): Cue[] {
  if (
    !lines.length ||
    !(duration > 0 && from >= 0 && to <= duration && to > from) ||
    to - from < lines.length * 0.05
  )
    throw Error('Confira o texto e a duração do intervalo.')
  const valid = gaps
    .filter(([s, e]) => e > from && s < to && e > s)
    .map(([s, e]) => [Math.max(s, from), Math.min(e, to)])
  const start = valid[0]?.[0] === from ? valid[0][1] : from
  const end = valid.at(-1)?.[1] === to ? valid.at(-1)![0] : to
  if (end - start < lines.length * 0.05)
    throw Error('Não foi possível separar as falas. Verifique o intervalo.')
  const pauses = valid.filter(([s, e]) => s > start && e < end)
  const weights = lines.map((s) => Math.max(1, Array.from(s.replace(/[、。！？「」\s]/gu, '')).length))
  let total = weights.reduce((a, b) => a + b, 0),
    cursor = start,
    g = 0
  return lines.map((body, i) => {
    const pending = lines.length - i - 1
    const expect = cursor + ((end - cursor) * weights[i]) / total
    total -= weights[i]
    let cut = expect,
      next = expect
    if (pending > 0) {
      const tolerance = Math.min((expect - cursor) * 0.65, ((end - cursor) / (pending + 1)) * 0.8)
      while (pauses[g] && pauses[g][1] < expect - tolerance) g++
      if (pauses.length === lines.length - 1) {
        cut = pauses[i][0]
        next = pauses[i][1]
      } else if (
        pauses[g] &&
        pauses[g][0] > cursor + 0.06 &&
        pauses[g][0] <= expect + tolerance &&
        end - pauses[g][1] > pending * 0.06
      ) {
        cut = pauses[g][0]
        next = pauses[g++][1]
      }
    }
    const row = { body, s: cursor, e: pending ? cut : end }
    cursor = next
    return row
  })
}
export function srt(rows: Cue[]) {
  const tc = (s: number) => {
    const n = Math.round(s * 1000)
    return (
      [Math.floor(n / 3600000), Math.floor(n / 60000) % 60, Math.floor(n / 1000) % 60]
        .map((x) => String(x).padStart(2, '0'))
        .join(':') +
      ',' +
      String(n % 1000).padStart(3, '0')
    )
  }
  return rows
    .map(({ s, e, body }, i) => i + 1 + '\n' + tc(s) + ' --> ' + tc(e) + '\n' + body + '\n')
    .join('\n')
}
