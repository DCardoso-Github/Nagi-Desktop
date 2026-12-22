import { expect, it } from 'vitest'
import { passageIndex, findPassages, resolvePosition } from './readerContext'
import { cardCitation } from './partPlan'
import type { Work } from './core'
import { joinedCues, clipWindow } from './subtitleRange'

it('identifica cada ocorrência no texto de origem em UTF-16', () => {
  const body = '朝の練習の後、𠮷田はまた練習した。'
  const hits = findPassages(passageIndex([{ index: 8, body }]), '練習', 0)
  expect(hits.map((h) => h.start)).toEqual([2, body.lastIndexOf('練習')])
  for (const hit of hits) expect(hit.body.slice(hit.start, hit.end)).toBe('練習')
})

it('mantém dakuten, handakuten, espaços e grafemas durante a busca', () => {
  const body = 'は・ば・ぱ・ﾊﾞ・は\u3099・ガ ッ コ ウ'
  const find = (query: string) =>
    findPassages(passageIndex([{ index: 8, body }]), query, 0).map((h) => body.slice(h.start, h.end))
  expect(find('は')).toEqual(['は'])
  expect(find('ば')).toEqual(['ば', 'ﾊﾞ', 'は\u3099'])
  expect(find('ぱ')).toEqual(['ぱ'])
  expect(find('がっこう')).toEqual(['ガ ッ コ ウ'])
})

it('distingue páginas discretas de segundos e impede posições inválidas', () => {
  expect(resolvePosition(1.2, 3, false)).toBe(false)
  expect(resolvePosition(1.2, 3, true)).toBe(true)
  expect(resolvePosition(3, 3, false)).toBe(false)
  expect(resolvePosition(-1, 3, true)).toBe(false)
  expect(resolvePosition(NaN, 3, false)).toBe(false)
  expect(resolvePosition(737, 736, true)).toBe(false)
})

it('mostra apenas o título e a unidade editorial na fonte, mesmo com planos anteriores', () => {
  const book = {
    title: 'メダリスト',
    kind: 'Mangá',
    part: 1,
    position: 32,
    path: 'C:/a.cbz',
    progress: 'Página 33',
  } as Work
  expect(cardCitation(book)).toBe('メダリスト 第1巻')
  expect(cardCitation({ ...book, title: 'メダリスト 第１巻' })).toBe('メダリスト 第１巻')
  expect(cardCitation({ ...book, kind: 'Vídeo', part: 7 })).toBe('メダリスト 第7話')
  expect(
    cardCitation({
      ...book,
      partPlan: JSON.stringify({ title: '雪', axis: 'chapter', number: 2 }),
      kind: 'Novel',
    }),
  ).toBe('雪 第2章')
  expect(cardCitation({ ...book, kind: 'Vídeo', title: 'Medalist S01E07', part: 7 })).toBe('Medalist S01E07')
  expect(
    cardCitation({ ...book, partPlan: JSON.stringify({ title: '雪', axis: 'volume', number: null }) }),
  ).toBe('雪')
  expect(cardCitation({ ...book, part: undefined, title: '雪' })).toBe('雪')
  expect(cardCitation(undefined)).toBe('')
})

it('mantém todos os tempos da seleção de três falas com margens e atraso', () => {
  const lines = [
    { body: '朝の', s: 10, e: 12 },
    { body: '練習を', s: 11, e: 14 },
    { body: '始めた。', s: 14, e: 16 },
  ]
  const joined = joinedCues(lines, { anchor: 2, edge: 0 })!
  const clip = clipWindow(joined.cue, 0.5, 0.2, 0.4)
  expect(clip).toEqual({ s: 10.3, e: 16.9, body: '朝の練習を始めた。' })
})
