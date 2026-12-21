import { describe, expect, it } from 'vitest'
import { matchBook, refineNarration } from './textTiming'
import { activeRows, segmentRows, listeningCues, completeAlignment } from './narration'
import { pageText } from './processing'
import { locateBubble } from './manga'

describe('voz e texto', () => {
  it('só tenta recuperar a posição dos balões quando falta o mapa da página', () => {
    const simple = { ready: 0, body: 'texto' }
    expect(pageText(undefined, undefined, simple, true)).toBeUndefined()
    expect(pageText(undefined, undefined, simple, false)).toBe('texto')
    expect(pageText(undefined, undefined, { ...simple, ready: 1 }, true)).toBe('texto')
    expect(pageText('', 'original', simple, true)).toBe('')
    expect(pageText(undefined, 'Mokuro', simple, true)).toBe('Mokuro')
  })
  it('preenche uma lacuna entre tempos confirmados sem deslocar as falas da legenda', () => {
    const lines = ['空は青い。', '海へ行きたい。', '雨が降る。']
    const a = { body: lines[0], s: 0, e: 2 },
      b = { body: lines[1], s: 2.2, e: 3.9 },
      c = { body: lines[2], s: 4, e: 6 }
    const primary = { ...matchBook(lines, [a, c]), engine: 'Legenda' }
    const other = { ...matchBook(lines, [{ ...a, e: 1.8 }, b, c]), engine: 'Kitsune' }
    expect(completeAlignment(primary, other)).toMatchObject({ anchored: 3, check: [], rows: [a, b, c] })
    expect(completeAlignment(primary, { ...other, inferred: [1] })).toBe(primary)
    expect(completeAlignment({ ...primary, manual: true }, other).check).toEqual(primary.check)
    expect(completeAlignment({ ...primary, inferred: [0] }, { ...other, measured: [1] })).toMatchObject({
      inferred: [0],
      measured: [1],
    })
    other.rows[1].s = 1.9
    expect(completeAlignment(primary, other)).toBe(primary)
    other.check = [1]
    other.rows[1].s = 2.1
    expect(completeAlignment(primary, other)).toBe(primary)
  })
  it('soma o início do capítulo uma vez e corta a legenda na fronteira do arquivo', () => {
    const sub = '1\n00:00:00,250 --> 00:00:02,000\n海\n'
    const chapterSubs = [
      { start: 0, end: 1.5, sub },
      { start: 1.5, end: 3.8, sub },
    ]
    expect(listeningCues({ chapterSubs }).map((r) => [r.s, r.e])).toEqual([
      [0.25, 1.5],
      [1.75, 3.5],
    ])
    const linked = [{ s: 1, e: 2, body: '海。' }]
    expect(listeningCues({ linked, chapterSubs })).toEqual(linked)
  })
  it('usa os tempos relativos do Fushi para separar frases em uma mesma fala e aplica o deslocamento uma única vez', () => {
    const ref = segmentRows({
      start: 300000,
      end: 305000,
      total: 305000,
      key: 'id',
      engine: 'Fushi Subtitles',
      srt: '1\n00:00:00,500 --> 00:00:04,000\n明日は晴れる雨は降らない\n',
      tokens: [
        { t: ['明日', 'は', '晴れる', '雨', 'は', '降らない'], o: [50, 400, 630, 1500, 2000, 2400] },
      ],
    })
    const r = matchBook(['明日は晴れる。', '雨は降らない。'], ref)
    expect(r.check).toEqual([])
    expect(r.rows).toEqual([
      { body: '明日は晴れる。', s: 300.5, e: 302 },
      { body: '雨は降らない。', s: 302, e: 304 },
    ])
  })
  it('evita cortes inventados quando uma legenda tem duas frases e os tempos dos tokens estão ausentes', () => {
    const r = matchBook(['海だ。', '行こう。'], [{ s: 0, e: 3, body: '海だ行こう' }])
    expect(r.check).toEqual([0, 1])
    expect(activeRows(r.rows, { engine: 'Legenda', check: r.check })).toEqual([undefined, undefined])
  })
  it('aceita pequena diferença do reconhecimento e preserva a grafia original', () => {
    const r = matchBook(
      ['朝、海のそばを歩いた。', '君とコーヒーを飲む。'],
      [
        { s: 0.1, e: 2.7, body: '朝みのそばを歩いた' },
        { s: 4, e: 6, body: '君とこーひーを飲む' },
      ],
    )
    expect(r.anchored).toBe(2)
    expect(r.rows[0].body).toBe('朝、海のそばを歩いた。')
  })
  it('isola capítulos sem narração e retoma o alinhamento mesmo com uma introdução adicional', () => {
    const a = '今日も海へ出かけました',
      b = '最後の船が帰ってきた'
    const r = matchBook(
      [a, '省略された章。'.repeat(400), b],
      [
        { s: 0, e: 3, body: '前書きから' },
        { s: 5, e: 8, body: a },
        { s: 10, e: 14, body: b },
      ],
    )
    expect(r.check).toEqual([1])
    expect(r.rows[2].s).toBe(10)
    expect(activeRows([{ body: a, s: 0, e: 1, skip: true }], undefined)).toEqual([undefined])
  })
  it('não força uma coincidência para uma palavra repetida sem contexto suficiente', () => {
    expect(matchBook(['はい', 'はい'], [{ s: 0, e: 2, body: 'はい' }]).anchored).toBe(0)
  })
})
describe('consulta no mangá', () => {
  const boxes = [
    {
      box: [15, 30, 80, 110],
      text: '𠮷野',
      glyphs: [
        [20, 40, 50, 70, 0],
        [20, 70, 50, 100, 2],
      ],
    },
  ]
  it('usa o caractere e o deslocamento UTF-16 mesmo com a imagem centralizada e reduzida', () => {
    const rect = { left: 40, top: 20, width: 200, height: 100 }
    expect(locateBubble(boxes, 100, 200, rect, 130, 60)?.offset).toBe(2)
    expect(locateBubble(boxes, 100, 200, rect, 45, 60)).toBeUndefined()
  })
  it('mantém compatibilidade com coordenadas Mokuro sem dados por caractere', () => {
    const rect = { left: 0, top: 0, width: 100, height: 200 }
    expect(locateBubble([{ box: [0, 0, 100, 200], text: '東京' }], 100, 200, rect, 50, 100)?.text).toBe(
      '東京',
    )
    const box = { box: [0, 0, 100, 200], text: '𠮷野東京', lines: ['𠮷野', '東京'], vertical: true }
    expect(locateBubble([box], 100, 200, rect, 75, 150)?.offset).toBe(2)
    expect(locateBubble([box], 100, 200, rect, 25, 150)?.offset).toBe(4)
    expect(locateBubble([{ ...box, vertical: false }], 100, 200, rect, 25, 150)?.offset).toBe(3)
  })
})

describe('refinamento da narração', () => {
  const lines = ['青空の下で', '君が笑った', '彼は帰った', '明日は晴れる']
  const cue = [
    { s: 0, e: 1, body: lines[0] },
    { s: 1, e: 3, body: lines[1] + lines[2] },
    { s: 3.2, e: 5, body: lines[3] },
  ]
  const base = { ...matchBook(lines, cue), engine: 'Legenda' }
  it('separa duas frases da mesma legenda por pausa sem tocar nas âncoras', () => {
    const signal = new Uint8Array(500).fill(71)
    expect(refineNarration(base, cue, signal).check).toEqual([1, 2])
    signal.fill(0, 190, 210)
    const result = refineNarration(base, cue, signal)
    expect(result.check).toEqual([])
    expect(result.inferred).toEqual([1, 2])
    expect(result.rows[1].e).toBe(2)
    expect(result.rows[2].s).toBe(2)
    expect(result.rows[0]).toEqual(base.rows[0])
    expect(result.rows[3]).toEqual(base.rows[3])
    expect(base.check).toEqual([1, 2])
  })
  it('alinha a transcrição por frase e rejeita falsas emissões em silêncio', () => {
    const signal = new Uint8Array(500).fill(71)
    const heard = [cue[0], { s: 1, e: 1.85, body: lines[1] }, { s: 2.08, e: 3, body: lines[2] }, cue[2]]
    const r = refineNarration(base, cue, signal, heard)
    expect(r.check).toEqual([])
    expect(r.rows[1].e).toBe(1.85)
    expect(r.rows[2].s).toBe(2.08)
    expect(refineNarration(base, cue, signal.fill(0), heard).check).toEqual([1, 2])
  })
  it('preserva o texto sem narração e não exporta áudio para um separador', () => {
    const input = [lines[0], '＊', lines[3]]
    const source = [cue[0], cue[2]]
    const result = refineNarration(
      { ...matchBook(input, source), engine: 'SRT' },
      source,
      new Uint8Array(),
    )
    expect(result.rows[1]).toEqual({ body: '＊', s: 0, e: 0, skip: true })
    expect(activeRows(result.rows, result)?.[1]).toBeUndefined()
    expect(result.anchored).toBe(2)
  })
})
