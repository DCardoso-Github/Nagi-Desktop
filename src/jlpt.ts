import { mastery, type Data } from './core'
import raw from './lessons.txt?raw'
export const levels = ['N5', 'N4', 'N3', 'N2', 'N1']
export const areas = ['Vocabulário', 'Gramática', 'Kanji'] as const
export type Area = (typeof areas)[number]
export const states = ['Novo', 'Aprendendo', 'Dominado'] as const
type Base = { term: string; reading: string; level: string }
type Material = Base & { more?: string | null; meaning?: string; example?: string; source?: string }
export type Syllabus = { words: Base[]; grammar: { term: string; definition: string; dict: string; more?: string | null }[] }
export type Topic = Material & {
  key: string
  lesson?: string
  area: Area
  status: string
  manual: boolean
  cards: number
  related?: string[]
}
const norm = (s: string) => s.normalize('NFKC').trim()
const kana = (s: string) => norm(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
const grammarKey = (term: string) => norm(term).replace(/[〜～~…\s]/gu, '')
const wordKey = (w: Pick<Base, 'term' | 'reading'>) => norm(w.term) + '|' + kana(w.reading || w.term)
export const setting = (db: Data, key: string, fallback = '') =>
  db.settings.find((v) => v.key === key)?.value || fallback
export const starter = raw
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const [level, term, k, meaning, example, id] = line.split('|')
    return {
      id,
      term,
      level,
      reading: k === '*' ? term : k,
      meaning,
      example,
      grammar: k === '*',
      source: 'Nagi',
    }
  })
export function grammarLevel(definition: string) {
  return norm(definition).match(
    /(?:JLPT|日本語能力試験)(?:\s*レベル)?[\s\]】・:【\[]*N\s*([1-5])\b/i,
  )?.[1]
}
export function course(db: Data, index: Syllabus) {
  const custom = new Map(
    db.settings.filter((s) => s.key.startsWith('study:')).map((s) => [s.key.slice(6), s.value]),
  )
  const compiled = new Map<string, { rank: number; count: number }>()
  const knownWords = new Map<string, Set<string>>()
  for (const card of db.cards) {
    const id = card.kind === 'grammar' ? 'g' + grammarKey(card.term) : 'v' + wordKey(card)
    const old = compiled.get(id)
    const rank = Math.max(
      old?.rank || 0,
      states.findIndex((s) => s === mastery(card)),
    )
    compiled.set(id, { rank, count: (old?.count || 0) + 1 })
    if (card.kind === 'term') for (const k of new Set(norm(card.term).match(/\p{Script=Han}/gu)||[])) {
      const code='k'+k
      const past=compiled.get(code)
      const words=knownWords.get(k) || new Set<string>()
      if (rank===2) words.add(norm(card.term))
      knownWords.set(k,words)
      compiled.set(code,{rank:words.size>=2?2:Math.min(1,Math.max(past?.rank||0,rank)),count:(past?.count||0)+1})
    }
  }
  const items: Topic[] = []
  const used = new Set<string>()
  const grammarExamples = new Map(
    starter.filter((x) => x.grammar).map((x) => [grammarKey(x.term), x.example]),
  )
  function add(m: Material, area: Area, key: string, related?: string[]) {
    if (used.has(key) || !levels.includes(m.level)) return
    used.add(key)
    const found = compiled.get(key)
    const automatic = states[found?.rank ?? 0]
    items.push({
      ...m,
      area,
      key,
      related,
      cards: found?.count ?? 0,
      manual: !!custom.get(key),
      status: custom.get(key) || automatic,
    })
  }
  const defaults = starter.filter((x) => !x.grammar)
  const gloss = new Map(defaults.map((x) => [wordKey(x), x]))
  const kanji = new Map<string, { level: string; words: string[] }>()
  for (const word of index.words.length ? index.words : defaults) {
    if (!levels.includes(word.level)) continue
    const key = wordKey(word)
    add({ ...gloss.get(key), ...word }, areas[0], 'v' + key)
    for (const k of new Set(word.term.match(/\p{Script=Han}/gu) || [])) {
      const entry = kanji.get(k) ?? { level: word.level, words: [] as string[] }
      if (word.level > entry.level) entry.level = word.level
      if (entry.words.length < 8 && !entry.words.includes(word.term)) entry.words.push(word.term)
      kanji.set(k, entry)
    }
  }
  for (const [term, e] of kanji)
    add(
      { term, reading: '', level: e.level, source: 'Estimativa pelo vocabulário' },
      areas[2],
      'k' + term,
      e.words,
    )
  for (const row of index.grammar) {
    const n = grammarLevel(row.definition)
    const key = grammarKey(row.term)
    if (!n || !key) continue
    add(
      {
        term: row.term,
        reading: row.term,
        level: 'N' + n,
        meaning: row.definition,
        more: row.more,
        source: row.dict,
        example: grammarExamples.get(key),
      },
      areas[1],
      'g' + key,
    )
  }
  for (const g of starter.filter((x) => x.grammar)) add(g, areas[1], 'g' + grammarKey(g.term))
  return items
}
export function coverage(items: Topic[]) {
  const known = items.filter((t) => t.status === states[2]).length
  const learning = items.filter((t) => t.status === states[1]).length
  const total = items.length
  return { known, learning, total, percent: total ? Math.round((known * 100) / total) : 0 }
}
export function activity(db: Data, date = new Date()) {
  const days = new Map<string, { seconds: number; answers: number }>()
  const get = (day: string) => {
    const row = days.get(day) ?? { seconds: 0, answers: 0 }
    days.set(day, row)
    return row
  }
  // Live sessions are intervals. Manual durations represent adjustments, without a known start time.
  let until = 0
  for (const s of [...db.sessions].sort((a, b) => a.stamp - b.stamp)) {
    if (!s.seconds) continue
    if (s.manual) {
      get(new Date(s.stamp).toDateString()).seconds += s.seconds
      continue
    }
    let start = Math.max(until, s.stamp)
    const end = s.stamp + s.seconds * 1000
    while (start < end) {
      const day = new Date(start)
      const bound = Math.min(
        end,
        new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime(),
      )
      get(day.toDateString()).seconds += (bound - start) / 1000
      start = bound
    }
    until = Math.max(until, end)
  }
  for (const r of db.reviews) get(new Date(r.stamp).toDateString()).answers++
  for (const r of db.homeTotals?.answers ?? []) get(new Date(r.stamp).toDateString()).answers += r.total
  const at = (offset: number) => {
    const d = new Date(date)
    d.setDate(d.getDate() - offset)
    const result = days.get(d.toDateString())
    return {
      date: d,
      minutes: Math.floor((result?.seconds ?? 0) / 60),
      answers: result?.answers ?? 0,
      active: !!(result?.seconds || result?.answers),
    }
  }
  let streak = 0
  const start = at(0).active ? 0 : 1
  while (at(streak + start).active) streak++
  return {
    streak,
    week: Array.from({ length: 7 }, (_, i) => at(6 - i)),
    today: at(0),
    calendar: Array.from({ length: 91 }, (_, i) => at(90 - i)),
  }
}
