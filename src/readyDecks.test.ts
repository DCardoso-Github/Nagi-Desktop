import { expect, it } from 'vitest'
import { initialDecks } from './readyDecks'
import { levels } from './jlpt'

it('preserva o conteúdo dos baralhos prontos e a posição dos destaques', () => {
  expect(new Set(initialDecks.map((c) => c.ref)).size).toBe(123)
  expect(initialDecks).toHaveLength(123)
  for (const level of levels)
    for (const kind of ['term', 'grammar'])
      expect(initialDecks.some((a) => a.kind === kind && a.labels === level)).toBe(true)
  for (const c of initialDecks) {
    expect(c.offset16, c.ref).toBeGreaterThanOrEqual(0)
    expect(c.sentence.slice(c.offset16, c.offset16 + c.target.length)).toBe(c.target)
    expect(c.definition.trim()).not.toBe('')
  }
})
