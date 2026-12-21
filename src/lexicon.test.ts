import { describe, expect, it } from 'vitest'
import { readings, type MetaItem } from './pitch'
import { dictionaryFlow } from './senseNavigation'
import { senses, wholeArticle } from './mining'
import type { Entry } from './core'

const pitch = (dict: string, reading: string, ...values: number[]): MetaItem => ({
  dict,
  kind: 'pitch',
  info: JSON.stringify({ reading, pitches: values.map((position) => ({ position })) }),
})
const freq = (dict: string, reading: string, frequency: unknown): MetaItem => ({
  dict,
  kind: 'freq',
  reading,
  info: JSON.stringify({ reading, frequency }),
})

describe('Dicionários importados', () => {
  it('prefere o padrão atestado por mais fontes e isola outras leituras', () => {
    const rows = [
      pitch('NHK', 'カノジョ', 0, 0, 1),
      pitch('A', 'かのじょ', 1, 4),
      pitch('B', 'かのじょ', 1),
      pitch('C', 'かのじょ', 3),
      pitch('D', 'かれ', 2),
    ]
    expect(readings(rows, 'かのじょ').accents).toEqual([
      [1, ['NHK', 'A', 'B']],
      [0, ['NHK']],
      [3, ['C']],
    ])
  })
  it('mantém as anotações fonéticas e usa NHK como desempate', () => {
    const meta = {
      kind: 'pitch',
      dict: 'NHK',
      info: JSON.stringify({
        reading: 'あめ',
        pitches: [{ position: 1, nasal: [2], devoice: [1], tags: ['名'] }],
      }),
    }
    const data = readings([pitch('A', 'あめ', 0), meta], 'アメ')
    expect(data.accents[0][0]).toBe(1)
    expect(Array.from(data.annotations.get(1)!)[0]).toContain('nasalização 2')
  })
  it('guarda valores distintos e separa kanji, grafia, leitura e nível', () => {
    const rows = [
      freq('BCCWJ', 'なま', 156),
      freq('BCCWJ', 'ナマ', 217),
      freq('BCCWJ', 'なま', 217),
      freq('BCCWJ', 'き', 19),
      freq('JLPT', 'なま', 3),
      freq('JPDB Kanji Freq', '', 20),
      freq('JPDB', 'なま', { value: 12, displayValue: '12, 210㋕' }),
      freq('JPDB', '', 45),
    ]
    const data = readings(rows, 'なま')
    expect(data.frequencies).toEqual([
      ['BCCWJ', '156 · 217'],
      ['JPDB', '12, 210㋕ · 45'],
    ])
    expect(data.records[1].kanji).toBe(true)
    expect(data.records[2].general).toEqual(['45'])
  })
  it('mantém a fonte e todas as acepções no cartão de adição direta', () => {
    const item: Entry = {
      kind: 'term',
      term: '朝',
      reading: 'あさ',
      source: '甲',
      ref: 'id1',
      definition: '① 一。\n② 二。',
    }
    const flow = dictionaryFlow(
      senses([item, { ...item, reading: 'アサ', ref: 'id2', source: '乙', definition: '三。' }]),
    )
    expect(flow.forms).toHaveLength(1)
    const card = wholeArticle(flow.groups[0].source.items)
    expect(card.source).toBe('甲')
    expect(card.definition).toContain('一。')
    expect(card.definition).toContain('二。')
    expect(card.definition).not.toContain('三。')
  })
})
