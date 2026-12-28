import { mastery, type Data } from './core'
import { knowledge } from './sentenceIndex'
import snapshot from './study-reference.txt?raw'
import raw from './lessons.txt?raw'
export const levels = ['N5', 'N4', 'N3', 'N2', 'N1']
export const areas = ['Vocabulário', 'Gramática', 'Kanji'] as const
export type Area = (typeof areas)[number]
export const states = ['Novo', 'Aprendendo', 'Dominado'] as const
type Base = { term: string; reading: string; level: string }
type Material = Base & { grade?:number; strokes?:number; on?:string; kun?:string; more?: string | null; meaning?: string; example?: string; source?: string }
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
const grammarKey = (term:string) => {
  const pattern = norm(term).replace(/^[〜～~…]+/u,'')
  return /^しか[〜～~…]ない$/u.test(pattern) ? 'しか〜ない' : pattern.replace(/[〜～~…\s]/gu, '')
}
export const gradeNames = ['Todos', '1º ano','2º ano','3º ano','4º ano','5º ano','6º ano','Secundário']
export const gradeLabel = (grade?: number) => grade ? gradeNames[grade === 8 ? 7 : grade] : ''
type Reference = {
  words: [string,string,string,string][]
  grammar: [string,string,string,string,string][]
  kanji: [string,string,number,number,string,string,string][]
}
let reference:Reference | undefined
const standard = (s:string) => norm(s).replace(/[剥叱填頬]/gu,c=>({剥:'剝',叱:'𠮟',填:'塡',頬:'頰'})[c]!)
export const searchForm = (s:string) => kana(standard(s))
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
export function vocabularyReference() {
  const catalog = reference ??= JSON.parse(snapshot) as Reference
  return catalog.words.map(([level, term, reading]) => ({level, term, reading}))
}
export function wordKnowledge(db: Pick<Data, 'cards' | 'settings'>) {
  const catalog = reference ??= JSON.parse(snapshot) as Reference
  const manual = new Map(db.settings.map(s => [s.key, s.value]))
  const words = catalog.words.map(([,term,reading]) => ({term,reading, known:false}))
  for (const card of db.cards) {
    if (card.kind === 'term')
      words.push({term:card.term, reading:card.reading, known:mastery(card) === 'Dominado'})
  }
  for (const w of words) {
    const state = manual.get('study:v' + wordKey(w))
    if (state) w.known = state === 'Dominado'
  }
  return knowledge(words)
}
export function course(db: Data, index?: Syllabus) {
  const catalog = reference ??= JSON.parse(snapshot) as Reference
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
    if (card.kind === 'term') for (const k of new Set(standard(card.term).match(/\p{Script=Han}/gu)||[])) {
      const code='k'+k
      const past=compiled.get(code)
      const words=knownWords.get(k) || new Set<string>()
      if (rank===2) words.add(standard(card.term))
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
  const gloss = new Map(starter.filter(x => !x.grammar).map(x => [wordKey(x), x]))
  const related = new Map<string,string[]>()
  for (const [level, term, reading, meaning] of catalog.words) {
    const key = wordKey({term,reading})
    add({meaning,source:'OpenJLPT',...gloss.get(key), level,term,reading}, areas[0], 'v'+key)
    for (const k of new Set(standard(term).match(/\p{Script=Han}/gu) || [])) {
      const words = related.get(k) || []
      if (words.length < 8 && !words.includes(term)) words.push(term)
      related.set(k,words)
    }
  }
  for (const [level,term,grade,strokes,on,kun,meaning] of catalog.kanji)
    add({term,reading:'',level,grade,strokes,on,kun,meaning,source:'KANJIDIC2 · OpenJLPT'}, areas[2],'k'+term,related.get(term))
  // A local article can enrich an existing topic, never add it or change its level.
  const articles = new Map<string, Syllabus['grammar'][number]>()
  for (const row of index?.grammar || []) {
    const key = grammarKey(row.term)
    if (!articles.has(key) && row.definition.trim()) articles.set(key,row)
  }
  for (const [level,term,meaning,example] of catalog.grammar) {
    const key = grammarKey(term)
    const row = articles.get(key)
    add({term,reading:term,level,meaning:row?.definition || meaning,more:row?.more,
      source:row?.dict || 'OpenJLPT', example:grammarExamples.get(key) || example},areas[1],'g'+key)
  }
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
    if (s.manual || (s.day && !s.legacy)) {
      // A measured clip is already a union on the media timeline, not a wall-clock interval.
      get(new Date(s.day ? s.day+'T12:00:00':s.stamp).toDateString()).seconds += s.seconds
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
