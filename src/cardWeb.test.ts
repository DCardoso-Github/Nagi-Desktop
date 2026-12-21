import { describe, it, expect } from 'vitest'
import { type Card, type Example } from './core'
import {
  characters,
  pronunciation,
  groupTerms,
  indexCards,
  linksFor,
  expressions,
  kanjiProgress,
  references,
  gallery,
} from './cardWeb'
import { glossRows, glossPreview } from './CardAppearance'

const card = (id: string, term: string, reading: string, extra: Partial<Card> = {}): Card =>
  ({ id, term, reading, definition: '', related: '', deck: 'Imersão', reps: 0, ...extra }) as Card

describe('Kanji Web', () => {
  it('separa termos idênticos em sub-baralhos diferentes', () => {
    const a = card('a', '海', 'うみ', { deck: 'Nagi::N3' })
    const b = card('b', '海', 'うみ', { deck: 'Nagi::N4' })
    const c = card('c', '海', 'うみ', { deck: 'Nagi::N3' })
    expect(groupTerms([a, b, c], true)).toEqual([[a, c], [b]])
  })

  it('agrupa grafias, não confunde homófonos nem troca a ordem da fila original', () => {
    const list = [
      card('1', '生', 'セイ', { anki: 'writing' }),
      card('2', '性', 'せい'),
      card('3', '生', 'なま'),
    ]
    const before = [...list],
      ix = indexCards(list)
    expect(groupTerms(list, true).map((g) => g.map((c) => c.id))).toEqual([['3', '1'], ['2']])
    expect(ix.terms.get('生')?.map((c) => c.id)).toEqual(['3', '1'])
    expect(ix.kana.get('せい')?.map((c) => c.id)).toEqual(['1', '2'])
    expect(pronunciation(card('k', 'セイ', ''))).toBe('せい')
    expect(groupTerms(list, false).flat()).toEqual(before)
    expect(list).toEqual(before)
  })
  it('mantém todas as mídias do contexto, inclusive quando uma nota tem mais de um exemplo', () => {
    const cards = [card('a', '弱点', 'じゃくてん'), card('b', '弱点', 'じゃくてん')]
    const examples = [
      { card: 'a', image: 'a', sentence: '1', voice: 'a' },
      { card: 'b', image: 'b', sentence: '2', voice: 'b' },
      { card: 'a', image: 'c', sentence: '3', voice: 'c' },
    ] as Example[]
    expect(gallery(cards, examples).map((s) => [s.card.id, s.i, s.ex?.voice, s.ex?.image])).toEqual([
      ['a', 0, 'a', 'a'],
      ['a', 1, 'c', 'c'],
      ['b', 0, 'b', 'b'],
    ])
  })
  it('cria atalhos nos dois sentidos e mantém referências que ainda não têm cartão', () => {
    const a = card('a', '弱点', 'じゃくてん', {
        related: '短所、弱み;短所',
        definition: '→欠点［用法］',
      }),
      b = card('b', '欠点', 'けってん')
    const index = indexCards([a, b])
    expect(linksFor(index, a).map((e) => e.term)).toEqual(['短所', '弱み', '欠点'])
    expect(linksFor(index, b)[0].cards[0]).toBe(a)
    expect(expressions('夜，月；雨,晴れ、雪;雪')).toEqual(['夜', '月', '雨', '晴れ', '雪'])
    expect(references('「例」⇔彼／彼氏。')).toEqual(['彼', '彼氏'])
  })
  it('conta cada kanji e cada termo uma vez e exige domínio de todas as notas', () => {
    const a = card('a', '高校', 'こうこう', { mastery: 'Dominado' })
    expect(characters('𠮷高い高校')).toEqual(['𠮷', '高', '校'])
    expect(
      kanjiProgress([
        a,
        { ...a, id: 'b', mastery: 'Novo' },
        card('c', '高', 'たか', { mastery: 'Dominado' }),
      ]),
    ).toEqual({ known: 1, total: 2 })
  })
})

describe('Modelos de definição', () => {
  it('padroniza acepções circuladas, tags, teclas e variantes de largura completa', () => {
    const text =
      'じゃく‐てん【弱点】\n① 十分でない点。欠点。\n「この機械には弱点がある」\n\n② 後ろ暗いところ。弱み。\n「政敵の弱点を握る」\n→欠点［用法］'
    const numbered = text.replace('①', '1. 1️⃣').replace('②', '２． ②')
    expect(glossRows(text)).toEqual(glossRows(numbered))
    expect(
      glossRows(text)
        .filter((r) => r.n)
        .map((r) => r.n),
    ).toEqual(['1', '2'])
    expect(glossPreview(text)).toBe('十分でない点。欠点。 · 後ろ暗いところ。弱み。')
    expect(glossRows('⑩ 十。⑪ 十一。')).toMatchObject([
      { n: '10', body: '十。' },
      { n: '11', body: '十一。' },
    ])
    expect(glossRows('❶［名］語')).toEqual([{ n: '1', tag: '［名］', body: '語' }])
    expect(glossRows('3.14 と 2025. 年')[0].body).toBe('3.14 と 2025. 年')
  })
})
