import { describe, it, expect } from 'vitest'
import { lexicalForms } from './senseNavigation'
import type { Entry } from './core'
import { dictionaryText, rubyParts, glossary, positionPane, formLabel } from './glossary'
it('prefere a lateral da coluna vertical e deixa todo o trecho descoberto', () => {
  const column = { left: 970, right: 1030, top: 105, bottom: 275 }
  const popup = positionPane(1920, 1080, false, column, true)
  expect(popup.left + popup.width <= column.left || popup.left >= column.right).toBe(true)
  expect(positionPane(1920, 1080, false, column).top).toBeGreaterThan(column.bottom)
})
const word: Entry = {
  term: '歩く',
  reading: 'あるく',
  definition: '［動カ五（四）］\n① 足を動かす。「山を歩く」',
  source: 'A',
  ref: 'one',
  kind: 'term',
}
describe('dictionary presentation', () => {
  it('leaves okurigana outside ruby', () => {
    expect(rubyParts('使う', 'つかう')).toEqual([{ base: '使', kana: 'つか' }, { base: 'う' }])
    expect(rubyParts('取り引き', 'とりひき')).toEqual([
      { base: '取', kana: 'と' },
      { base: 'り' },
      { base: '引', kana: 'ひ' },
      { base: 'き' },
    ])
    expect(rubyParts('普通', 'ふつう')).toEqual([{ base: '普通', kana: 'ふつう' }])
  })
  it('does not assign readings to ambiguous individual kanji', () => {
    expect(rubyParts('行き来', 'ゆきき')).toEqual([{ base: '行き来', kana: 'ゆきき' }])
    expect(rubyParts('行く', 'いった')).toEqual([{ base: '行く', kana: 'いった' }])
    expect(rubyParts('朝', 'あさ ちょう')).toEqual([{ base: '朝' }])
  })
  it('separates class, sense number and text without touching stored fields', () => {
    expect(glossary(word)).toEqual({ tag: '動カ五（四）', number: 1, body: '足を動かす。「山を歩く」' })
    expect(word.definition).toContain('①')
    expect(glossary({ ...word, definition: '❷ · 空 · を見上げる。' })).toMatchObject({
      number: 2,
      body: '空を見上げる。',
    })
    expect(glossary({ ...word, definition: 'to walk · to travel' }).body).toBe('to walk · to travel')
  })
  it('preserves dictionary priority and groups the corresponding reading first', () => {
    const items = [
      word,
      { ...word, source: 'B', reading: 'ありく', ref: 'two' },
      { ...word, source: 'B', ref: 'three' },
    ]
    const [match, other] = lexicalForms(items)
    expect(other.reading).toBe('ありく')
    const groups = match.sources
    expect(groups.map((g) => g.name)).toEqual(['A', 'B'])
    expect(groups[1].items[0].ref).toBe('three')
    expect(items[1].ref).toBe('two')
  })
  it('shows only supported inflection hints', () => {
    expect(formLabel('歩いた', '歩く')).toBe('Passado')
    expect(formLabel('使われてきた', '使う')).toContain('Passiva')
    expect(formLabel('普通', '普通')).toBe('')
  })
  it('keeps the popup in view and next to the selected word whenever there is room', () => {
    const a = { left: 115, right: 170, top: 275, bottom: 300 }
    for (const wide of [false, true]) {
      const rect = positionPane(1320, 848, wide, a)
      expect(rect.left).toBeGreaterThan(a.right)
      expect(rect.left + rect.width).toBeLessThan(1320)
      const below = positionPane(1000, 800, wide, { left: 400, right: 450, top: 60, bottom: 85 })
      expect(below.top).toBeGreaterThan(85)
      const above = positionPane(1024, 800, wide, { left: 470, right: 500, top: 754, bottom: 789 })
      expect(above.top + above.height).toBeLessThan(754)
    }
  })
})

it('cleans indexed HTML and keeps the original ruby readings as text', () => {
  expect(dictionaryText('<ruby>伝<rt>でん</rt>聞<rt>ぶん</rt></ruby><br>「行くって」')).toBe(
    '伝（でん）聞（ぶん）\n「行くって」',
  )
  expect(
    dictionaryText('&lt;b&gt;意味&lt;/b&gt;<script>bad()</script>\nhttps://example.org/dict#1'),
  ).toBe('意味')
  expect(dictionaryText('3 < 5 > 1')).toBe('3 < 5 > 1')
})

it('hides index navigation and ads while retaining examples and literal prose', () => {
  const entry =
    '〜って\r\n google.com/search?q=って〈<ruby>伝<rt>でん</rt></ruby>〉 文法解説 \n (adsbygoogle = window.adsbygoogle || []).push({});\n · nihongo kyoushi link\n\n例文\n「友達だって」'
  expect(dictionaryText(entry)).toBe('〜って\n\n例文\n「友達だって」')
  expect(dictionaryText('www.example.com/dict\n例文\n3 < 4')).toBe('例文\n3 < 4')
})
