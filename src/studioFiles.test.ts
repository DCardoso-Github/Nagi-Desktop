import { describe, expect, it } from 'vitest'
import { groupInputs, range, pageData, vtt, timestamp } from './studioFiles'
import { parseSubs } from './core'
import { manga } from './book'
import { zipSync, strToU8 } from 'fflate'
describe('Estúdio', () => {
  it('ordena imagens soltas e volumes por número, ignorando duplicatas', () => {
    const items = groupInputs([
      'm/10.png',
      'm/2.png',
      'm/2.png',
      'm/vol 10.cbr',
      'm/vol 3.cbz',
      'm/a.mov',
    ])
    expect(items.map((x) => x.title)).toEqual(['m', 'vol 3', 'vol 10'])
    expect(items[0].files).toEqual(['m/2.png', 'm/10.png'])
  })
  it('estende a seleção nos dois sentidos, mesmo com itens já selecionados', () => {
    const ids = ['A', 'B', 'C', 'D']
    expect(range(ids, 'C', 'A', ['C', 'D'], true)).toEqual(['C', 'D', 'A', 'B'])
    expect(range(ids, 'C', 'C', ['C', 'D'], false)).toEqual(['D'])
    expect(range(ids, 'E', 'B', [], true)).toEqual(['B'])
  })
  it('mantém os milissegundos e horas após a primeira volta do relógio', () => {
    const input = '\uFEFF1\r\n00:00:01,001 --> 00:00:02,150\r\n今日,001\r\n'
    const out = vtt(input)
    expect(out).toContain('WEBVTT\n\n1\r\n00:00:01.001 --> 00:00:02.150')
    expect(out).toContain('今日,001')
    expect(parseSubs(out)).toEqual(parseSubs(input))
    expect(timestamp(26 * 3600 + 5.167)).toBe('26:00:05.167')
  })
  it('escala caixas do OCR para a página original e mantém as correções', () => {
    const layout = {
      width: 100,
      height: 200,
      bubbles: [{ box: [2, 5, 30, 100], text: '手紙', glyphs: [], confidence: null }],
    }
    expect(pageData(200, 600, layout).blocks[0]).toMatchObject({
      box: [4, 15, 60, 300],
      vertical: true,
      lines: ['手紙'],
    })
    expect(pageData(200, 600, layout, undefined, 'teste', '本\n海').blocks[0].lines).toEqual([
      '本',
      '海',
    ])
    expect(pageData(200, 600, layout, undefined, 'teste', '').blocks).toEqual([])
  })
  it('distingue arquivos com o mesmo nome em subpastas e preserva texto e posição', () => {
    const pages = ['b', 'a'].map((dir) => ({
      img_path: dir + '/1.jpg',
      blocks: [{ box: [2, 3, 4, 5], lines: [dir] }],
    }))
    const result = manga(
      zipSync({
        'a/1.jpg': new Uint8Array(2),
        'b/1.jpg': new Uint8Array(2),
        'vol.mokuro': strToU8(JSON.stringify({ pages })),
      }),
    )
    expect(result.map((p) => p.text[0])).toEqual(['a', 'b'])
    expect(pageData(10, 20, undefined, result[0]).blocks[0].box).toEqual([2, 3, 4, 5])
  })
})
