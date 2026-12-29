import { describe, expect, it } from 'vitest'
import { suggest, torrentHash } from '../src/downloads'
const pack = (...names) => names.map((name, index) => ({ name, index, size: 12000 }))
const video = { item: { kind: 'Vídeo' }, season: 6, n: 0 }
const manga = { item: { kind: 'Mangá', mangaUnit: 'volume' }, season: 0, n: 0 }
describe('Downloads da biblioteca', () => {
  it('interpreta BTIH e nunca encaminha trackers ou endereços recebidos', () => {
    const hash = '1234F'.repeat(8)
    expect(torrentHash('magnet:?xt=urn:btih:' + hash + '&tr=http://invalid')).toBe(hash.toLowerCase())
    expect(() => torrentHash('file:///episode.mkv')).toThrow()
    expect(() => torrentHash('magnet:?xt=urn:btih:12345')).toThrow()
  })
  it('mantém só a temporada pedida, ordenando pelos episódios', () => {
    const files = pack(
      'Test S07E01.mkv',
      'Test S06E02.mkv',
      '[Group] Test S06E01 [1080p].mkv',
      'extras/sample.mp4',
    )
    expect(suggest(video, files)).toEqual([
      { index: 2, season: 6, number: 1 },
      { index: 1, season: 6, number: 2 },
    ])
    expect(suggest({ ...video, n: 2 }, files)).toEqual([{ index: 1, season: 6, number: 2 }])
    expect(suggest({ ...video, n: 3 }, files)).toBeUndefined()
  })
  it('reconhece volumes e capítulos em ordem diferente da pasta', () => {
    expect(suggest(manga, pack('空 第２巻.cbz', '空 v01.pdf'))).toEqual([
      { index: 1, number: 1, season: 0 },
      { index: 0, number: 2, season: 0 },
    ])
    expect(
      suggest(
        { ...manga, item: { ...manga.item, mangaUnit: 'chapter' }, n: 3 },
        pack('空 第2話.zip', '空 第3話.zip'),
      ),
    ).toEqual([{ index: 1, number: 3, season: 0 }])
  })
  it('pede confirmação se houver episódios repetidos, partes sem número ou pacotes indivisíveis', () => {
    expect(suggest(video, pack('Test - 01.mkv', 'Test S06E01.webm'))).toBeUndefined()
    expect(suggest(video, pack('Test S06E01.mkv', 'Desconhecido.mkv'))).toBeUndefined()
    expect(suggest(manga, pack('空 v01-v03.zip'))).toBeUndefined()
    expect(suggest({ ...manga, n: 4 }, pack('空 v01-v03.zip'))).toBeUndefined()
  })
})
