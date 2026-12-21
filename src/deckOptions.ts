import { type Card, type Data } from './core'
import { setting } from './jlpt'
import { reviewQueue } from './reviewQueue'
export type DeckOptions = {
  limit: number
  writing?: boolean
  newDaily?: number
  reviewDaily?: number
  order?: 'due' | 'new' | 'mix'
  autoplay?: boolean
  newOrder?: 'old' | 'recent'
}
export function optionsFor(db: Data, name: string): DeckOptions {
  const key = 'nagi.15.' + (setting(db, 'showcase') === '1' ? 'demo.' : 'personal.') + 'deck-options.'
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
    if (n) counts(c)[n >= c.reps ? 'fresh' : 'due']++
  }
  const fresh: Card[] = [],
    due: Card[] = [],
    recent: Card[] = []
  for (const c of candidates) {
    if (!prefs.has(c.deck)) prefs.set(c.deck, read(c.deck))
    const o = prefs.get(c.deck)!
    if (!c.reps && o.newOrder === 'recent') recent.push(c)
    else (c.reps ? due : fresh).push(c)
  }
  const available = (c: Card) => {
    if (used.has(c.id)) return true // Relearning a card already counted today.
    const o = prefs.get(c.deck)!
    const limit = c.reps ? o.reviewDaily : o.newDaily
    return !limit || ++counts(c)[c.reps ? 'due' : 'fresh'] <= limit
  }
  const a = due.filter(available),
    b = [...recent.reverse(), ...fresh].filter(available)
  if (options.order === 'new') return b.concat(a)
  if (options.order !== 'mix') return a.concat(b)
  const result: Card[] = []
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) result.push(a[i])
    if (b[i]) result.push(b[i])
  }
  return result
}
