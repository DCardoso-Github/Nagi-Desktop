import { describe, it, expect } from 'vitest'
import { browserSearch, deckPaths } from './browserSearch'
import { initial, type Card } from './core'
import { scheduled } from './deckOptions'
const now = new Date(2026, 11, 18, 14, 0).getTime()
const card = (id: string, reps = 0, deck = 'Meus cartões::N4') =>
  ({
    id,
    deck,
    term: '猫',
    reading: 'ねこ',
    kind: 'term',
    labels: 'gato, animal',
    created: now - 1000,
    due: 0,
    reps,
    last_review: reps ? now - 500 : 0,
    stability: 2,
  }) as Card
const cards = [
  card('um'),
  card('dois'),
  card('tres', 2),
  card('quatro', 4),
  card('cinco', 0, 'Imersão'),
  { ...card('seis'), suspended: 1 },
]
const db = { ...initial, cards }
const ids = (input: Card[]) => input.map((c) => c.id)
describe('Navegador e opções', () => {
  it('inclui os baralhos pais virtuais no navegador uma única vez', () => {
    expect(deckPaths(['A::B::1', 'A::B::2', 'A::B', 'A::C', 'AB'])).toEqual([
      'A',
      'A::B',
      'A::B::1',
      'A::B::2',
      'A::C',
      'AB',
    ])
    expect(browserSearch(db, 'deck:"Meus cartões"', now)).toEqual(
      cards.filter((c) => c.deck.startsWith('Meus cartões::')),
    )
  })
  it('combina baralho, etiquetas e suspensões sem juntar termos de baralhos diferentes', () => {
    expect(ids(browserSearch(db, 'deck:"Meus cartões" tag:gato is:new -is:suspended', now))).toEqual([
      'um',
      'dois',
    ])
    expect(ids(browserSearch(db, 'is:suspended', now))).toEqual(['seis'])
    expect(ids(browserSearch(db, 'rated:1 level:N4', now))).toEqual(['tres', 'quatro'])
  })
  it('respeita os limites por baralho, com revisões intercaladas e cartões suspensos fora da fila', () => {
    expect(
      ids(scheduled(db, cards, now, { limit: 0, order: 'mix' }, () => ({ limit: 0, newDaily: 1 }))),
    ).toEqual(['quatro', 'cinco', 'tres', 'dois'])
  })
  it('prioriza baixa estabilidade antes de aplicar o limite e mantém apenas um irmão',()=>{
    const cards=[{...card('a',4),stability:12},{...card('b',3),stability:2},card('c')]
    const opts={limit:0,reviewOrder:'weak' as const,burySiblings:true,reviewDaily:1}
    expect(ids(scheduled({...initial,cards},cards,now,opts,()=>opts))).toEqual(['b'])
    const again={...initial,cards,reviews:[{card:'a',stamp:now-500,grade:1}]}
    expect(ids(scheduled(again,cards,now,opts,()=>opts))).toEqual(['a'])
    expect(ids(scheduled({...initial,cards},cards,now,{...opts,order:'new'},()=>opts))).toEqual(['c'])
  })
  it('desconta os cartões já estudados e permite repetir um erro no mesmo dia', () => {
    const reviewed = { ...cards[0], reps: 1 }
    const today = {
      ...db,
      cards: [reviewed, ...cards.slice(1)],
      reviews: [{ card: 'um', stamp: now - 1000, grade: 1 }],
    }
    expect(
      ids(
        scheduled(today, today.cards, now, { limit: 0 }, () => ({
          limit: 0,
          newDaily: 1,
          reviewDaily: 1,
        })),
      ),
    ).toEqual(['quatro', 'um', 'cinco'])
  })
})

it('agrupa obras com mais de uma origem e mantém filtros salvos de cada episódio',async()=>{
  const { sourceGroups } = await import('./browserSearch')
  const works = [1,2,3,4].map((n)=>({id:'w'+n,kind:'Vídeo',title:'作品６ 第6期 第'+n+'話',path:'',
    identity:JSON.stringify({season:6,episode:n,title:'作品'}),
    metadata:JSON.stringify({title:n<3?'作品６':'別の作品',key:n<3?'same':'other'})})) as typeof db.works
  const examples = cards.slice(0,3).map((c,i)=>({work:works[i].id,card:c.id,sentence:'彼の猫'})) as typeof db.examples
  const data={...db,works,examples}
  const groups=sourceGroups(data)
  expect(groups).toHaveLength(2)
  const main=groups.find(g=>g.title==='作品')!
  expect(ids(browserSearch(data,main.key+' 猫',now))).toEqual(['um','dois'])
  expect(ids(browserSearch(data,'work:w2',now))).toEqual(['dois'])
  expect(ids(browserSearch(data,'-'+main.key,now))).toEqual(ids(cards.slice(2)))
})
it('distingue níveis estimados de referências e termos sem dados',()=>{
  const data={...db,cards:[{...cards[0],level:'N1',levelEstimated:true},{...cards[1],level:'N1'},cards[2]]}
  expect(ids(browserSearch(data,'level:estimated',now))).toEqual(['um'])
  expect(ids(browserSearch(data,'level:N1',now))).toEqual(['um','dois'])
  expect(ids(browserSearch(data,'level:none',now))).toEqual(['tres'])
})
