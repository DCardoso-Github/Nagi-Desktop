import { describe, expect, it } from 'vitest'
import { initial, type Card } from './core'
import { browserSearch } from './browserSearch'
import { orderNew, scheduled } from './deckOptions'
import { normalizeStudy } from './studySync'
import { analyze, scoreModels, dayKey, unpackStatistics } from './reviewAnalysis'
import { readScope } from './ReviewExtras'
const now = +new Date(2026, 10, 15, 13)
const day = 86400000
const card = (id: string, level?: string, frequency?: number, deck = 'A') =>
  ({
    id,
    term: id,
    deck,
    reading: id,
    definition: id,
    kind: 'term',
    due: 0,
    created: 1,
    reps: 0,
    level,
    frequency,
    last_review: 0,
  }) as Card
const cards = [
  card('a', 'N3', 1),
  card('b', 'N5'),
  { ...card('c', 'N5', 30), levelEstimated: true },
  card('d', undefined, 5),
  card('e', 'N5', 70),
]
const ids = (l: Card[]) => l.map((c) => c.id).join('')
describe('Ordem dos novos e seleção', () => {
  it('agrupa níveis estimados e mantém ausentes no fim independentemente do sentido', () => {
    expect(ids(orderNew(cards, { limit: 0, newOrder: 'jlpt', newTie: 'frequency' }, now))).toBe('cebad')
    expect(
      ids(
        orderNew(
          cards,
          { limit: 0, newOrder: 'jlpt', newTie: 'frequency', newReverse: true, tieReverse: true },
          now,
        ),
      ),
    ).toBe('aecbd')
    expect(ids(orderNew(cards, { limit: 0, newOrder: 'frequency' }, now))).toBe('adceb')
    expect(ids(orderNew(cards, { limit: 0, newOrder: 'frequency', newReverse: true }, now))).toBe(
      'ecdab',
    )
    expect(ids(orderNew(cards, { limit: 0, newOrder: 'shuffle' }, now))).toBe(
      ids(orderNew([...cards].reverse(), { limit: 0, newOrder: 'shuffle' }, now)),
    )
  })
  it('consome apenas vagas do baralho mesmo em buscas filtradas e preserva o retorno após erro', () => {
    const reviewed = { ...card('r', 'N1', 999), reps: 1, due: now - 1 }
    const other = { ...card('x', 'N2', 5, 'B'), reps: 1 }
    const db = {
      ...initial,
      cards: [...cards, reviewed, other],
      reviews: [reviewed, other].map((c) => ({ stamp: now - 60000, card: c.id, grade: 1 })),
    }
    const opts = { limit: 0, newDaily: 2, newOrder: 'jlpt', newTie: 'frequency' } as const
    expect(ids(scheduled(db, cards, now, opts, () => opts))).toBe('c')
    expect(ids(scheduled(db, [reviewed, ...cards], now, opts, () => opts))).toBe('rc')
    expect(
      ids(scheduled(db, [{ ...cards[2], deferred: now + 1 }, cards[4]], now, opts, () => opts)),
    ).toBe('e')
  })
  it('transporta critérios, sentido e seleção na abertura da sessão', () => {
    expect(
      normalizeStudy('deck/A', {
        newOrder: 'jlpt',
        newReverse: true,
        newTie: 'frequency',
        tieReverse: true,
      }),
    ).toMatchObject({ newOrder: 'jlpt', newReverse: true, newTie: 'frequency', tieReverse: true })
    const set = readScope('review-set:["A",["1","2","1"]]')
    expect(set?.ids.size).toBe(2)
    expect(set?.deck).toBe('A')
  })
  it('aplica lógica de filtro, números, sinalizadores e diagnósticos sem inferir JLPT de etiquetas', () => {
    const db = {
      ...initial,
      cards: [...cards, { ...card('f'), term: 'a', reading: 'a', labels: 'N5', flag: 'blue' }],
    }
    expect(ids(browserSearch(db, '(level:N5 OU level:N3) freq:1..40 -is:suspended', now))).toBe('ac')
    expect(ids(browserSearch(db, 'is:duplicate E -flag:blue', now))).toBe('a')
    expect(ids(browserSearch(db, '(flag:blue OR level:estimated)', now))).toBe('cf')
    expect(ids(browserSearch(db, 'level:N5', now))).toBe('bce')
    expect(browserSearch(db, '(level:N5 OU )', now)).toHaveLength(0)
  })
})
describe('Retenção e avaliação', () => {
  const old = (interval = 21) => ({
    card: 'a',
    id: '1',
    stamp: now - interval * day,
    grade: 3,
    due: now,
  })
  const error = { card: 'a', id: '2', stamp: now, grade: 1, duration: 1200, due: now + 60000 }
  const ok = { card: 'a', id: '3', stamp: now + 60000, grade: 3, duration: 1000, due: now + day }
  it('classifica pelo histórico anterior à janela, conta o erro uma vez e exclui a repetição da retenção', () => {
    const stats = analyze(cards, [ok, error, old(), error], now, now + day)
    expect(stats).toMatchObject({
      total: 2,
      correct: 1,
      firstOk: 0,
      distinct: 1,
      ms: 2200,
      mature: 1,
      recovered: 1,
    })
    expect(stats.valid).toHaveLength(1)
    expect(analyze(cards, [ok, old(20)], now, now + day)).toMatchObject({
      total: 1,
      firstOk: 1,
      young: 1,
      mature: 0,
    })
  })
  it('considera apenas pares alinhados e dias locais', () => {
    const meta = {
      at: now,
      targetAt: now,
      fsrs: 0.9,
      rwkv: 0.7,
      offset: 0,
      previous: old().stamp,
      previousDue: now,
      new: false,
      model: 'fsrs7',
      instant: 'sm113-int8',
    }
    const result = (m: object) =>
      analyze(cards, [old(), { ...error, reviewMeta: JSON.stringify(m) }], now, now + day)
    expect(result(meta).pairs.length).toBe(1)
    expect(result({ ...meta, targetAt: now + 1 }).pairs.length).toBe(0)
    expect(result({ ...meta, rwkv: null }).pairs.length).toBe(0)
    expect(dayKey(Date.UTC(2026, 11, 31, 23), 7200)).toBe('2027-01-01')
  })
  it('preserva os dados das seis abas ao projetar a seleção e mudar o período', () => {
    const meta = JSON.stringify({
      previous: old().stamp, previousDue: now, previousId: '1', at: now, targetAt: now,
      fsrs: 0.83, rwkv: 0.61, target: 90, model: 'fsrs7', instant: 'sm113-int8',
      offset: 3600, new: false,
    })
    const full = [
      { ...error, stability: 2.5, reviewMeta: meta },
      { ...old(), duration: 300, stability: 1.5, reviewMeta: undefined },
      { ...ok, stability: 2, reviewMeta: undefined },
    ]
    const projected = unpackStatistics(full.map((r) => [
      r.id, r.card, r.stamp, r.grade, r.duration, r.due, r.stability, r.reviewMeta ?? null,
    ]))
    expect(projected).toEqual(full)
    const report = analyze(cards, projected, now, now + day)
    expect(report).toEqual(analyze(cards, [...full].reverse(), now, now + day))
    expect(report.models).toBe(report.models)
    expect(report.median).toBe(1100)
    expect(report.pairs).toEqual([{ id: 'a', f: 0.83, w: 0.61, y: 0 }])
    expect(report.valid).toHaveLength(1)
    expect(analyze(cards, projected, now + day, now + 2 * day).total).toBe(0)
    expect(analyze(cards, projected, 0, now + day).total).toBe(3)
    expect(() => unpackStatistics([['incompleto']])).toThrow()
    expect(() => unpackStatistics([['id', 'a', now, 3, 0, now, 1, {}]])).toThrow()
  })
  it('mantém os dias de cada resposta em mudanças de fuso e empates', () => {
    const at = Date.UTC(2026, 11, 31, 23, 15)
    const rows = [-10800, 7200, -10800].map((offset, i) => ({
      id: String(i), card: 'a', stamp: at, grade: 3, due: at + day,
      reviewMeta: JSON.stringify({ offset, previous: 0 }),
    }))
    const report = analyze(cards, rows.reverse(), 0, at)
    expect(report.activity).toEqual(new Map([['2026-12-31', 2], ['2027-01-01', 1]]))
    expect(report.events.map(r => r.id)).toEqual(['0', '1', '2'])
  })
  it('calcula log loss, RMSE e UM+ com diferenças de sinal e tamanho de grupo', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      id: '' + i,
      f: 0.9,
      w: 0.82,
      y: Number(i < 82),
    }))
    const [f, w] = scoreModels(rows)
    expect(f.rmse).toBeCloseTo(0.08, 8)
    expect(f.um).toBeCloseTo(0.08, 8)
    expect(w.um).toBeCloseTo(0, 8)
    expect(f.loss!).toBeGreaterThan(w.loss!)
    const split = scoreModels([
      { id: 'a', f: 0, w: 1, y: 1 },
      { id: 'b', f: 1, w: 0, y: 0 },
    ])
    expect(split[0].um).toBe(1)
    expect(Number.isFinite(split[0].loss)).toBe(true)
    expect(scoreModels([])[0].rmse).toBeNull()
  })
})

it('distingue histórico ausente, recalculado e políticas incompatíveis', () => {
  const stamp = now - 2 * day
  const prev = { id: 'base', stamp, grade: 3, card: 'a', due: now }
  const metrics = (x: object) =>
    analyze(
      cards,
      [
        prev,
        {
          id: 'nova',
          stamp: now,
          grade: 3,
          card: 'a',
          reviewMeta: JSON.stringify({
            previous: stamp,
            previousDue: now,
            at: now,
            targetAt: now,
            offset: 0,
            fsrs: 0.8,
            rwkv: 0.6,
            model: 'fsrs7',
            instant: 'sm113-int8',
            ...x,
          }),
        },
      ],
      0,
      now,
    )
  expect(metrics({}).unknown).toBe(1)
  expect(metrics({ reconstructed: true }).excluded.reconstructed).toBe(1)
  expect(metrics({ policy: 'android-fsrs6-v1' }).excluded.version).toBe(1)
  expect(metrics({ previousId: 'cancelada' }).excluded.history).toBe(1)
  expect(metrics({ previousId: 'cancelada' }).expected.n).toBe(0)
  expect(metrics({ policy: 'android-fsrs6-v1' }).expected.n).toBe(0)
  expect(metrics({}).expected).toEqual({ n: 1, correct: 1, sum: 0.8 })
  expect(readScope('review-set:invalido')).toBeUndefined()
})

it('respeita o dia local gravado mesmo depois de mudar de fuso e rejeita dados inválidos', () => {
  const t = Date.UTC(2026, 1, 1, 23)
  const event = (at: number, offset: number, previous: number) => ({
    id: String(at),
    stamp: at,
    card: 'a',
    grade: 3,
    due: at + day,
    reviewMeta: JSON.stringify({ at, previous, offset, previousDue: previous + day, new: !previous }),
  })
  const rows = [event(t, 0, 0), event(t + 3600000, 7200, t)]
  expect(analyze(cards, rows, 0, t + day).valid).toHaveLength(1)
  expect(
    analyze(
      cards,
      [
        { ...rows[0], grade: 0 },
        { ...rows[1], reviewMeta: '{"previous":1e20,"offset":0}' },
      ],
      0,
      t + day,
    ).total,
  ).toBe(1)
})
it('aplica as doze vagas já usadas antes do limite diário de vinte e respeita a virada do dia', () => {
  const all = Array.from({ length: 42 }, (_, i) => ({
    ...card(String(i), 'N4', 42 - i),
    reps: i < 12 ? 1 : 0,
    due: i < 12 ? now + day * 3 : 0,
  }))
  const reviews = all.slice(0, 12).map((c) => ({ id: c.id, card: c.id, stamp: now - 30000, grade: 3 }))
  const db = { ...initial, cards: all, reviews: [...reviews, reviews[0]] }
  const opts = { newDaily: 20, limit: 0, newOrder: 'frequency' } as const
  expect(scheduled(db, all, now, opts, () => opts).map((c) => c.id)).toEqual([
    '41',
    '40',
    '39',
    '38',
    '37',
    '36',
    '35',
    '34',
  ])
  expect(scheduled(db, all, now + day, opts, () => opts)).toHaveLength(20)
})
