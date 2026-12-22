import { testWork } from '../scripts/work.fixture'
import { describe, it, expect } from 'vitest'
import { type Entry, type Card } from './core'
import { glossary } from './glossary'
import { senses, entryContext, destination } from './mining'
import { cycle, lexicalForms, dictionaryFlow } from './senseNavigation'

const word: Entry = {
  term: '使う',
  reading: 'つかう',
  kind: 'term',
  source: '国語',
  definition: '',
  ref: 'a',
}
const sample =
  'つか・う【使う】\n［動］\n① 人を働かせる。「人を―」\n② 道具を用いる。「筆を―」「器を―」\n③ 手段。\n④ 動かす。\n⑤ 注意。\n⑥ 消費。\n⑦ 行為。\n⑧ 保つ。\n「古い例」〈出典〉\n→用いる\n[可能]つかえる'
const all = senses([{ ...word, definition: sample }])

describe('Acepções e exemplos', () => {
  it('preserva a numeração e separa frases, atribuições e notas do verbete', () => {
    expect(all).toHaveLength(8)
    expect(all.map((e) => glossary(e).number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(glossary(all[1]).body).toBe('道具を用いる。')
    expect(all[1].details?.examples.map((e) => e.text)).toEqual(['「筆を―」', '「器を―」'])
    expect(all[7].details?.examples[0].text).toBe('「古い例」〈出典〉')
    expect(all.flatMap((e) => e.entryNotes || [])).toEqual(['→用いる\n[可能]つかえる'])
    expect(all[7].definition).not.toContain('→')
    expect(all[7].previousDefinition).toContain('つかえる')
  })
  it('não separa uma citação usada como explicação ou uma remissão sem definição', () => {
    for (const definition of [
      '「例」の一つ。',
      '別の意味。「使う」ともいう。',
      'つか・う【使う】\n→用いる',
      '① 最初\n② 次\n① 別の項',
    ]) {
      expect(senses([{ ...word, definition }])).toEqual([{ ...word, definition }])
    }
  })
  it('reconstrói os marcadores isolados de bancos estruturados sem dividir subitens', () => {
    const list = senses([
      {
        ...word,
        definition:
          '【 · 使う · 】 · （他五） · ㊀ · 用いる。 · 「筆を · ━ · 」 · ㊁ · ㋐手段。㋑方法。',
      },
    ])
    expect(list.map((e) => glossary(e).body)).toEqual(['用いる。', '㋐手段。㋑方法。'])
    expect(list[0].details?.examples[0].text).toBe('「筆を━」')
    expect(list[1].ref).toBe('a#2')
  })
  it('reconhece o cartão antigo com citação e deixa a frase da obra na nova captura', () => {
    const cap = { work: testWork, offset16: 2, pos: 0, target: '使', sentence: '筆を使う。' }
    const ctx = entryContext(cap, { ...all[1], surface: '使う' }, '使', 2, false)
    expect(ctx.definition).toBe('［動］\n② 道具を用いる。')
    expect(ctx.target).toBe('使う')
    const prev: Card = {
      ...ctx,
      id: '1',
      created: 0,
      deck: 'Imersão',
      word_audio: '',
      word_synth: 1,
      mastery: '',
      due: 0,
      reps: 0,
      stability: 0,
      last_review: 0,
      definition: '［動］\n② 道具を用いる。「筆を―」「器を―」',
    }
    expect(destination([prev], [], cap, ctx, prev.deck).card).toBe(prev)
    expect(
      destination([prev], [], cap, entryContext(cap, all[0], '使', 2, false), prev.deck).card,
    ).toBeUndefined()
  })
})
describe('Navegação por dicionário', () => {
  const other = { ...word, source: 'JMdict', ref: 'b', definition: 'to use · to employ' }
  const flow = dictionaryFlow([
    ...all,
    other,
    { ...other, term: '遣う', ref: 'c' },
    { ...word, reading: 'べつ', ref: 'd' },
  ])
  const groups = flow.forms
  it('exibe cada dicionário na sequência e mantém todos os sentidos juntos', () => {
    expect(groups.map((f) => f.term)).toEqual(['使う', '使う', '遣う'])
    expect(flow.groups.map((g) => g.source.name)).toEqual(['国語', 'JMdict', '国語', 'JMdict'])
    expect(flow.groups[0].source.items).toEqual(all)
    expect(flow.items.map((e) => e.ref)).toEqual([...all.map((e) => e.ref), 'b', 'd', 'c'])
    expect(cycle(flow.items, all.length - 1, 1)).toBe(other)
    expect(cycle(flow.items, all.length, -1)).toBe(all.at(-1))
  })
  it('normaliza kana sem fundir grafias ou definições de dicionários diferentes', () => {
    const forms = lexicalForms([word, { ...other, reading: 'ツカウ' }])
    expect(forms).toHaveLength(1)
    expect(forms[0].sources).toHaveLength(2)
  })
  it('distingue as classes numeradas mesmo quando as acepções recomeçam em ①', () => {
    const rows = senses([
      { ...word, definition: '食ぶ\n1️⃣［動バ四］\n① 甲\n② 乙\n2️⃣［動バ下二］\n① 丙\n② 丁' },
    ])
    expect(rows).toHaveLength(4)
    expect(new Set(rows.map((r) => r.ref)).size).toBe(4)
    expect(rows[2].heading).toContain('動バ下二')
  })
  it('usa a leitura com maior cobertura para o mesmo lema e respeita a ordem das fontes', () => {
    const forms = lexicalForms([{ ...word, reading: 'べつ' }, word, other])
    expect(forms[0].reading).toBe(word.reading)
    expect(forms[0].sources.map((s) => s.name)).toEqual(['国語', 'JMdict'])
  })
  it('mantém a palavra inteira em primeiro lugar e ordena as leituras do kanji separado', () => {
    const char = { ...word, term: '食', surface: '食', reading: 'しょく' }
    const forms = lexicalForms([
      { ...word, term: '食べる', reading: 'たべる', surface: '食べたい' },
      { ...char, reading: 'け' },
      char,
      { ...char, source: 'B' },
    ])
    expect(forms.map((f) => [f.surface, f.reading])).toEqual([
      ['食べたい', 'たべる'],
      ['食', 'しょく'],
      ['食', 'け'],
    ])
  })
  it('mantém uma ilustração do verbete uma só vez', () => {
    const images = [{ id: 1, caption: 'test', icon: false }]
    const split = senses([{ ...word, definition: sample, images }])
    expect(split.flatMap((s) => s.images || [])).toEqual(images)
    expect(split.filter((e) => e.heading)).toHaveLength(1)
  })
  it('as setas dão a volta em cada lista independentemente', () => {
    expect(cycle(all, 0, -1)).toBe(all[7])
    expect(cycle(groups, 2, 1)).toBe(groups[0])
  })
})
