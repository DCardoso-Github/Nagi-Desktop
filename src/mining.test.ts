import { testWork } from '../scripts/work.fixture'
import { senses, visibleArticle, wholeArticle } from './mining'
import { describe, expect, it } from 'vitest'
import { type Card, type Entry, type Example } from './core'
import { positionPane } from './glossary'
import { destination, entryContext } from './mining'
import { morae, contour, readings } from './pitch'
describe('quick mining', () => {
  const cap = { work: testWork, offset16: 2, pos: 0, target: '歩', sentence: '歩く歩いた。' }
  const e: Entry = {
    term: '歩く',
    surface: '歩いた',
    reading: 'あるく',
    source: '辞典',
    ref: 'abc',
    kind: 'term',
    definition: 'andar',
  }
  it('separates senses and keeps references inside a sentence', () => {
    const result = senses([{ ...e, definition: 'ある・く【歩く】\n［動］\n① andar\n② percorrer' }])
    expect(result.map((x) => x.definition)).toEqual(['［動］\n① andar', '［動］\n② percorrer'])
    expect(result[0].ref).not.toEqual(result[1].ref)
    expect(senses([{ ...e, definition: '① andar, ver ②' }])).toHaveLength(1)
    expect(senses([{ ...e, definition: '① andar\n③ percorrer' }])).toHaveLength(1)
  })
  const ctx = entryContext(cap, e, cap.target, 2, false)
  it('keeps examples and notes on the whole entry without changing individual senses', () => {
    const split = senses([
      { ...e, term: '弱点', definition: 'じゃくてん【弱点】\n① 弱い。「例」\n② 弱み。\n→欠点' },
    ])
    expect(split).toHaveLength(2)
    const article = wholeArticle(split)
    for (const text of ['①', '②', '例', '欠点']) expect(article.definition).toContain(text)
    expect(split[1].definition).not.toContain('①')
    expect(article.ref).not.toBe(split[0].ref)
  })
  it('grava o cabeçalho uma vez e reconhece cartões completos antigos', () => {
    const heading = 'はき‐だ・す【吐（き）出す】\n［動サ五（四）］'
    const split = senses([{ ...e, term: '吐き出す', definition:
      heading + '\n① 外へ出す。「例」\n② 内から出す。\n③ 支出する。\n④ しゃべる。' }])
    const article = wholeArticle(split)
    expect(article.definition).toBe(heading + '\n① 外へ出す。\n「例」\n\n② 内から出す。\n\n③ 支出する。\n\n④ しゃべる。')
    expect(split[1].definition).toBe(heading + '\n② 内から出す。')
    expect(article.previousDefinition).toContain('2. ' + heading)
    expect(visibleArticle(article.previousDefinition!)).toBe(article.definition)
    expect(visibleArticle(article.definition)).toBe(article.definition)
    const distinct = '甲\n① はじめ\n\n2. 乙\n② つぎ'
    expect(visibleArticle(distinct)).toBe(distinct)
    const context = entryContext(cap, article, cap.target, 2, false)
    const old: Card = {
      ...context, id: 'old', deck: 'D', definition: article.previousDefinition!,
      created: 0, word_audio: '', word_synth: 1, mastery: '', due: 0,
      reps: 3, stability: 2, last_review: 1,
    }
    expect(destination([old], [], cap, context, 'D').card).toBe(old)
  })
  it('keeps targeted occurrence and lemma apart', () => {
    expect(ctx.target).toBe('歩いた')
    expect(ctx.term).toBe('歩く')
    expect(ctx.offset16).toBe(2)
    expect(entryContext(cap, { ...e, surface: '歩く' }, '歩', 2, false).target).toBe('歩')
  })
  it('uses a matching sense, ignores distinct meanings and guards saved examples', () => {
    const c: Card = {
      ...ctx,
      id: '1',
      created: 0,
      deck: 'Imersão',
      mastery: '',
      due: 0,
      reps: 0,
      stability: 0,
      last_review: 0,
      word_audio: '',
      word_synth: 1,
    }
    const ex: Example = {
      ...cap,
      ...ctx,
      work: testWork.id,
      card: '1',
      id: '2',
      image: '',
      voice: '',
      created: 0,
      synth: 1,
    }
    expect(destination([c], [ex], cap, ctx, 'Outro::N4').card).toBeUndefined()
    expect(destination([c], [], cap, ctx, c.deck).label).toBe('Adicionar exemplo')
    expect(destination([c], [ex], cap, ctx, c.deck).saved).toBe(true)
    expect(destination([c], [ex], cap, { ...ctx, definition: 'mover-se' }, c.deck).label).toBe(
      'Adicionar cartão',
    )
    expect(destination([c], [ex], { ...cap, pos: 4 }, ctx, c.deck).saved).toBe(false)
  })
  it('positions the popup inside a small window', () => {
    for (const x of [0, 460, 850])
      for (const y of [58, 340, 620]) {
        const pos = positionPane(860, 630, false, { left: x, right: x + 25, top: y, bottom: y + 28 })
        expect(pos.top).toBeGreaterThanOrEqual(54)
        expect(pos.left).toBeGreaterThanOrEqual(14)
        expect(pos.left + pos.width).toBeLessThan(860)
        expect(pos.top + pos.height).toBeLessThan(630)
      }
  })
})
describe('acento tonal', () => {
  it('groups small kana and keeps long vowels and sokuon', () => {
    expect(morae('きょう')).toEqual(['きょ', 'う'])
    expect(morae('コーヒー')).toHaveLength(4)
    expect(morae('がっこう')).toHaveLength(4)
  })
  it('shows a following particle to distinguish tail and flat accents', () => {
    expect(contour('はな', 0)?.points.map((p) => p.high)).toEqual([false, true, true])
    expect(contour('はな', 2)?.points.map((p) => p.high)).toEqual([false, true, false])
    expect(contour('きょう', 3)).toBeNull()
    expect(contour('あさ', 1)?.type).toBe('Atamadaka')
    expect(contour('あるく', 2)?.type).toBe('Nakadaka')
  })
  it('aggregates matching sources and retains alternate patterns', () => {
    const entries = ['A', 'B'].map((dict) => ({
      dict,
      kind: 'pitch',
      info: JSON.stringify({ pitches: [{ position: 1 }, { position: 0 }] }),
    }))
    expect(readings(entries, 'あさ').accents).toEqual([
      [1, ['A', 'B']],
      [0, ['A', 'B']],
    ])
  })
})
