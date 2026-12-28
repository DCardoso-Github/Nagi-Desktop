import { expect, it, vi } from 'vitest'
import { periodAt, seasonQuery, taste } from './mediaHub.js'
import { stillTime } from './episodes.js'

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
