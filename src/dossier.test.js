import { test } from 'vitest'
import assert from 'node:assert/strict'
import { mangaFile } from './mediaHub.js'
import {
  binding,
  identify,
  normalize,
  enriched,
  pack,
  buildParts,
  sameFamily,
  query,
  changed,
  manualUpdate,
} from './dossier.js'

test('mantém capítulos e volumes separados, inclusive em arquivos com ambos os números', () => {
  assert.deepEqual(mangaFile('空 第２巻 第１２話.cbz','chapter',12), {unit:'chapter',number:12})
  assert.deepEqual(mangaFile('空 Vol.02.pdf','volume',0), {unit:'volume',number:2})
  assert.equal(mangaFile('空 v01-v04.zip','volume',1), null)
  assert.equal(mangaFile('空 第1巻〜第4巻.zip','volume',1), null)
  assert.equal(mangaFile('空 第2巻.cbz','chapter',2), null)
  assert.equal(mangaFile('空 Ch.02.cbz','chapter',3), null)
  const chapter=identify({kind:'Mangá',title:'空 第2巻 第12話',identity:{volume:2,chapter:12}})
  assert.equal(chapter.part,12)
  assert.equal(chapter.chapter,true)
  assert.equal(identify({kind:'Mangá',title:'空 第2巻'}).chapter,false)
})

const work = (n, key = 'mal:anime:49918') => ({
  id: 'ep' + n,
  kind: 'Vídeo',
  title: '僕のヒーローアカデミア６ 第6期 第' + n + '話',
  metadata: JSON.stringify({ key }),
})
test('season 6 has an explicit relative to absolute crosswalk and preserves the original', () => {
  const a = work(15)
  assert.equal(identify(a).display, '僕のヒーローアカデミア 第6期 第15話')
  assert.equal(identify(a).absolute, 128)
  assert.equal(identify(work(114)).part, 1)
  assert.equal(identify(work(25, 'anilist:139630')).absolute, 138)
  assert.equal(identify(work(26)).absolute, 0)
  assert.equal(identify(work(15, 'anilist:42')).absolute, 0)
  assert.equal(identify(work(15, 'anilist:42')).display, a.title)
  assert.equal(identify({ ...a, personal: { dossier: { absolute: 806 } } }).absolute, 806)
  assert.equal(identify({ ...a, title: '86 第2期 第1話', metadata: '{}' }).name, '86')
  const rows = buildParts(a, [a, work(1), work(2, 'tmdb:movie:7')], { total: 25 }, [], 6)
  assert.equal(rows.length, 25)
  assert.equal(rows.filter((row) => row.w).length, 2)
  assert.equal(rows[14].abs, 128)
})
test('same title, separate film, TV, book and manga identities', () => {
  const a = work(1, 'tmdb:movie:28'),
    b = work(1, 'tmdb:tv:28')
  assert.equal(sameFamily(a, { ...b, id: 'tv' }), false)
  assert.equal(sameFamily(a, { ...a, id: 'book', kind: 'Novel' }), false)
  assert.equal(binding('https://myanimelist.net/manga/28/fake'), 'mal-manga:28')
  assert.equal(binding('https://www.themoviedb.org/movie/28'), 'tmdb-movie:28')
  assert.equal(binding('https://bad.invalid/tv/28'), '')
  assert.equal(binding('AniList-anilist:139630'), 'anilist:139630')
  assert.throws(() => normalize('tmdb-movie:28', 'core', { id: 29 }))
  const manga = normalize('mal-manga:7', 'core', {
    data: { mal_id: 7, title: '星', volumes: 12, authors: [{ name: '青空' }] },
  })
  assert.equal(manga.author, '青空')
  assert.equal(manga.total, '12')
})
test('ISBN checksums, edition and table of contents', () => {
  assert.equal(binding('ISBN 4-10-101001-3'), 'isbn:9784101010014')
  assert.equal(binding('978-4-10-101001-5'), '')
  const r = [
    {
      summary: { isbn: '9784101010014', title: '吾輩は猫である', publisher: '新潮社' },
      onix: { CollateralDetail: { TextContent: [{ TextType: '04', Text: '第一章' }] } },
    },
  ]
  assert.equal(normalize('isbn:9784101010014', 'core', r).contents, '第一章')
  assert.throws(() => normalize('isbn:9784101010014', 'core', [null]))
})
test('non-destructive snapshots, corrections and field provenance', () => {
  const w = work(1),
    k = identify(w).key
  const old = enriched(null, { title: 'Original', author: 'writer' }, k, false, 3)
  const next = enriched(old, { title: 'Other', author: '', year: 2026 }, k, true, 6)
  assert.deepEqual(changed(old.data, next.data), ['year'])
  assert.equal(next.origin.author.at, 3)
  assert.equal(next.origin.year.at, 6)
  assert.equal(
    pack({ ...w, personal: { dossier: { key: k, edits: { title: 'My title' } } } }, next).data.title,
    'My title',
  )
  const after = manualUpdate(next, { title: 'Approved', synopsis: 'new' }, k, false, 9, ['title'])
  assert.equal(after.data.title, 'Approved')
  assert.equal(after.data.synopsis, undefined)
  assert.equal(old.data.title, 'Original')
})
test('offline, pages and never trusting unrelated alternate IDs', async () => {
  let requests = 0
  const api = {
    online: () => false,
    fetch: async () => {
      requests++
    },
  }
  await assert.rejects(query(api, 'anilist:7'))
  assert.equal(requests, 0)
  const page = normalize('mal-anime:1', 'parts', {
    pagination: { has_next_page: true },
    data: [{ mal_id: 8, title: '<img src=x>Text' }],
  })
  assert.equal(page.more, true)
  assert.equal(page.parts[0].title, 'Text')
  const item = await query(
    {
      online: () => true,
      fetch: async ({ source }) => {
        if (source === 'mal-anime') throw Error()
        return {
          data: { Media: { type: 'ANIME', id: 139630, idMal: 49918, title: { native: '見本' } } },
        }
      },
    },
    'mal-anime:49918',
  )
  assert.equal(enriched(null, item, 'mal-anime:49918').origin.title.entity, 'anilist:139630')
})
