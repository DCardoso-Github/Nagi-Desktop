import { it,expect } from 'vitest'
import { type Item, trashView } from './trashView'
const items:Item[]=[
  {kind:'deck',name:'Japonês',id:'d',stamp:30,deck:'Japonês',amount:1,reading:'',batch:''},
  {kind:'card',name:'朝',id:'a',stamp:30,deck:'Japonês::Dia',amount:1,reading:'あさ',batch:'d'},
  {kind:'work',name:'朝 第2巻',id:'w',stamp:1,deck:'Mangá',amount:1,reading:'',batch:''},
  {kind:'card',name:'B',id:'b',stamp:40,deck:'Outro',amount:1,reading:'',batch:''},
]
const ids=(rows:Item[])=>rows.map(v=>v.id)
it('agrupa os cartões e encontra leituras dentro do baralho excluído',()=>{
  expect(ids(trashView(items,'all','','new'))).toEqual(['b','d','w'])
  expect(ids(trashView(items,'all','japonês','new'))).toEqual(['d'])
  expect(ids(trashView(items,'all','あさ','new'))).toEqual(['a'])
  expect(ids(trashView(items,'all','朝','old'))).toEqual(['a','w'])
})
it('mantém o escopo de um baralho e as datas antigas sem registro no fim',()=>{
  expect(ids(trashView(items,'card','','old','d'))).toEqual(['a'])
  expect(ids(trashView(items,'all','','old'))).toEqual(['d','b','w'])
  expect(trashView([], 'all','','new')).toEqual([])
})
