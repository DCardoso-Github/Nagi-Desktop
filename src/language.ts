import type { Card, Cue } from './core'
import { mastery } from './core'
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
function forms(s: string) {
  const out = [s]
  const rules = [
    ['ました', 'る'],
    ['ます', 'る'],
    ['ない', 'る'],
    ['かった', 'い'],
    ['くて', 'い'],
    ['いた', 'く'],
    ['いて', 'く'],
    ['いだ', 'ぐ'],
    ['った', 'う'],
    ['った', 'る'],
    ['って', 'う'],
    ['んで', 'む'],
    ['んだ', 'む'],
    ['んだ', 'ぶ'],
    ['した', 'す'],
    ['きます', 'く'],
    ['きました', 'く'],
    ['みました', 'む'],
    ['ります', 'る'],
    ['た', 'る'],
    ['て', 'る'],
  ]
  for (const [suffix, end] of rules)
    if (s.endsWith(suffix) && s.length > suffix.length) out.push(s.slice(0, -suffix.length) + end)
  if (s === '行った' || s === '行って') out.push('行く')
  return out
}
export type Hit = Phrase & {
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
) {
  const index = new Map<string, Level[]>(),
    heads = new Set<string>()
  for (const x of levels) {
    const items = index.get(x.term) || []
    items.push(x)
    index.set(x.term, items)
    heads.add(x.term[0])
  }
  const scan = grammarIndex(patterns),
    hits = new Map<string, Hit>()
  const states = new Map<string, Card[]>()
  for (const c of cards) {
    const k = c.kind + ':' + c.term
    states.set(k, [...(states.get(k) || []), c])
  }
  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' })
  sentences.forEach((sentence, line) => {
    const add = (p: Phrase, kind: string, level: string) => {
      const k = kind + ':' + p.term,
        existing = hits.get(k)
      if (existing) {
        existing.count++
        return
      }
      const readings = [...new Set((index.get(p.term) || []).map((l) => l.reading).filter(Boolean))]
      const reading = kind === 'term' && readings.length === 1 ? readings[0] : undefined
      const uncertain = kind === 'term' && !reading
      const saved = (states.get(k) || []).filter(
        (c) => kind !== 'term' || (!!reading && c.reading === reading),
      )
      const state = uncertain
        ? 'Leitura incerta'
        : saved.some((c) => mastery(c) === 'Dominado')
          ? 'Dominado'
          : saved.length
            ? 'Com cartão'
            : 'Sem cartão'
      hits.set(k, { ...p, kind, reading, uncertain, level, state, line, sentence, count: 1 })
    }
    for (const p of scan(sentence)) add(p, 'grammar', '')
    let consumed = 0
    for (const seg of segmenter.segment(sentence)) {
      if (seg.index < consumed) continue
      if (!seg.isWordLike || !heads.has(seg.segment[0])) continue
      const at = seg.index
      const max = Math.min(12, sentence.length - at)
      let match = false
      for (let n = max; n >= seg.segment.length && !match; n--) {
        const surface = sentence.slice(at, at + n)
        if (n > seg.segment.length && !index.has(surface) && !/[たてだすい]$/.test(surface)) continue
        for (const term of forms(surface)) {
          const found = index.get(term)
          if (!found) continue
          if (term !== surface && n > seg.segment.length + 5) continue
          if (!/[\p{Script=Han}\p{Script=Katakana}]/u.test(term) && term.length === 1) continue
          add({ term, surface, at }, 'term', [...new Set(found.map((x) => x.level))].join(' / '))
          consumed = at + n
          match = true
          break
        }
      }
    }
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
