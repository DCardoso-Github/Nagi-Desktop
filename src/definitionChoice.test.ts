import { expect, it } from 'vitest'
import type { Entry } from './core'
import { definitionChoices, selectedArticle } from './definitionChoice'
import { wholeArticle } from './mining'

const word = { term: '携帯', reading: 'けいたい', kind: 'term' }
const first: Entry = {
  ...word,
  source: '甲',
  ref: 'a',
  definition: 'けい・たい【携帯】\n［名］\n① 持つ。「水を携帯する」\n② 電話。\n③ 三番。',
}
const next: Entry = { ...first, ref: 'b', source: '乙', reading: 'ケイタイ', definition: '手元に置く。' }

it('prioriza a leitura e a fonte da ficha e separa homófonos', () => {
  const items = definitionChoices(
    [{ ...first, term: '形態' }, first, next, { ...first, reading: 'べつ' }],
    word,
    '乙',
  )
  expect(items.map((row) => row.source.name)).toEqual(['乙', '甲', '甲', '甲'])
  expect(items[0].form.term).toBe('携帯')
  expect(items[0].source.items).toHaveLength(1)
  expect(items[1].source.items).toHaveLength(3)
})

it('mantém o cabeçalho uma vez e a ordem do dicionário na seleção parcial', () => {
  const [
    {
      source: { items },
    },
  ] = definitionChoices([first], word, '')
  expect(selectedArticle(items, []).definition).toEqual(wholeArticle(items).definition)
  const partial = selectedArticle(items, [2, 1]).definition
  expect(partial).toBe('けい・たい【携帯】\n［名］\n② 電話。\n\n③ 三番。')
  expect(selectedArticle(items, [0]).definition).toContain('「水を携帯する」')
  expect(selectedArticle(items, [0]).definition).not.toContain('電話')
})

it('preserva os exemplos e notas do dicionário sem criar acepções extras', () => {
  const entry = {
    ...next,
    details: {
      examples: [{ text: '持つ', translation: 'segurar', lang: 'ja' }],
      notes: ['注'],
      tags: ['名'],
    },
  }
  const [{ source }] = definitionChoices([entry, { ...entry, definition: ' ' }], word, '')
  expect(selectedArticle(source.items, []).definition).toBe('名\n手元に置く。\n持つ\nsegurar\n注')
  expect(definitionChoices([], word, '')).toHaveLength(0)
})
