import { it, expect } from 'vitest'
import { recapWindow, passageCursor, passageIndex, findPassages, visibleParagraph } from './readerContext'
import { cropBounds, findPanel } from './panelCrop'
import { clipWindow, joinedCues, validClip, preciseTime, frameTime } from './subtitleRange'

const cues=[
  {s:0.3,e:1.4,body:'今日は'},
  {s:2,e:3.6,body:'スケートの'},
  {s:4,e:6.8,body:'練習です。'},
]

it('preserva a ordem e limita o áudio ao arquivo inclusive na seleção reversa',()=>{
  const joined=joinedCues(cues,{anchor:2,edge:0})!
  expect(joined.offsets).toEqual([0,3,8])
  const clip=clipWindow(joined.cue,.1,1,3,7)
  expect(clip).toEqual({body:'今日はスケートの練習です。',s:0,e:7})
  expect(frameTime(clip,50)).toBe(3.5)
  expect(frameTime(clip,100)).toBe(6.95)
  expect(frameTime(clip,-5)).toBe(0)
})
it('invalida trechos vazios ou longos demais após ajustes',()=>{
  expect(validClip(clipWindow(cues[2],2,0,0,5))).toBe(false)
  expect(validClip({...cues[0],s:0,e:90})).toBe(true)
  expect(validClip({...cues[0],s:0,e:90.1})).toBe(false)
  expect(preciseTime(59.97)).toBe('1:00,0')
})
it('recapitula sem exibir a próxima fala em uma pausa',()=>{
  const entries=passageIndex(cues.map(({body},index)=>({index,body})))
  expect(findPassages(entries,'',passageCursor(cues,.5))).toEqual([])
  expect(findPassages(entries,'',passageCursor(cues,3.8)).map(x=>x.index)).toEqual([0,1])
  expect(findPassages(entries,'',passageCursor(cues,7)).map(x=>x.index)).toEqual([1,2])
  expect(recapWindow(12)).toEqual({s:0,e:12})
  expect(recapWindow(88)).toEqual({s:58,e:88})
})
it('encontra kana em diferentes larguras e retorna o índice original da página',()=>{
  const rows=passageIndex([{index:2,body:' '},{index:5,body:'スケート の練習'}])
  expect(findPassages(rows,'ｽｹｰﾄの',0)[0].index).toBe(5)
  expect(findPassages(rows,'すけーと',0)[0].index).toBe(5)
  expect(findPassages(rows,'氷',0)).toHaveLength(0)
})
it('acompanha o primeiro parágrafo legível nos dois sentidos de leitura',()=>{
  const box=(left:number,top:number,right:number,bottom:number)=>
    ({left,top,right,bottom,width:right-left,height:bottom-top}) as DOMRect
  const view=box(0,0,300,400)
  expect(visibleParagraph([box(0,-20,300,2),box(0,10,300,100)],view,false)).toBe(1)
  expect(visibleParagraph([box(320,0,500,400),box(200,0,310,400),box(0,0,190,400)],view,true)).toBe(1)
  expect(visibleParagraph([],view,true)).toBe(-1)
})
it('isola o quadro do balão entre painéis de larguras diferentes',()=>{
  const ink=new Uint8Array(200*300).fill(1)
  ink.fill(0,100*200,110*200)
  for(let y=110;y<300;y++) ink.fill(0,y*200+80,y*200+90)
  expect(findPanel(200,300,ink,[120,150,140,175])).toEqual([90,110,200,300])
})
it('aceita seleção de baixo para cima e impede que o recorte saia da página',()=>{
  expect(cropBounds(110,80.2,-3,9.7,100,200)).toEqual([0,9,100,81])
  expect(cropBounds(100,200,101,220,100,200)).toEqual([99,199,100,200])
})
