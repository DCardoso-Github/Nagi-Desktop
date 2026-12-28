import { it, expect } from 'vitest'
import { storyFor, storyIndex, subdivisions } from './franchises.js'
import { buildParts } from './dossier.js'
import { libraryDefaults, libraryIndex, queryLibrary } from './libraryIndex'
import { shelfPart } from './series'
import { suggestPart } from './partPlan'

const titles = [
  'クビキリサイクル 青色サヴァンと戯言遣い',
  'クビシメロマンチスト 人間失格・零崎人識',
  'クビツリハイスクール 戯言遣いの弟子',
  'サイコロジカル（上）',
  'サイコロジカル（下）',
  'ヒトクイマジカル 殺戮奇術の匂宮兄妹',
  'ネコソギラジカル（上） 十三階段',
  'ネコソギラジカル（中） 赤き征裁VS．橙なる種',
  'ネコソギラジカル（下） 青色サヴァンと戯言遣い',
  'キドナプキディング 青色サヴァンと戯言遣いの娘',
]
const novels = titles
  .map((title, i) => ({
    id: 'n' + (i + 1),
    kind: 'Novel',
    title: title.split('（')[0],
    path: 'D:/nagi/' + i + '.epub',
    part: i + 1,
    originalPath:
      'D:\\オーディオブック\\戯言シリーズ [Level 35]\\第' + (i + 1) + '巻 ' + title + '.epub',
    metadata: JSON.stringify({
      key: 'anilist:' + (i >= 6 && i <= 8 ? 7 : i + 1),
      title: title.split('（')[0],
    }),
  }))
  .reverse()

it('ordena os dez arquivos pela numeração de origem e encontra o subtítulo integral de cada volume', () => {
  const index = libraryIndex(novels, [], '')
  expect(index).toHaveLength(1)
  const { story } = index[0].series
  expect(story.title).toBe('戯言シリーズ')
  expect(shelfPart(index[0].series.resume, story)).toBe('第1巻')
  expect(shelfPart(novels[2], story)).toBe('第8巻')
  expect(story.parts.map((p) => p.title)).toEqual(titles)
  expect(story.parts.map((p) => p.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  expect(queryLibrary(index, { ...libraryDefaults, q: '赤き征裁' })[0].resume.id).toBe('n8')
  expect(suggestPart(novels[2].originalPath, 'Novel')).toMatchObject({
    title: titles[7],
    number: 8,
    axis: 'volume',
  })
  const arc = novels.slice(1, 4)
  const group = storyFor(arc[0], arc)
  const rows = buildParts(arc[0], arc, { total: 3 }, [], 0, null, group)
  expect(rows.map((r) => r.n)).toEqual([7, 8, 9])
  expect(rows[1].partTitle).toBe(titles[7])
})

it('respeita uma separação manual, ignora diretórios genéricos e mantém o áudio junto ao volume', () => {
  const [a, b] = novels
  const generic = [a, b].map((w) => ({
    ...w,
    originalPath: w.originalPath.replace('戯言シリーズ [Level 35]', 'Books'),
  }))
  expect(new Set(storyIndex(generic).values()).size).toBe(2)
  expect(new Set(storyIndex([a, b], [{ key: 'series:' + b.id, value: '-' }]).values()).size).toBe(2)
  const book = { ...a, linkedBook: a.id, linkedAudio: 'audio' }
  const audio = { id: 'audio', kind: 'Escuta', title: a.title, linkedBook: a.id, linkedAudio: 'audio' }
  const [group] = libraryIndex([book, b, audio], [], '')
  expect(group.series.items.map((w) => w.id)).toEqual(['n9', 'n10', 'audio'])
  expect(subdivisions(group.series.story, new Set(['audio']))[0].title).toBe('Volume 10')
})

const hero = '僕のヒーローアカデミア'
const video = (id, title, metadata) => ({
  id,
  kind: 'Vídeo',
  title,
  path: title + '.mkv',
  metadata: JSON.stringify({ key: 'anilist:' + id, ...metadata }),
})
it('mantém anime, filmes e mangá vinculados, com a ordem de lançamento e numeração de cada formato', () => {
  const works = [
    video('8', hero + ' FINAL SEASON 第8期 第1話', { title: hero + ' FINAL SEASON' }),
    video('7', hero + ' 第7期 第1話', { title: hero + '７' }),
    video('139630', hero + ' 第6期 第114話', { title: hero + '６' }),
    video('b', hero + ' THE MOVIE ユアネクスト', { format: 'MOVIE', year: 2024 }),
    video('a', hero + ' THE MOVIE ワールド', { format: 'MOVIE', year: 2021 }),
    { id: 'm', kind: 'Mangá', title: hero + ' 第1巻', part: 1, path: hero + ' 第1巻.cbz' },
  ]
  const series = libraryIndex(works, [], '').map((s) => s.series.story)
  expect(series.map((s) => s.format).sort()).toEqual(['Anime', 'Filmes', 'Mangá'])
  const anime = series.find((s) => s.format === 'Anime')
  expect(shelfPart(works[2], anime)).toBe('第6期 第1話')
  expect(anime.parts.map((p) => p.season)).toEqual([6, 7, 8])
  expect(anime.parts.map((p) => p.number)).toEqual([1, 1, 1])
  expect(anime.related.map((p) => p.format).sort()).toEqual(['Filmes', 'Mangá'])
  const movies = series.find((s) => s.format === 'Filmes')
  expect(movies.items.map((w) => w.id)).toEqual(['a', 'b'])
  expect(buildParts(movies.items[0], works, {}, [], 1, null, movies).map((p) => p.w.id)).toEqual([
    'a',
    'b',
  ])
})

it('não mistura catálogos concorrentes da mesma temporada nem volumes homônimos de edições diferentes', () => {
  const remake = [video('1', '海 第2期 第1話', {}), video('2', '海 第2期 第1話', {})]
  expect(new Set(storyIndex(remake).values()).size).toBe(2)
  const editions = ['a', 'b'].map((id) => ({ id, kind: 'Novel', title: '空 第1巻', editionId: id }))
  expect(new Set(storyIndex(editions).values()).size).toBe(2)
})
import { catalogGrid, partLabel, rangeFor, layoutFor } from './catalogGrid.js'
import { jumpPosition } from './passageDesk.js'

it('mostra uma franquia com volumes em ordem, busca pelo subtítulo e preserva o ponto de retomada', () => {
  const grid = catalogGrid(novels, [
    { work: 'n7', stamp: 8 },
    { work: 'n8', stamp: 10 },
  ])
  const [entry] = grid.collection(novels)
  expect(entry).toMatchObject({
    title: '戯言シリーズ',
    badge: '10 volumes',
    drill: true,
    work: { id: 'n8' },
  })
  expect(
    grid
      .editions(entry.work.id)
      .slice(6, 9)
      .map((x) => x.title),
  ).toEqual(titles.slice(6, 9))
  expect(grid.collection([novels[3]])[0].work.id).toBe('n7')
  expect(grid.collection(novels, false)).toHaveLength(10)
  expect(catalogGrid(novels, []).collection(novels)[0].work.id).toBe('n1')
})

it('não duplica a narração vinculada e abre a ficha avulsa diretamente', () => {
  const book = { ...novels[0], linkedBook: 'n10', linkedAudio: 'audio' }
  const voice = { id: 'audio', kind: 'Escuta', linkedBook: book.id, title: '声' }
  const grid = catalogGrid([voice, book], [])
  expect(grid.collection([book, voice])).toMatchObject([{ drill: false, ids: ['n10', 'audio'] }])
  expect(grid.collection([voice])[0].work.id).toBe(book.id)
})

it('ordena por temporada, lançamento dos filmes e volumes, mantendo os formatos no mesmo grupo', () => {
  const items = [
    video('8', hero + ' FINAL SEASON 第8期 第1話', { title: hero + ' FINAL SEASON' }),
    video('7', hero + ' 第7期 第2話', { title: hero + '７' }),
    video('139630', hero + ' 第6期 第114話', { title: hero + '６' }),
    video('b', hero + ' THE MOVIE ユアネクスト', { format: 'MOVIE', year: 2024 }),
    video('a', hero + ' THE MOVIE ワールド', { format: 'MOVIE', year: 2021 }),
    { id: 'm', kind: 'Mangá', title: hero + ' 第1巻', part: 1, path: hero + ' 第1巻.cbz' },
  ]
  const grid = catalogGrid(items, [{ work: '7', stamp: 1 }])
  expect(grid.collection(items)).toMatchObject([{ work: { id: '7' }, drill: true }])
  expect(grid.editions('7').map((t) => t.work.id)).toEqual(['139630', '7', '8', 'a', 'b', 'm'])
  expect(grid.editions('m', 'Filmes').map((t) => t.work.id)).toEqual(['a', 'b'])
  expect(partLabel(grid.get('7'))).toBe('T7 · Ep. 2')
})

it('limita a grade à tela e mantém segundos separados de linhas e páginas', () => {
  for (const [width, height] of [
    [320, 690],
    [390, 844],
    [1024, 768],
    [1366, 860],
    [1920, 1080],
  ]) {
    const { capacity } = layoutFor(width, height)
    const last = rangeFor(157, 999, capacity)
    expect(last.end).toBe(157)
    expect(last.end - last.start).toBeLessThanOrEqual(capacity)
    expect(rangeFor(0, last.page, capacity).page).toBe(0)
  }
  for (const kind of ['Vídeo', 'Escuta'])
    expect(jumpPosition({ kind }, { position: 4.25, line: 2 })).toBe(4.25)
  for (const kind of ['Novel', 'Mangá'])
    expect(jumpPosition({ kind }, { position: 4.25, line: 0 })).toBe(0)
})
