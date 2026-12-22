import { describe, expect, it } from 'vitest'
import { clipOrigin, clipClock, clipWindow, joinedCues, selectLine, validClip } from './subtitleRange'

const lines = [
  { s: 1, e: 2.8, body: '🌸私が' },
  { s: 2.2, e: 4.2, body: '本当に' },
  { s: 4.8, e: 6, body: '私が好き。' },
]
describe('legendas consecutivas', () => {
  it('reúne o intervalo nos dois sentidos com os limites externos de áudio', () => {
    const result = joinedCues(lines, selectLine(selectLine(undefined, 2), 0))!
    expect(result.cue).toEqual({ s: 1, e: 6, body: '🌸私が本当に私が好き。' })
    expect(result).toEqual(joinedCues(lines, { anchor: 0, edge: 2 }))
    expect(result.offsets[2]).toBe(result.cue.body.lastIndexOf('私'))
    expect(clipWindow(result.cue, -0.5, 1, 0.75)).toMatchObject({ s: 0, e: 6.25 })
  })
  it('encurta a seleção, desmarca e ignora índices de outra faixa', () => {
    const start = selectLine(undefined, 0)
    expect(joinedCues(lines, selectLine(selectLine(start, 2), 1))?.cue.body).toBe('🌸私が本当に')
    expect(selectLine(start, 0)).toBeUndefined()
    expect(joinedCues([], start)).toBeUndefined()
  })
  it('preserva falas sobrepostas e espaços em texto latino', () => {
    const result = joinedCues(
      [
        { s: 0, e: 7, body: 'See' },
        { s: 2, e: 3, body: 'you!' },
      ],
      { anchor: 1, edge: 0 },
    )!
    expect(result.cue).toEqual({ s: 0, e: 7, body: 'See you!' })
    expect(result.offsets).toEqual([0, 4])
  })
  it('inclui as margens na validação do limite de 90 s', () => {
    expect(validClip({ s: 2, e: 92, body: '例' })).toBe(true)
    expect(validClip(clipWindow({ s: 2, e: 92, body: '例' }, 0, 1, 0))).toBe(false)
    expect(validClip(clipWindow(lines[0], -4, 0, 0))).toBe(false)
  })
})

it('keeps the source cues and exact interval after reverse selection', () => {
  const rows = ['🌊', '海に', '行く。'].map((body, i) => ({ s: 10 + 2 * i, e: 12 + 2 * i, body }))
  const span = joinedCues(rows, { anchor: 2, edge: 0 })!
  const options = { lead: 0.2, tail: 0.4, delay: 0.5, track: 1, subtitle: 0, duration: 18 }
  const result = clipOrigin(rows, span, options)
  expect(result.clip).toMatchObject({ ...options, start: 10.3, end: 16.9, lines: rows })
  expect(span.offsets).toEqual([0, 2, 4])
  expect(clipClock(result.clip.start)).toBe('0:10,3')
  expect(clipOrigin(rows, span, { ...options, duration: 16 }).clip.end).toBe(16)
  expect(clipOrigin(rows, span, { ...options, duration: Infinity }).clip.duration).toBeUndefined()
})
