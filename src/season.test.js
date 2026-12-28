import { expect, it, vi } from 'vitest'
import { periodAt, seasonQuery, taste } from './mediaHub.js'
import { stillTime, partLayout, previewFrame, partProgress } from './episodes.js'

it('usa o fuso de Tóquio e avança do outono para o inverno seguinte', () => {
  const last = periodAt(Date.UTC(2026,11,31,14,59))
  expect(seasonQuery(last)).toEqual({year:2026,season:'FALL',page:1})
  expect(seasonQuery(last+1,2)).toEqual({year:2027,season:'WINTER',page:2})
  expect(periodAt(Date.UTC(2026,11,31,15))).toBe(last+1)
})

it('considera o gênero da obra consumida uma vez por ficha e ignora planos',()=>{
  const work={kind:'Vídeo',title:'conto',metadata:JSON.stringify({key:'anilist:1',genres:['Action']})}
  const planned={...work,id:'c',metadata:JSON.stringify({key:'anilist:2',genres:['Drama']})}
  const {weights,keys}=taste([{...work,id:'a'},{...work,id:'b'},planned],[{work:'a',seconds:20},{work:'b',seconds:30},{work:'c',manual:1,seconds:0}])
  expect([...weights]).toEqual([['Action',1]])
  expect(keys.has('anilist:1')).toBe(true)
})

it('escolhe um quadro fora da abertura e usa o leitor nativo para duração ausente',()=>{
  const work={id:'a',kind:'Vídeo',title:'S01E01'}
  expect(stillTime(work)).toBe(0)
  vi.stubGlobal('localStorage',{getItem:()=>JSON.stringify({duration:1000,marks:[{type:'op',start:300,end:370}]})})
  try{expect(stillTime(work)).toBe(400)}finally{vi.unstubAllGlobals()}
})

import { currentPage, itemId, pageWindow, recommend, shelfWidth } from './catalogWindow.js'
import { levelDistribution } from './immersionLibrary.js'

it('mantém a identidade do episódio ao paginar, reordenar e girar a tela',()=>{
  const episodes=Array.from({length:17},(_,i)=>({key:'series',episode:i+1}))
  const cursor={id:itemId(episodes[13]),at:13}
  const rotated=currentPage(episodes.slice(2),cursor,shelfWidth(375,true))
  expect(rotated.items[rotated.at-rotated.start].episode).toBe(14)
  expect(rotated.items).toHaveLength(2)
  const last=currentPage(episodes.slice(0,8),cursor,shelfWidth(1120,true))
  expect(last.at).toBe(7)
  expect(last.items).toHaveLength(3)
  expect(pageWindow(0,42,7)).toEqual({at:0,start:0,end:0,page:0,pages:0})
})

it('as sugestões não incluem duplicatas, obras consumidas nem a lista Ver depois',()=>{
  const title=key=>({key,genres:['Drama']})
  const saved=[title('a')]
  const rows={season:[title('a'),title('b'),title('c')],manga:[{key:'d',genres:['Action']}],recent:[title('c')]}
  const profile={keys:new Set(['b']),weights:new Map([['Drama',1],['Action',2]])}
  expect(recommend(rows,saved,profile).map(t=>t.key)).toEqual(['d','c'])
  expect(recommend(rows,saved,taste([],[])).map(t=>t.key)).toEqual(['b','c'])
  expect(recommend(rows,[],taste([],[]))).toEqual([])
})

it('tempo sem amostra não recebe nível e sessões repetidas somam a duração por parte',()=>{
  const sessions=[{work:'a',seconds:120},{work:'b',seconds:130},{work:'a',seconds:90},{work:'c',seconds:80}]
  const profiles=new Map([['a',{level:'N2'}],['b',{level:null}]])
  expect(levelDistribution(sessions,profiles)).toEqual([['N5',0],['N4',0],['N3',0],['N2',210],['N1',0]])
})

it('acomoda onze episódios na ficha larga e dimensiona capas sem contar resultados', () => {
  expect(partLayout(1329, 826)).toEqual({columns: 6, capacity: 12})
  expect(partLayout(1120, 826)).toEqual({columns: 5, capacity: 10})
  expect(partLayout(1329, 826, true)).toEqual({columns: 7, capacity: 7})
  expect(partLayout(288, 620, true)).toEqual({columns: 2, capacity: 4})
  expect(partProgress({units: 3, total: 5})).toBe(60)
  expect(partProgress({position: 32, playback: {duration: 80}})).toBe(40)
})

it('compartilha o quadro do episódio, recupera uma falha e respeita a troca do arquivo', async () => {
  const fetch = vi.fn().mockResolvedValueOnce('').mockResolvedValueOnce('jpeg').mockResolvedValueOnce('novo')
  const work = {id:'ep', path:'ep.mkv'}
  const read = () => previewFrame(work, 500, fetch)
  expect(await Promise.all([read(), read()])).toEqual(['jpeg', 'jpeg'])
  expect(fetch.mock.calls.map(x => x[1])).toEqual([500, 0])
  expect(await previewFrame({...work, fileRevision:'2'}, 500, fetch)).toBe('novo')
})
