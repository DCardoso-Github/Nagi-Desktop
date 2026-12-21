import { expect, it, describe } from 'vitest'
import { applyMeasurements, type Alignment } from './narration'
import { glossRows } from './CardAppearance'

const base: Alignment = {
  engine: 'Teste',
  anchored: 4,
  check: [],
  inferred: [1, 2],
  rows: ['前', '海', '空', '後'].map((body, i) => ({ body, s: i, e: i + 1 })),
}
const one = { s: 1.2, e: 1.85, method: 'silence' as const }
const two = { s: 1.85, e: 2.99, method: 'tokens' as const }
const run = (
  data: Alignment = base,
  measured: Parameters<typeof applyMeasurements>[1]['measured'] = { 1: one, 2: two },
) => applyMeasurements(data, { device: 'CUDAExecutionProvider', measured })

describe('Medições da narração', () => {
  it('mantém os limites confirmados e só troca os tempos estimados', () => {
    const result = run(base, { 0: one, 1: one, 2: two, 3: two })
    expect(result).toMatchObject({
      measured: [1, 2],
      inferred: [],
      rows: [
        base.rows[0],
        { body: '海', s: 1.2, e: 1.85 },
        { body: '空', s: 1.85, e: 2.99 },
        base.rows[3],
      ],
    })
    expect(base.rows[1].s).toBe(1)
    expect(run(result)).toEqual(result)
  })
  it('descarta o bloco se a evidência estiver incompleta, fora da janela ou sobreposta', () => {
    for (const data of [
      { 1: one },
      { 1: one, 2: { ...two, s: 1.8 } },
      { 1: one, 2: { ...two, e: 3.2 } },
      { 1: { ...one, s: NaN }, 2: two },
    ]) {
      expect(run(base, data)).toMatchObject(base)
    }
  })
  it('respeita intervalos sem narração e pendentes de conferência', () => {
    expect(run({ ...base, check: [1] }).inferred).toEqual([1, 2])
    expect(run({ ...base, rows: base.rows.map((r, i) => ({ ...r, skip: i === 2 })) }).inferred).toEqual([
      1, 2,
    ])
  })
})
it('preserva acepções e notas e apresenta a numeração uma vez', () => {
  const value = '1. 1️⃣ ［代］ 彼女。\n\n2. 2️⃣ [名] 「例」\n［補説］注記\n2025. 年'
  expect(glossRows(value)).toEqual([
    { n: '1', tag: '［代］', body: '彼女。' },
    { n: '2', tag: '[名]', body: '「例」' },
    { tag: '［補説］', body: '注記' },
    { body: '2025. 年' },
  ])
})
