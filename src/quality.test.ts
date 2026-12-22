import { expect, it } from 'vitest'
import { speechGain } from './leveling'
import { planPace, studyTrend } from './studyTrend'
import { findPanel } from './panelCrop'

it('limita picos e não eleva o silêncio ou cancela o volume manual', () => {
  const quiet = new Float32Array(1000).fill(0.02)
  expect(speechGain(quiet)).toBe(6)
  expect(speechGain(quiet, 0)).toBe(1)
  expect(speechGain(new Float32Array(1000))).toBe(1)
  quiet[3] = 1
  expect(speechGain(quiet)).toBeLessThan(1)
  expect(
    speechGain(
      quiet.map((x) => x * 0.5),
      0.5,
    ),
  ).toBeCloseTo(speechGain(quiet))
})
it('compara dias locais sem contar uma sessão futura ou atribuir acertos a dias vazios', () => {
  const now = new Date(2026, 11, 22, 14).getTime(),
    day = 86400000
  const data = {
    sessions: [0, 1, 8, -1].map((n) => ({
      work: 'w',
      note: '',
      manual: 0,
      id: String(n),
      stamp: now - n * day,
      seconds: 60,
      pages: 4,
    })),
    reviews: [1, 4].map((grade) => ({ stamp: now, card: 'c', grade })),
  }
  const { current, previous } = studyTrend(data, 7, now)
  expect(current).toMatchObject({ active: 2, minutes: 2, pages: 8, accuracy: 50 })
  expect(previous).toMatchObject({ active: 1, minutes: 1, pages: 4, accuracy: null })
  expect(planPace(100, '2026-12-25', now)).toEqual({ days: 3, pace: 34 })
  expect(planPace(2, '2026-12-21', now)).toBeUndefined()
})
it('separa divisórias pretas interrompidas em páginas com retícula', () => {
  const w = 600,
    h = 330,
    ink = new Uint8Array(w * h).fill(2)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if ((x >= 184 && x < 192) || (x >= 360 && x < 368 && y < 160)) ink[y * w + x] = 1
    }
  const box: [number, number, number, number] = [225, 195, 275, 274]
  const [left, top, right, bottom] = findPanel(w, h, ink, box)
  expect(left).toBe(192)
  expect(right).toBe(360)
  expect(top).toBeLessThanOrEqual(box[1])
  expect(bottom).toBeGreaterThanOrEqual(box[3])
})
it.each([0, 1])('separa divisão oblíqua de cor %i preservando o texto', (color) => {
  const w = 480,
    h = 300,
    ink = new Uint8Array(w * h).fill(2)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (Math.abs(x - 200 - 0.24 * y) < 6) ink[y * w + x] = color
  const [, t, r, b] = findPanel(w, h, ink, [78, 50, 139, 211])
  expect(r).toBeGreaterThan(204)
  expect(r).toBeLessThan(267)
  expect(t).toBeLessThanOrEqual(50)
  expect(b).toBeGreaterThanOrEqual(211)
})
