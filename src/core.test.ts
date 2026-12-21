import { describe, expect, it } from 'vitest'
import { mediaKind, parseSubs, time, plainText, mastery, type Card } from './core'
import { zipSync, strToU8 } from 'fflate'
import { manga } from './book'
describe('Legendas', () => {
  it('preserva tempo, ordem, japonês e múltiplas linhas de SRT', () => {
    expect(parseSubs('\uFEFF1\r\n00:00:03,250 --> 00:00:06,300\r\n<i>猫</i>\r\nがいる。')).toEqual([
      { s: 3.25, e: 6.3, body: '猫 がいる。' },
    ])
  })
  it('lê parâmetros de VTT e rejeita duração negativa', () => {
    expect(
      parseSubs('WEBVTT\n\n00:03.000 --> 00:06.100 align:start\n海\n\n00:04.0 --> 00:03.0\n無効'),
    ).toEqual([{ s: 3, e: 6.1, body: '海' }])
  })
  it('preserva vírgulas e remove marcações ASS', () => {
    expect(parseSubs('Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\i1}雨,雨\\N雨')[0].body).toBe(
      '雨,雨 雨',
    )
  })
})
it('preserva um caractere suplementar na frase', () =>
  expect(plainText('朝。🌊海！\n昼。')).toEqual(['朝。', '🌊海！', '昼。']))
it('formata vídeos de mais de 1 h', () => expect(time(3661)).toBe('01:01:01'))
it('dá prioridade ao ajuste manual de domínio', () => {
  const card = { reps: 3, due: Date.now() + 10000, stability: 26 } as Card
  expect(mastery(card)).toBe('Dominado')
  expect(mastery({ ...card, mastery: 'Aprendendo' })).toBe('Aprendendo')
})
it('lê arquivo Mokuro e ordena as páginas numericamente', () => {
  const zip = zipSync({
    '10.png': new Uint8Array(1),
    '2.png': new Uint8Array(1),
    'book.mokuro': strToU8(
      JSON.stringify({ pages: [{ img_path: '2.png', blocks: [{ lines: ['猫', 'です。'] }] }] }),
    ),
  })
  expect(manga(zip)[0].text).toEqual(['猫です。'])
})
it('encaminha mídia de cada tipo à sua experiência', () => {
  expect(['a.mp4', 'livro.EPUB', 'audiobook.m4b', 'tomo.cbz', 'narração.WAV'].map(mediaKind)).toEqual([
    'Vídeo',
    'Novel',
    'Escuta',
    'Mangá',
    'Escuta',
  ])
})
