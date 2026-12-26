import assert from 'node:assert/strict'
import {test} from 'vitest'
import {mergeCollection,project} from './collectionV2.js'
import {listsFrom,operation,order,adjacent,checkpoint,restoreRange,advanceClock} from './playQueue.js'

const work=(n,values={})=>({kind:'Vídeo',title:'空 第6期 第'+n+'話',series:'空',id:'w'+n,path:'local.mkv',changed:1,...values})
test('ordem de temporada não pula lacunas, especiais ou edições',()=>{
  const w=work(2)
  const seq=order(w,[work(3),w,work(1),work(4,{title:'空 第7期 第4話'})])
  assert.equal(seq.rows.length,3)
  assert.equal(adjacent(seq,-1).row.id,'w1')
  assert.equal(adjacent(seq,1).row.id,'w3')
  for(const next of [work(4),work(3,{title:'空 第6期 第3話 OVA'}),work(3,{remote:true}),work(3,{fileOnline:0})]){
    assert.ok(!adjacent(order(w,[w,next]),1).row)
  }
  assert.ok(adjacent(order(w,[w,work(3),work(3,{id:'duplicate'})]),1).reason)
})
test('edições intercaladas mantêm a ocorrência selecionada e não carregam caminhos de mídia',()=>{
  const w=work(1),audio=work(9,{kind:'Escuta',path:'local.mp3'})
  const event=(at,type,item,values={},ref=w)=>operation(ref,{list:'xyz',type,item,...values},at)
  const desk=[event(1,'create','',{name:'Escutar'}),event(2,'add','a'),event(3,'add','b',{},audio),event(5,'select','b')]
  const phone=[event(4,'add','c'),event(6,'move','c',{before:'a'}),event(7,'remove','a'),event(8,'rename','',{name:'Estudo'})]
  const mixed=mergeCollection(desk,phone,desk)
  assert.doesNotMatch(JSON.stringify(mixed),/local\.(mp3|mkv)/)
  const [list]=listsFrom(mixed)
  assert.deepEqual([list.name,list.cursor,list.auto],['Estudo','b',false])
  assert.deepEqual(list.rows.map(x=>x.id),['c','b'])
  assert.deepEqual(listsFrom(mergeCollection(phone,desk)),[list])
  const view=order(audio,[w,audio],list)
  assert.equal(adjacent(view,-1).row.work.id,w.id)
  assert.equal(adjacent(order(audio,[audio],list),-1).row,undefined)
  assert.equal(listsFrom(mergeCollection(mixed,[event(9,'delete')])).length,0)
})
test('retoma a seleção pelos tempos e respeita reset posterior',()=>{
  const w=work(1), resume={position:20,playback:checkpoint({playbackRate:1.25,duration:75},[10,20])}
  const event={id:'ev',kind:'evidence',work:w.id,v:2,at:3000,session:'s',parts:[],resume}
  const {playback,position}=project([w],[],[event]).works[0]
  assert.equal(position,20)
  assert.equal(playback.speed,1.25)
  assert.deepEqual(restoreRange([{s:10},{s:20}],playback.selection),{anchor:0,edge:1})
  assert.equal(restoreRange([{position:10},{position:18}],playback.selection),undefined)
  const reset={id:'r',kind:'reset',work:w.id,v:2,at:4000}
  assert.equal(project([w],[],[event,reset]).works[0].playback,undefined)
})
test('avanço é optativo, bloqueável e cancelável',async()=>{
  const events=[]
  const flow={enabled:true,seconds:0,blocked:()=>false,tick:n=>events.push(n),play:()=>events.push('play')}
  advanceClock({...flow,enabled:false})
  advanceClock({...flow,blocked:()=>true})
  advanceClock(flow)
  advanceClock({...flow,seconds:1})()
  await new Promise(resolve=>setTimeout(resolve,1100))
  assert.deepEqual(events,[null,'play',1])
})
