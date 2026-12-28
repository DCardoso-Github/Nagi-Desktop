import { type Card, type Data } from './core'
import { reviewQueue } from './reviewQueue'
import type { DeckTiming } from './studySync'
export type DeckOptions = {
  timing?: DeckTiming
  limit: number
  writing?: boolean
  newDaily?: number
  reviewDaily?: number
  order?: 'due' | 'new' | 'mix'
  autoplay?: boolean
  newOrder?: 'old' | 'recent' | 'shuffle'
  reviewOrder?: 'risk' | 'oldest' | 'weak' | 'hard'
  burySiblings?: boolean
}
export function optionsFor(db: Data, name: string): DeckOptions {
  const key = 'nagi.15.personal.deck-options.'
  const path = name.split('::')
  for (let n = path.length; n >= 0; n--) {
    try {
      const raw = localStorage.getItem(key + path.slice(0, n).join('::'))
      if (raw) return JSON.parse(raw)
    } catch {}
  }
  return { limit: 0 }
}

export function scheduled(
  db: Data,
  list: Card[],
  now: number,
  options: DeckOptions,
  read = (name: string) => optionsFor(db, name),
) {
  const candidates = reviewQueue(list, db.instant, now)
  const used = new Map<string, number>()
  const totals = new Map<string, { fresh: number; due: number }>()
  const prefs = new Map<string, DeckOptions>()
  const day = new Date(now).setHours(0, 0, 0, 0)
  for (const r of db.reviews)
    if (r.stamp >= day && r.stamp <= now) used.set(r.card, (used.get(r.card) || 0) + 1)
  const sibling=(c:Card)=>JSON.stringify([c.kind,c.term.normalize('NFKC').trim(),c.reading?.normalize('NFKC')])
  const seen=new Set<string>()
  const counts = (c: Card) => {
    let t = totals.get(c.deck)
    if (!t) {
      t = { fresh: 0, due: 0 }
      totals.set(c.deck, t)
    }
    return t
  }
  for (const c of db.cards) {
    const n = used.get(c.id)
    if (n) {
      counts(c)[n >= c.reps ? 'fresh' : 'due']++
      seen.add(sibling(c))
    }
  }
  const fresh: Card[] = [],
    due: Card[] = [],
    recent: Card[] = [], shuffle: Card[] = []
  for (const c of candidates) {
    if (!prefs.has(c.deck)) prefs.set(c.deck, read(c.deck))
    const o = prefs.get(c.deck)!
    if (!c.reps && o.newOrder === 'recent') recent.push(c)
    else if (!c.reps && o.newOrder==='shuffle') shuffle.push(c)
    else (c.reps ? due : fresh).push(c)
  }
  // Reorder within each deck's slots so custom priorities also apply in "Todos".
  const slots=new Map<string, number[]>()
  due.forEach((c,i)=>{
    const key=prefs.get(c.deck)?.reviewOrder
    if (!key || key==='risk') return
    const indices=slots.get(c.deck)||[]
    indices.push(i)
    slots.set(c.deck,indices)
  })
  for (const [name,indices] of slots) {
    const criterion=prefs.get(name)?.reviewOrder
    const ordered=indices.map(i=>due[i]).sort((a,b)=>criterion==='hard'?(b.difficulty||0)-(a.difficulty||0):
      criterion==='weak'?a.stability-b.stability:a.due-b.due)
    indices.forEach((slot,i)=>{due[slot]=ordered[i]})
  }
  const rank=(c:Card)=>{
    let h=day|0
    for(const char of c.id) h=Math.imul(h^char.charCodeAt(0),16777619)
    return Math.imul(h^(h>>>16),0x45d9f3b)>>>0
  }
  shuffle.sort((a,b)=>rank(a)-rank(b))
  const available = (c: Card) => {
    if (used.has(c.id)) return true // Relearning a card already counted today.
    const o = prefs.get(c.deck)!
    if (o.burySiblings && seen.has(sibling(c))) return false
    const limit = c.reps ? o.reviewDaily : o.newDaily
    if (limit && ++counts(c)[c.reps ? 'due' : 'fresh'] > limit) return false
    if(o.burySiblings) seen.add(sibling(c))
    return true
  }
  const newer = [...recent.reverse(), ...shuffle, ...fresh]
  const b = options.order==='new'?newer.filter(available):[]
  const a = due.filter(available)
  if (options.order!=='new') b.push(...newer.filter(available))
  if (options.order === 'new') return b.concat(a)
  if (options.order !== 'mix') return a.concat(b)
  const result: Card[] = []
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) result.push(a[i])
    if (b[i]) result.push(b[i])
  }
  return result
}
