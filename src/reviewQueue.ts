import type { Card, Data } from './core'
import { timingSource } from './deckTiming'

export type Instant = { scores: Record<string, number>; asOf: number; retention?: number; cooldown?: number }
const retention = 0.9
const cooldown = 30 * 60_000

function recall(card: Card, instant: Data['instant']) {
  const r = instant?.scores[card.id]
  return typeof r === 'number' && Number.isFinite(r) ? r : undefined
}

// Cards without a score are new, in relearning, or using the FSRS fallback.
export function eligible(card: Card, instant: Data['instant'], now: number, targets?: Map<string, number>) {
  if (card.suspended || (card.deferred || 0) > now) return false
  const r = recall(card, instant)
  if (r === undefined) return card.due <= now
  let target = targets?.get(card.deck)
  if (target === undefined) {
    const own = timingSource(card.deck)?.timing
    target = own ? own.retention / 100 : (instant?.retention ?? retention)
    targets?.set(card.deck, target)
  }
  return r <= target &&
    now - card.last_review >= (instant?.cooldown ? instant.cooldown * 60_000 : cooldown)
}

export function reviewQueue(cards: Card[], instant: Data['instant'], now: number) {
  const targets = new Map<string, number>()
  // Due relearning steps first, then least likely to be recalled, then new cards.
  const priority = (c: Card) => recall(c, instant) ?? (c.reps ? -1 : 2)
  return cards
    .filter((c) => eligible(c, instant, now, targets))
    .sort(
      (a, b) =>
        priority(a) - priority(b) || a.due - b.due || a.created - b.created || a.id.localeCompare(b.id),
    )
}

export type SavedGrade = Data['reviews'][number] & { id: string; due: number; stability: number; difficulty?: number }

// Apply only a confirmed transaction. The next Instant calculation runs outside review.
export function recordAnswer(db: Data, answer: SavedGrade): Data {
  if (db.reviews.some((r) => r.id === answer.id)) return db
  const instant = db.instant && { ...db.instant, asOf: 0, scores: { ...db.instant.scores } }
  if (instant) delete instant.scores[answer.card]
  return {
    ...db,
    instant,
    reviews: [answer, ...db.reviews],
    cards: db.cards.map((c) =>
      c.id === answer.card
        ? {
            ...c,
            reps: c.reps + 1,
            last_review: answer.stamp,
            stability: answer.stability, fast: answer.fast, recall: 1, s90: answer.s90, curve:undefined,
            difficulty: answer.difficulty ?? c.difficulty,
            due: answer.due,
          }
        : c,
    ),
  }
}
