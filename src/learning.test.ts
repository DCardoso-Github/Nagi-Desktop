import { matchBook } from './textTiming'
import { expect, it } from 'vitest'
import { align, grammarIndex, inspect, srt } from './language'
import { initial, parseSubs, type Card } from './core'
import { all, filtered, tags } from './StudyTools'
import { deckGroups } from './deckGroups'
it('usa o baralho do cartão, mesmo com exemplos de várias origens', () => {
  const card = {
    id: 'a',
    deck: 'Tango::N3',
    term: '海',
    level: 'N5',
    anki: 'context',
    labels: 'N3, N4',
  } as Card
  const db = {
    ...initial,
    cards: [card],
    sources: [
      { id: 'apkg-1', title: 'Tango::N3' },
      { id: 'apkg-2', title: 'Tango::N4' },
    ] as typeof initial.works,
    examples: [
      { card: 'a', work: 'apkg-1' },
      { card: 'a', work: 'apkg-2' },
      { card: 'a', work: 'apkg-1' },
    ] as typeof initial.examples,
  }
  expect(filtered(db, all, 0)).toEqual([card])
  expect(filtered(db, { ...all, deck: 'Tango::N4', kind: 'N4' }, 0)).toEqual([])
  expect(deckGroups(db).examples(card, 'Tango::N4', '')).toEqual([])
  expect(deckGroups(db).examples(card, '', '')).toHaveLength(3)
  const moved = { ...db, cards: [{ ...card, deck: 'Pessoal' }] }
  expect(deckGroups(moved).names).toEqual(['Pessoal'])
  expect(filtered(moved, { ...all, deck: 'Tango::N4' }, 0)).toEqual([])
})
it('cobre fala contraída, forma completa e um falso positivo parecido', () => {
  const scan = grammarIndex([{ term: 'てしまう' }, { term: 'てもいい' }, { term: 'てはいけない' }])
  expect(scan('食べちゃった。')[0]).toMatchObject({ term: 'てしまう', surface: 'ちゃった', at: 2 })
  expect(scan('食べてしまった。')[0].term).toBe('てしまう')
  expect(scan('食べちゃだめ').some((h) => h.term === 'てしまう')).toBe(false)
  expect(scan('読んでもいい？')[0]).toMatchObject({ term: 'てもいい', surface: 'でもいい' })
})
it('agrega ocorrências e informa níveis ambíguos sem duplicar grafias', () => {
  const levels = [
    { term: '今日', reading: 'きょう', level: 'N5' },
    { term: '今日', reading: 'こんにち', level: 'N3' },
    { term: '歩く', reading: 'あるく', level: 'N5' },
  ]
  const hits = inspect(['今日は歩いた。', '今日も。'], levels, [], [])
  expect(hits.find((x) => x.term === '今日')).toMatchObject({ count: 2, level: 'N5 / N3' })
  expect(hits.find((x) => x.term === '歩く')).toMatchObject({ count: 1, surface: '歩いた' })
})
it('preserva marcas medidas e permite exportar e reler SRT', () => {
  const mapped = align(['朝', '夜'], 8, [
    [0, 0.4],
    [3.5, 4.1],
    [7, 8],
  ])
  expect(mapped).toEqual([
    { body: '朝', s: 0.4, e: 3.5 },
    { body: '夜', s: 4.1, e: 7 },
  ])
  expect(parseSubs(srt(mapped))).toEqual(mapped)
})
it('aceita introdução falada e rejeita intervalos vazios', () => {
  expect(align(['海', '空'], 12, [], 4, 10)[0]).toEqual({ body: '海', s: 4, e: 7 })
  expect(() => align(['海'], 20, [], 8, 4)).toThrow()
})
it('uma regra encontra o cartão por etiqueta, erro e obra sem duplicar exemplos', () => {
  const card = { id: 'um', term: '海', labels: 'costa, mar', level: 'N5', reading: 'うみ' } as Card
  const db = {
    ...initial,
    cards: [card],
    reviews: [{ card: 'um', grade: 1, stamp: Date.now() }],
    examples: [
      { work: 'obra', card: 'um' },
      { work: 'obra', card: 'um' },
    ] as typeof initial.examples,
  }
  const r = { ...all, work: 'obra', tag: 'mar', kind: 'N5', mistakes: true }
  expect(filtered(db, r, Date.now())).toEqual([card])
  expect(filtered(db, r, Date.now() + 31 * 86400000)).toEqual([])
  expect(tags('mar, mar, terra')).toEqual(['mar', 'terra'])
})
it('mantém as leituras separadas e sinaliza grafias ambíguas na cobertura', () => {
  const card = { term: '今日', reading: 'きょう', kind: 'term', mastery: 'Dominado' } as Card
  const a = { term: '今日', reading: 'きょう', level: 'N5' }
  const b = { term: '今日', reading: 'こんにち', level: 'N3' }
  const check = (levels: (typeof a)[]) => inspect(['今日も今日。'], levels, [], [card])[0]
  expect(check([a])).toMatchObject({ state: 'Dominado', count: 2 })
  expect(check([b]).state).toBe('Sem cartão')
  expect(check([a, b])).toMatchObject({ state: 'Leitura incerta', count: 2 })
})
it('preserva o prefácio exclusivo da gravação e sinaliza a frase sem narração', () => {
  const ref = ['はじめに', '海のそば', '空は青い'].map((body, n) => ({ s: n * 2, e: n * 2 + 1, body }))
  const result = matchBook(['海のそば。', '省略', '空は青い。'], ref)
  expect(result.anchored).toBe(2)
  expect(result.check).toEqual([1])
  expect(result.rows.map((r) => [r.s, r.e])).toEqual([
    [2, 3],
    [3, 4],
    [4, 5],
  ])
})
it('une duas falas em uma frase e rejeita contagem igual com texto diferente', () => {
  const ref = [
    { body: '波の', s: 0, e: 1 },
    { body: '音。', s: 1, e: 2 },
  ]
  expect(matchBook(['波の音'], ref).rows[0]).toEqual({ body: '波の音', s: 0, e: 2 })
  expect(matchBook(['山', '空'], ref).anchored).toBe(0)
  expect(matchBook(['海', '海'], [{ body: '海', s: 1, e: 2 }]).anchored).toBe(0)
})

it('lista cada obra com cartões uma vez e ignora exemplos órfãos e obras vazias', () => {
  const db = {
    ...initial,
    works: ['a','b','c','d'].map(id=>({id})) as typeof initial.works,
    cards: [{id:'k',deck:'Imersão'}] as Card[],
    examples: [
      {card:'k',work:'a'}, {card:'k',work:'b'}, {card:'k',work:'a'}, {card:'ausente',work:'c'}
    ] as typeof initial.examples,
  }
  expect(deckGroups(db).works.map(w=>w.id)).toEqual(['a','b'])
  expect(deckGroups({...db,cards:[]}).works).toEqual([])
})
