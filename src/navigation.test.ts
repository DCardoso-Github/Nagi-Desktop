import { describe, expect, it } from 'vitest'
import { initial, type Card, type Work, type Session } from './core'
import {
  dashboardLists,
  choosePin,
  lateral,
  reviewTotals,
  matchesSection,
  shiftItem,
} from './navigation'
const work = (id: string, part: number, added: number): Work => ({
  ...{ id, part, added },
  kind: 'Mangá',
  title: 'Fool Night ' + part,
  path: '',
  subtitle: '',
  progress: '',
  position: 0,
  status: 'Em andamento',
  changed: added,
  cover: '',
})
const session = (id: string, stamp: number): Session => ({
  id,
  work: id,
  stamp,
  seconds: 12,
  manual: 0,
  note: '',
})
describe('Início e navegação', () => {
  it('não cria atividade nem obras artificiais', () =>
    expect(dashboardLists(initial)).toEqual({ ongoing: [], recent: [], viewed: [], arrivals: [] }))
  it('mantém a última sessão e a adição mais recente mesmo após a conclusão',()=>{
    const db={...initial,works:[{...work('a',1,10),path:'a.cbz',status:'Concluída'},{...work('b',2,20),path:'b.cbz'}],sessions:[session('b',30),session('a',40)]}
    const rows=dashboardLists(db)
    expect(rows.arrivals.map(x=>x.newest.id)).toEqual(['b','a'])
    expect(rows.viewed.map(x=>x.current.id)).toEqual(['a','b'])
  })
  it('prioriza o último volume lido e mantém a novidade no mesmo grupo', () => {
    const { ongoing, recent } = dashboardLists({
      ...initial,
      settings: ['first', 'new'].map((id) => ({ key: 'series:' + id, value: 'Fool Night' })),
      works: [work('new', 2, 200), { ...work('first', 1, 1), position: 7 }, work('another', 4, 90)],
      sessions: [session('first', 100)],
    })
    expect(ongoing).toHaveLength(1)
    expect(ongoing[0].current?.position).toBe(7)
    expect(ongoing[0].series.items.map((x) => x.part)).toEqual([1, 2])
    expect(ongoing[0].update).toBe(true)
    expect(recent.map((x) => x.newest.id)).toEqual(['another'])
  })
  it('ignora a data de edição ao ordenar leituras e remove repetições', () => {
    const db = {
      ...initial,
      works: [{ ...work('old', 1, 1), changed: 10000 }, work('today', 2, 2)],
      sessions: [session('old', 8), session('today', 99)],
    }
    const result = dashboardLists(db)
    expect(result.ongoing.map((r) => r.current?.id)).toEqual(['today', 'old'])
    expect(result.recent).toHaveLength(0)
  })
  it('separa novos, revisões e vencimentos futuros', () => {
    const cards = [
      { reps: 0, due: 1 },
      { reps: 2, due: 2 },
      { reps: 3, due: 3 },
    ] as Card[]
    expect(reviewTotals({ ...initial, cards }, 2)).toEqual({ fresh: 1, due: 1 })
  })
  it('filtra uma novel narrada por livro e por áudio', () => {
    const w = { ...work('n', 1, 1), kind: 'Novel', narrated: 1 }
    expect(matchesSection(w, 'Áudio') && matchesSection(w, 'Novels')).toBe(true)
    expect(matchesSection(w, 'Vídeos')).toBe(false)
  })
  it('troca a ação do atalho sem duplicar o baralho', () => {
    const a = { label: 'N3', tab: 'Cartões', seed: 'deck:N3' }
    const b = { ...a, tab: 'Revisão', seed: 'start:N3' }
    expect(choosePin([a], b)).toEqual([b])
    expect(shiftItem(['a', 'b'], 1, -1)).toEqual(['b', 'a'])
  })
  it('abre a ficha em profundidade e troca de volume no mesmo nível', () => {
    const r = (seed: string) => ({ tab: 'Biblioteca', seed })
    expect(lateral(r(''), r('frases'))).toBe(true)
    expect(lateral(r(''), r('id:1'))).toBe(false)
    expect(lateral(r('id:1'), r('id:2'))).toBe(true)
    expect(lateral(r('pastas'), r('pasta:f'))).toBe(false)
  })
})
