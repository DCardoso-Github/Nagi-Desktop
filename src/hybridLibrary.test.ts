import { testWork } from '../scripts/work.fixture'
import { expect, it } from 'vitest'
import { type Work } from './core'
import { libraryDefaults, libraryIndex, libraryRows, queryLibrary, searchKey } from './libraryIndex'
import { collections, editionsOf, groupSummary } from './series'
import { lateral } from './navigation'

const book = (id: string, fields: Partial<Work> = {}): Work => ({
  ...testWork,
  id,
  title: 'メダリスト',
  kind: 'Mangá',
  part: 1,
  path: 'D:/books/メダリスト.cbz',
  fileOnline: 1,
  franchiseId: 'm',
  franchiseTitle: 'Medalist',
  ...fields,
})

it('mostra cada formato da franquia em sua capa sem compartilhar a posição', () => {
  const works = [
    book('m1', { position: 42 }),
    book('a1', { kind: 'Anime', position: 735 }),
    book('n1', { kind: 'Novel', position: 203, franchiseId: null, franchiseTitle: null }),
  ]
  const index = libraryIndex(works, [], '')
  const all = queryLibrary(index, libraryDefaults)
  expect(libraryRows(all, false)).toHaveLength(3)
  const rows = libraryRows(all, true)
  expect(rows).toHaveLength(3)
  expect(
    rows
      .filter((r) => r.franchise)
      .flatMap(r=>r.entries.map(s=>s.resume.position))
      .sort(),
  ).toEqual([42, 735])
  expect(rows.filter(r=>r.shortcut)).toHaveLength(1)
  expect(queryLibrary(index, { ...libraryDefaults, q: 'Medalist' })).toHaveLength(2)
  expect(groupSummary([works[1], works[1]])).toBe('2 episódios')
})
it('duas edições podem ter volume 1 e adaptações homônimas podem ser separadas', () => {
  const works = [
    book('w1', { editionId: 'A' }),
    book('w2', { editionId: 'B' }),
    book('w3', { part: 2, editionId: 'A' }),
  ]
  expect(collections(works, []).map((g) => g.items.length)).toEqual([2, 1])
  const manual = works.map((w) => ({ ...w, adaptationId: w.id, adaptationTitle: '同じ名前' }))
  expect(collections(manual, [])).toHaveLength(3)
  expect(
    collections(
      manual.map((w) => ({ ...w, adaptationId: 'one' })),
      [],
    ),
  ).toHaveLength(1)
})
it('busca por parte exata, pronúncia, pasta, processamento e disponibilidade', () => {
  const index = libraryIndex(
    [
      book('v2', { part: 2, shelves: 'Pasta', processingState: 'done', external: 1 }),
      book('v12', { part: 12, changed: 99 }),
      book('v3', { part: 3, fileOnline: 0 }),
    ],
    [],
    '',
  )
  const options = {
    ...libraryDefaults,
    q: 'Medalist ２',
    shelf: '@Pasta',
    processing: 'Processadas',
    storage: 'Na origem',
  }
  const found = queryLibrary(index, options)
  expect(found[0].resume.id).toBe('v2')
  expect(found[0].items).toHaveLength(3)
  expect(found[0].matchingIds).toEqual(['v2'])
  expect(queryLibrary(index, { ...options, media: 'Indisponíveis' })).toHaveLength(0)
  expect(queryLibrary(index, { ...libraryDefaults, q: 'メダリスト volume ３' })[0].resume.id).toBe('v3')
  expect(queryLibrary(index, { ...libraryDefaults, q: 'Medalist ２' })[0].resume.id).toBe('v2')
  expect(new Set(['は', 'ば', 'ぱ'].map(searchKey)).size).toBe(3)
  expect(searchKey('Ｃａｆé')).toBe('cafe')
})
it('mantém franquias diferentes separadas mesmo com o mesmo título', () => {
  const items = [book('1'), book('2', { franchiseId: 'outra', part: 2 }), book('3', { part: 3 })]
  const rows = libraryRows(collections(items, []), true)
  expect(rows.map((row) => row.franchise)).toEqual(['m', 'outra'])
  expect(rows[0].entries[0].items.map((w) => w.id)).toEqual(['1', '3'])
})
it('preserva os níveis coleção, franquia e ficha no histórico', () => {
  const route = (seed: string) => ({ tab: 'Biblioteca', seed })
  expect(lateral(route(''), route('franchise:m'))).toBe(false)
  expect(lateral(route('franchise:m'), route('id:w1'))).toBe(false)
  expect(lateral(route('id:w2'), route('id:w1'))).toBe(true)
})

it('separa edições homônimas por ID e conserva o ponto de retomada de cada uma', () => {
  const items = [
    book('1', { editionId: 'a', edition: 'Original', changed: 1 }),
    book('2', { editionId: 'b', edition: 'Original', changed: 9, path: 'D:/B/1.cbz' }),
    book('3', { editionId: 'a', edition: 'Original', changed: 3, part: 2 }),
  ]
  const editions = editionsOf(items)
  expect(editions.map(e => e.items.length)).toEqual([2, 1])
  expect(editions.map(e => e.resume.id)).toEqual(['3', '2'])
  expect(new Set(editions.map(e => e.label)).size).toBe(2)
})
