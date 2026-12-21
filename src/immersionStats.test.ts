import { expect, it } from 'vitest'
import { historyByWork, ReadingMeter } from './immersionStats'
import { initial, type Card } from './core'
import { recordAnswer, reviewQueue } from './reviewQueue'

it('counts a visible passage once and accepts OCR arriving late', () => {
  const meter = new ReadingMeter()
  meter.visit(2, '', true)
  meter.visit(2, '海 です\n𠮷', true)
  meter.visit(2, '海 です\n𠮷', true)
  meter.visit(3, '花', true)
  expect(meter.snapshot()).toEqual({ chars: 5, pages: 2, listening: 0 })
})
it('distinguishes measured and estimated listening with incomplete historical metadata', () => {
  const row = {
    id: '1',
    work: 'old',
    kind: 'Vídeo',
    title: 'Teste',
    stamp: 100,
    seconds: 40,
    note: '',
    manual: 0,
  }
  const db = {
    ...initial,
    sessions: [
      row,
      { ...row, id: '2', stamp: 200, listening: 12 },
      { ...row, id: '3', manual: 1, seconds: 15 },
      { ...row, id: '4', work: 'comic', kind: 'Mangá', chars: 48, pages: 2 },
    ],
  }
  expect(historyByWork(db, 0, '', '')).toMatchObject({
    count: 4,
    chars: 48,
    pages: 2,
    listening: 52,
    estimated: 40,
    seconds: 135,
  })
  expect(historyByWork(db, 150, 'Vídeo', 'teste')).toMatchObject({
    count: 1,
    estimated: 0,
    listening: 12,
  })
})
it('advances on the confirmed grade and never replays a stale Instant score', () => {
  const cards = ['a', 'b'].map((id) => ({ id, reps: 2, last_review: 0, created: 0, due: 0 }) as Card)
  const stamp = 9999999
  const db = { ...initial, cards, instant: { scores: { a: 0.5, b: 0.7 }, asOf: stamp } }
  const result = { card: 'a', grade: 1, id: 'op', stamp, due: stamp + 60000, stability: 1 }
  const next = recordAnswer(db, result)
  expect(reviewQueue(next.cards, next.instant, stamp).map((c) => c.id)).toEqual(['b'])
  expect(reviewQueue(next.cards, next.instant, result.due)[0].id).toBe('a')
  expect(recordAnswer(next, result)).toBe(next)
  expect(db.instant.scores.a).toBe(0.5)
  expect(cards[0].reps).toBe(2)
})
