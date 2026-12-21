import { describe, expect, it } from 'vitest'
import { eligible, reviewQueue } from './reviewQueue'
import type { Card } from './core'

const now = 5 * 86_400_000
const card = (id: string, due: number, reps = 1, last_review = now - 86_400_000) =>
  ({ id, due, reps, last_review, created: 1 }) as Card
const scores = { asOf: now, scores: { easy: 0.95, hard: 0.4, line: 0.9, recent: 0.2 } }
const cards = [
  card('easy', now - 1),
  card('new', 0, 0),
  card('line', now + 1),
  card('hard', now + 1),
  card('again', now),
  card('later', now + 60000),
  card('recent', now, 1, now - 1000),
]

describe('fila de revisão', () => {
  it('usa o mesmo limiar na fila e no total, inclusive com filtros', () => {
    const result = reviewQueue(cards, scores, now)
    expect(result.map((c) => c.id)).toEqual(['again', 'hard', 'line', 'new'])
    expect(cards.filter((c) => eligible(c, scores, now))).toHaveLength(result.length)
    expect(reviewQueue(cards.slice(2, 4), scores, now)).toEqual(result.slice(1, 3))
  })
  it('mantém o minuto do Errei e impede repetições imediatas do Bom', () => {
    expect(eligible(cards[5], scores, now + 59999)).toBe(false)
    expect(eligible(cards[5], scores, now + 60000)).toBe(true)
    expect(eligible(cards[6], scores, now + 30 * 60000)).toBe(true)
  })
  it('preserva os vencimentos do FSRS durante uma falha do motor', () => {
    expect(reviewQueue(cards, null, now).map((c) => c.id)).toEqual(['easy', 'again', 'recent', 'new'])
    expect(eligible(cards[3], null, now)).toBe(false)
  })
})
