import { type Card, type Data } from './core'
import { reviewQueue } from './reviewQueue'
import type { DeckTiming } from './studySync'
export type NewOrder = 'old' | 'recent' | 'shuffle' | 'jlpt' | 'frequency'
export type DeckOptions = {
  timing?: DeckTiming
  limit: number
  writing?: boolean
  newDaily?: number
  reviewDaily?: number
  order?: 'due' | 'new' | 'mix'
  autoplay?: boolean
  newOrder?: NewOrder
  newReverse?: boolean
  newTie?: NewOrder
  tieReverse?: boolean
  reviewOrder?: 'risk' | 'oldest' | 'weak' | 'hard'
  burySiblings?: boolean
}
export function optionsFor(db: Data, name: string): DeckOptions {
  const key = 'nagi.15.personal.deck-options.'
  const path = name.split('::')
  for (let n = path.length; n >= 0; n--) {
    try {
      const raw = localStorage.getItem(key + path.slice(0, n).join('::'))
      if (!raw) continue
      try {
        const value = JSON.parse(raw)
        if (value && typeof value === 'object' && !Array.isArray(value)) return value
      } catch {
        /* An invalid override must not hide inherited options. */
      }
    } catch {}
  }
  return { limit: 0 }
}

export function orderNew(cards: Card[], o: DeckOptions, now: number) {
  const day = new Date(now).setHours(0, 0, 0, 0)
  function value(c: Card, key: NewOrder) {
    if (key === 'jlpt') return /^N[1-5]$/.test(c.level || '') ? 5 - Number(c.level![1]) : null
    if (key === 'frequency') return c.frequency || null
    if (key === 'shuffle') {
      let h = day | 0
      for (const char of c.id) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
      return Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
    }
    return key === 'recent' ? -c.created : c.created
  }
  const compare = (a: Card, b: Card, key: NewOrder, reverse?: boolean) => {
    const x = value(a, key),
      y = value(b, key)
    if (x == null || y == null) return Number(x == null) - Number(y == null)
    return (reverse ? -1 : 1) * (x - y)
  }
  return [...cards].sort(
    (a, b) =>
      compare(a, b, o.newOrder || 'old', o.newReverse) ||
      (o.newTie && compare(a, b, o.newTie, o.tieReverse)) ||
      a.created - b.created ||
      a.id.localeCompare(b.id),
  )
}

export function dailyUsage(db: Data, now: number) {
  const used = new Map<string, number>()
  const totals = new Map<string, { fresh: number; due: number }>()
  const day = new Date(now).setHours(0, 0, 0, 0)
  const answers = new Set<string>()
  for (const r of db.reviews) {
    if (r.stamp < day || r.stamp > now || (r.id && answers.has(r.id))) continue
    if (r.id) answers.add(r.id)
    used.set(r.card, (used.get(r.card) || 0) + 1)
  }
  const sibling = (c: Card) =>
    JSON.stringify([c.deck, c.kind, c.term.normalize('NFKC').trim(), c.reading?.normalize('NFKC')])
  const seen = new Set<string>()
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
  return { used, seen, counts, sibling, totals }
}

export function scheduled(
  db: Data,
  list: Card[],
  now: number,
  options: DeckOptions,
  read = (name: string) => optionsFor(db, name),
) {
  const candidates = reviewQueue(list, db.instant, now)
  const { used, seen, counts, sibling } = dailyUsage(db, now)
  const prefs = new Map<string, DeckOptions>()
  const fresh = new Map<string, Card[]>(),
    due: Card[] = []
  for (const c of candidates) {
    if (!prefs.has(c.deck)) prefs.set(c.deck, read(c.deck))
    if (c.reps) due.push(c)
    else {
      const row = fresh.get(c.deck) || []
      row.push(c)
      fresh.set(c.deck, row)
    }
  }
  // Apply review preferences inside each deck, separately from introductions.
  const slots = new Map<string, number[]>()
  due.forEach((c, i) => {
    const key = prefs.get(c.deck)?.reviewOrder
    if (!key || key === 'risk') return
    const indices = slots.get(c.deck) || []
    indices.push(i)
    slots.set(c.deck, indices)
  })
  for (const [name, indices] of slots) {
    const criterion = prefs.get(name)?.reviewOrder
    const ordered = indices
      .map((i) => due[i])
      .sort((a, b) =>
        criterion === 'hard'
          ? (b.difficulty || 0) - (a.difficulty || 0)
          : criterion === 'weak'
            ? a.stability - b.stability
            : a.due - b.due,
      )
    indices.forEach((slot, i) => {
      due[slot] = ordered[i]
    })
  }
  const available = (c: Card) => {
    if (used.has(c.id)) return true // Relearning a card already counted today.
    const o = prefs.get(c.deck)!
    if (o.burySiblings && seen.has(sibling(c))) return false
    const limit = c.reps ? o.reviewDaily : o.newDaily
    if (limit && ++counts(c)[c.reps ? 'due' : 'fresh'] > limit) return false
    if (o.burySiblings) seen.add(sibling(c))
    return true
  }
  const newer = [...fresh].flatMap(([deck, cards]) => orderNew(cards, prefs.get(deck)!, now))
  const b = options.order === 'new' ? newer.filter(available) : []
  const a = due.filter(available)
  if (options.order !== 'new') b.push(...newer.filter(available))
  if (options.order === 'new') return b.concat(a)
  if (options.order !== 'mix') return a.concat(b)
  const result: Card[] = []
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) result.push(a[i])
    if (b[i]) result.push(b[i])
  }
  return result
}
