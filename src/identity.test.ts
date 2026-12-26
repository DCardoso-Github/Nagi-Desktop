import type { Work } from './core'
import { collections, partOf } from './series'
import { describe, expect, it } from 'vitest'
import { libraryTitle, identifyName, matchTitle, workSection } from './identity'
const show = {
  title: '[Nagi] Sousou no Frieren - 01 [1080p]',
  path: 'C:/Anime/葬送のフリーレン/Season 1/[Nagi] Sousou no Frieren - 01 [1080p].mp4',
  kind: 'Vídeo',
  series: '葬送のフリーレン',
  edition: 'Season 1',
}
const item = {
  kind: 'Anime',
  provider: 'AniList',
  key: 'anilist:154587',
  title: '葬送のフリーレン',
  alt: 'Sousou no Frieren',
  year: 2023,
  total: 28,
}
describe('identificação de obras', () => {
  it('nomeia as cópias por unidade sem incorporar codecs ao título', () => {
    const name = (path: string, kind: string, title: string) =>
      libraryTitle(identifyName({ path, kind, title: '' }), { title })
    expect(name('Fool.Night.S01E01.Red.Spider.Lily.1080p.NF.WEB.mkv', 'Vídeo', 'フールナイト')).toBe(
      'フールナイト 第1話',
    )
    expect(name('Serie.S02E03.mkv', 'Vídeo', '物語')).toBe('物語 第2期 第3話')
    expect(name('映画 2.mkv', 'Vídeo', '映画 2')).toBe('映画 2')
    expect(name('本 03.epub', 'Novel', '本')).toBe('本 第3巻')
    expect(name('Book.Vol.01.cbz', 'Mangá', '作品')).toBe('作品 第1巻')
    expect(name('Book.ch12.cbz', 'Mangá', '作品')).toBe('作品 第12話')
    expect(name('Book.ch12.epub', 'Novel', '作品')).toBe('作品 第12章')
    expect(name('作品 第3巻 第10話.cbz', 'Mangá', '作品')).toBe('作品 第3巻 第10話')
    expect(name('Film.1080p.mkv', 'Vídeo', '映画')).toBe('映画')
  })
  it('extracts a leading volume and removes the opening parenthesis before an episode', () => {
    expect(identifyName({ kind: 'Novel', path: '第1巻 響け！.epub', title: '' })).toMatchObject({
      title: '響け!',
      volume: 1,
    })
    expect(
      identifyName({ kind: 'Vídeo', path: 'ドラゴンボール超 (第11話).mkv', title: '' }),
    ).toMatchObject({ title: 'ドラゴンボール超', episode: 11 })
  })
  it('usa a série e a temporada e ignora resolução e grupo', () => {
    const w = identifyName(show)
    expect(w).toMatchObject({ title: '葬送のフリーレン', season: 1, episode: 1 })
    expect(matchTitle(w, [item, { ...item, kind: 'Mangá' }]).selected).toBe(item)
  })
  it('considera o nome do arquivo avulso e grafias alternativas', () => {
    const w = identifyName({ ...show, edition: 'Vídeo', series: 'Anime' })
    expect(w.title).toBe('Sousou no Frieren')
    expect(matchTitle(w, [item]).selected).toBe(item)
  })
  it('separa temporada e episódio e evita atribuir a primeira temporada à segunda', () => {
    const w = identifyName({ ...show, path: 'C:/Anime/Sousou.no.Frieren.S02E03.1080p.mkv' })
    expect(w).toMatchObject({ season: 2, episode: 3 })
    expect(matchTitle(w, [item]).selected).toBeUndefined()
  })
  it('prefere o título embutido no livro ou álbum de áudio', () => {
    expect(
      identifyName(
        { ...show, path: '001.epub', kind: 'Novel', edition: '' },
        { title: 'こころ', creator: '夏目漱石', date: '1914-09-01' },
      ),
    ).toMatchObject({ title: 'こころ', author: '夏目漱石', year: '1914' })
    expect(
      identifyName(
        { ...show, path: '002.m4a', kind: 'Escuta', edition: '' },
        { album: 'こころ', title: '第二章' },
      ).title,
    ).toBe('こころ')
  })
  it('não escolhe entre homônimos ou anos incompatíveis', () => {
    const w = identifyName(show)
    expect(matchTitle(w, [item, { ...item, key: 'nova' }]).selected).toBeUndefined()
    expect(matchTitle({ ...w, year: '1994' }, [item]).selected).toBeUndefined()
    expect(matchTitle(w, [{ ...item, title: '葬送のフリーレン 劇場版' }]).selected).toBeUndefined()
  })
  it('reconhece volumes e separa a biblioteca por atividade', () => {
    expect(identifyName({ kind: 'Mangá', path: '作品 第１２巻.cbz', title: 'arquivo' })).toMatchObject({
      volume: 12,
      title: '作品',
    })
    expect(['Escuta', 'Novel', 'Mangá', 'Anime', 'Filme'].map(workSection)).toEqual([
      'Escuta',
      'Leitura',
      'Leitura',
      'Vídeo',
      'Vídeo',
    ])
  })
  it('separa a novel, o piloto e a série do mesmo título no MyAnimeList', () => {
    const local = identifyName({ kind: 'Mangá', path: '青空！ 第2巻.epub', title: '' })
    const manga = { provider: 'MyAnimeList', title: '青空!', kind: 'Mangá', key: 'mal:manga:12', format: 'Manga' }
    const pilot = { ...manga, key: 'mal:manga:13', format: 'One-shot' }
    const novel = { ...manga, key: 'mal:manga:14', kind: 'Novel', format: 'Light Novel' }
    const all = [novel, pilot, manga]
    expect(matchTitle(local, all)).toEqual({ selected: manga, choices: [manga, pilot] })
    expect(matchTitle({ ...local, kind: 'Novel' }, all).selected).toBe(novel)
    expect(matchTitle(local, [pilot, novel]).selected).toBeUndefined()
    expect(matchTitle(local, [manga, { ...manga, key: 'other' }]).selected).toBeUndefined()
    expect(matchTitle(local, [{ ...manga, title: 'Sky', synonyms: ['青空'] }]).selected).toBeDefined()
  })
  it('exige confirmação de edição no acervo da NDL', () => {
    const book = { title: '海辺の朝', kind: 'Novel', origin: 'Arquivo' }
    const other = {
      provider: 'NDL Search',
      key: 'ndl:1',
      kind: 'Novel',
      title: book.title,
      year: '1951',
      alt: '別の人',
    }
    expect(matchTitle(book, [other]).selected).toBeUndefined()
    expect(matchTitle({ ...book, author: '別の人' }, [other]).selected).toBe(other)
  })
})
describe('biblioteca por obra', () => {
  const make = (title: string, kind = 'Vídeo', metadata?: string) =>
    ({ id: title, title, path: title + '.file', kind, changed: 10, metadata }) as Work
  it('ordena temporadas, episódios e volumes sem juntar adaptações', () => {
    const group = collections(
      [
        make('空 S01E10'),
        make('空 S02E01'),
        make('空 S01E02'),
        make('空 第3巻', 'Mangá'),
        make('空 第1巻', 'Mangá'),
      ],
      [],
    )
    expect(group.map((g) => g.items.map((w) => partOf(w).number))).toEqual([
      [2, 10, 1],
      [1, 3],
    ])
  })
  it('reconhece capítulos e respeita uma separação manual', () => {
    const works = ['第10章', '第2章', '第3章'].map((n) => make('風の音 ' + n, 'Novel'))
    const group = collections(works, [{ key: 'series:' + works[2].id, value: '-' }])
    expect(group.map((g) => g.items.map((w) => partOf(w).number))).toEqual([[2, 10], [3]])
  })
  it('usa o mesmo ID MAL com grafias diferentes e evita unir remakes', () => {
    const a = make('晴 S01E01', 'Vídeo', JSON.stringify({ ...item, mal: 123 }))
    const b = make('Sun ep2', 'Vídeo', JSON.stringify({ ...item, mal: 123, key: 'mal:anime:123' }))
    const c = make('晴 S01E03')
    expect(collections([a, b, c], [])).toHaveLength(1)
    const other = make('晴 S01E04', 'Vídeo', JSON.stringify({ ...item, mal: 222, key: 'anilist:456' }))
    expect(collections([a, b, c, other], [])).toHaveLength(3)
  })
  it('remove edição e número apenas no título de busca do EPUB', () => {
    expect(identifyName(make('フールナイト 第1巻', 'Mangá'), { title: 'フールナイト　１' }).title).toBe(
      'フールナイト',
    )
    expect(identifyName(make('第1巻 青い空', 'Novel'), { title: '青い空 (宝島社文庫)' }).title).toBe(
      '青い空',
    )
  })
})

it('ordena volumes japoneses mesmo quando o último foi aberto primeiro', () => {
  const books = ['５','４','３','２','１'].map((n,i) => ({
    id: n, kind: 'Mangá', title: 'メダリスト', path: 'メダリスト（'+n+'） [abcdef01].epub',
    changed: 100-i, status: 'Em andamento',
  } as Work))
  const groups = collections(books, [])
  expect(groups).toHaveLength(1)
  expect(groups[0].items.map(w => partOf(w).label)).toEqual(['第1巻','第2巻','第3巻','第4巻','第5巻'])
  expect(groups[0].resume.id).toBe('５')
  expect(identifyName({...books[0], path:'本 (2020).epub'}).volume).toBeUndefined()
  expect(libraryTitle(identifyName(books[0]))).toBe('メダリスト 第5巻')
})

it('remove só o número de temporada repetido no título japonês', async()=>{
  const {libraryTitle}=await import('./identity')
  const {displayTitle}=await import('./seasonTitle')
  const local={kind:'Vídeo',origin:'Arquivo',title:'僕のヒーローアカデミア',season:6,episode:15}
  const expected='僕のヒーローアカデミア 第6期 第15話'
  expect(libraryTitle(local,{title:local.title+'６'})).toBe(expected)
  expect(displayTitle(local.title+'６ 第6期 第15話')).toBe(expected)
  expect(displayTitle(expected)).toBe(expected)
  expect(displayTitle('作品16 第6期 第15話')).toBe('作品16 第6期 第15話')
  expect(displayTitle('８６ 第6期 第15話')).toBe('８６ 第6期 第15話')
  expect(libraryTitle({...local,season:undefined},{title:'作品６'})).toBe('作品６ 第15話')
})
