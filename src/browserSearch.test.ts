import { describe, it, expect } from 'vitest'
import { browserSearch, deckPaths, sourceGroups } from './browserSearch'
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
    // A deck suffix is a search path, never evidence of a level.
    expect(ids(browserSearch(db, 'rated:1 level:N4', now))).toEqual([])
    expect(ids(browserSearch(db, 'rated:1 deck:"Meus cartões::N4"', now))).toEqual(['tres','quatro'])
    expect(ids(browserSearch({...db,cards:cards.map(c=>({...c,level:'N4'}))}, 'rated:1 level:N4', now))).toEqual(['tres','quatro'])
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

it('agrupa obras com mais de uma origem e mantém filtros salvos de cada episódio',()=>{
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

it('filtra a obra inteira ou uma temporada com cartões, sem repetir cartões com várias origens',()=>{
  const works=[6,7,8].map(season=>({
    id:'w'+season,title:'空 第'+season+'期 第1話',kind:'Vídeo',path:'',
    identity:JSON.stringify({title:'空',season,episode:1}),
    metadata:JSON.stringify({title:'空',key:'anilist:'+season}),
  })) as typeof db.works
  const examples=[['um','w6'],['um','w7'],['dois','w7']].map(([card,work])=>({card,work,sentence:'猫'})) as typeof db.examples
  const data={...db,works,examples}
  const groups=sourceGroups(data)
  expect(groups).toHaveLength(1)
  const group=groups[0]
  expect(group.children.map(c=>c.title)).toEqual(['Temporada 6','Temporada 7'])
  expect(ids(browserSearch(data,group.key,now))).toEqual(['um','dois'])
  expect(ids(browserSearch(data,group.children[0].key,now))).toEqual(['um'])
  expect(ids(browserSearch(data,group.children[1].key+' 猫',now))).toEqual(['um','dois'])
  const earlier={...works[0],id:'w5',title:'空 第5期 第1話',identity:JSON.stringify({title:'空',season:5,episode:1})}
  const expanded={...data,works:[earlier,...works]}
  expect(ids(browserSearch(expanded,group.children[0].key,now))).toEqual(['um'])
})
it('distingue níveis estimados de referências e termos sem dados',()=>{
  const data={...db,cards:[{...cards[0],level:'N1',levelEstimated:true},{...cards[1],level:'N1'},cards[2]]}
  expect(ids(browserSearch(data,'level:estimated',now))).toEqual(['um'])
  expect(ids(browserSearch(data,'level:N1',now))).toEqual(['um','dois'])
  expect(ids(browserSearch(data,'level:none',now))).toEqual(['tres'])
})

it('mantém os filtros de volume e filme independentes dentro de uma franquia',()=>{
  const works=[
    {id:'v7',title:'ネコソギラジカル（上）',kind:'Novel',path:'C:/戯言シリーズ/第7巻 ネコソギラジカル（上）.epub'},
    {id:'v8',title:'ネコソギラジカル（中）',kind:'Novel',path:'C:/戯言シリーズ/第8巻 ネコソギラジカル（中）.epub'},
    {id:'f1',title:'映画 一',kind:'Filme',path:'C:/film-1.mkv'},
    {id:'f2',title:'映画 二',kind:'Filme',path:'C:/film-2.mkv'},
  ].map(w=>({...w,franchiseId:'z',franchiseTitle:'戯言シリーズ'})) as typeof db.works
  const examples=works.map((w,i)=>({work:w.id,card:cards[i].id,sentence:'猫'})) as typeof db.examples
  const data={...db,works,examples}
  const groups=sourceGroups(data)
  const books=groups.find(g=>g.title.endsWith('Novel'))!
  const films=groups.find(g=>g.title.endsWith('Filmes'))!
  expect(books.children.map(c=>c.title)).toEqual(['Volume 7','Volume 8'])
  expect(ids(browserSearch(data,books.children[1].key,now))).toEqual(['dois'])
  expect(ids(browserSearch(data,films.key,now))).toEqual(['tres','quatro'])
  expect(ids(browserSearch(data,films.children.find(c=>c.title==='映画 二')!.key,now))).toEqual(['quatro'])
})
