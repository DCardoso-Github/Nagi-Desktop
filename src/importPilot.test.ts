import { testWork } from '../scripts/work.fixture'
import { describe, expect, it } from 'vitest'
import {
  catalogGroups,
  checkedRow,
  importRow,
  recoverBatch,
  reviewBatch,
  updatePlan,
  type Inspection,
} from './batchImport'
import { pendingCatalogGroups, applicableParts, importMatch, relatedImports } from './importIdentity'
import { type Work } from './core'

const check = (digest: string, kind = 'Mangá'): Inspection => ({
  digest,
  kind,
  bytes: 100,
  duplicate: '',
})
const volume = (n: number) =>
  checkedRow('D:/Mangás/メダリスト 第' + String.fromCharCode(0xff10 + n) + '巻.cbz', check('v' + n))
const copy = checkedRow('D:/Cópias/メダリスト 第３巻 - cópia.cbz', check('v3'))
const reader = checkedRow('D:/Livros/Leitura 01.epub', {
  ...check('book', 'Novel'),
  evidence: { uncertain: true, pages: 83, comic: false, images: 1, reason: 'Escolha o leitor.' },
})

describe('Importação local', () => {
  it('confere nove origens, prioriza o original e separa a decisão do EPUB', () => {
    const files = [
      copy,
      ...[5, 4, 3, 2, 1].map(volume),
      checkedRow('D:/Anime/Medalist S01E01.mkv', check('a', 'Vídeo')),
      checkedRow('D:/Mangás/薬屋のひとりごと 第１巻.cbz', check('b')),
      reader,
    ]
    const batch = reviewBatch(files)
    expect(batch.executable).toHaveLength(7)
    expect(batch.bytes).toBe(700)
    expect(
      batch.executable.filter((r) => r.plan.title === 'メダリスト').map((r) => r.plan.number),
    ).toEqual([1, 2, 3, 4, 5])
    expect(batch.duplicates.get(copy.path)).toBe(volume(3).path)
    expect(batch.drafts).toEqual([reader])
    const confirmed = updatePlan(reader, { ...reader.plan, readerChosen: true })
    expect(reviewBatch([...files.slice(0, -1), confirmed]).executable).toHaveLength(8)
    expect(reviewBatch([copy, { ...volume(3), checked: false }]).executable).toEqual([copy])
  })
  it('preserva escolhas manuais e revalida só origens sem registro na retomada', async () => {
    const unavailable = importRow('D:/nunca-lido.cbz')
    const rows = [
      volume(1),
      volume(2),
      {
        ...unavailable,
        checked: false,
        plan: { ...unavailable.plan, title: 'Manual', customTitle: true },
      },
      updatePlan(reader, { ...reader.plan, readerChosen: true }),
    ]
    const seen: string[] = []
    const recovered = await recoverBatch(
      {
        rows,
        external: false,
        confirmed: [
          { digest: 'v1', work: 'one', trashed: 0 },
          { digest: 'v2', work: 'two', trashed: 1 },
        ],
      },
      async (path) => {
        seen.push(path)
        return path === reader.path ? { ...reader.inspection!, digest: 'substituído' } : check('fresh')
      },
      () => {},
      () => false,
    )
    expect(seen).toEqual([unavailable.path, reader.path])
    expect(recovered[0]).toMatchObject({ checked: false, plan: { title: 'Manual', customTitle: true } })
    expect(recovered[1].reconfirm).toBe(true)
    expect(recovered[1].plan.readerChosen).toBeUndefined()
    expect(reviewBatch(recovered).executable).toHaveLength(0)
  })
  it('distingue edição, erro e conflito de numeração', () => {
    const a = volume(1),
      b = volume(2)
    const duplicate = updatePlan(b, { ...b.plan, number: 1, manualNumber: true })
    expect(reviewBatch([a, duplicate]).issues.size).toBe(2)
    expect(
      reviewBatch([a, updatePlan(duplicate, { ...duplicate.plan, edition: 'Digital' })]).executable,
    ).toHaveLength(2)
    expect(
      reviewBatch([
        { ...a, error: 'Arquivo indisponível' },
        updatePlan(b, { ...b.plan, edition: 'x'.repeat(81) }),
      ]).drafts,
    ).toHaveLength(2)
  })
})
describe('Identificação por edição', () => {
  const local = { title: 'メダリスト', kind: 'Mangá', origin: 'nome' }
  const match = {
    provider: 'MyAnimeList',
    key: 'mal:129621',
    mal: 129621,
    title: local.title,
    kind: local.kind,
    year: 2020,
    author: 'Ikada Tsuruma',
  }
  it('exige evidências e não troca o catálogo do anime pelo do mangá', () => {
    expect(importMatch(local, 'medalist.cbz', [match]).selected).toBeUndefined()
    expect(importMatch(local, '[MAL-anime-129621]', [match]).selected).toBeUndefined()
    expect(importMatch(local, '[MAL-manga-129621] [MAL-manga-1]', [match]).selected).toBeUndefined()
    expect(importMatch(local, '[MAL-manga-129621]', [match]).selected).toBe(match)
    expect(
      importMatch({ ...local, author: match.author, year: '2020' }, 'medalist.cbz', [match]).selected,
    ).toBe(match)
  })
  it('limita a propagação à edição e propõe outra adaptação separadamente', () => {
    const work = (id: string, props: Partial<Work> = {}): Work => ({
      ...testWork,
      id,
      kind: 'Mangá',
      importBatch: 'b',
      partPlan: JSON.stringify(volume(1).plan),
      ...props,
    })
    const first = work('1')
    const all = [
      first,
      work('2'),
      work('3', { kind: 'Vídeo' }),
      work('4', { identification: 'manual' }),
      work('5', { importBatch: 'old' }),
      work('6', { partPlan: JSON.stringify({ ...volume(1).plan, edition: 'Digital' }) }),
    ]
    expect(applicableParts(all, first).map((w) => w.id)).toEqual(['2'])
    expect(relatedImports(all, first)).toEqual(['3'])
    const groups = pendingCatalogGroups(all, ['1','2','3','4','6','1','missing'])
    expect(groups.map(g=>g.map(w=>w.id))).toEqual([['1','2'],['3'],['6']])
    expect(pendingCatalogGroups(all,['1']).flat().map(w=>w.id)).toEqual(['1'])
  })
})

it('offers one catalog choice per series, season and format before copying', () => {
  const ep = (n:number,season:number) => checkedRow('D:/Videos/僕のヒーローアカデミア 第'+season+'期 第'+n+'話.mkv',check(season+'-'+n,'Vídeo'))
  const groups = catalogGroups([ep(4,6),ep(2,6),ep(2,5),volume(1),volume(2)])
  expect(groups.map(group=>group.length)).toEqual([2,1,2])
  expect(groups[0].map(r=>r.plan.number)).toEqual([2,4])
})
