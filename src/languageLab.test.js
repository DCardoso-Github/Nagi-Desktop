import {test,assert} from 'vitest'
import {knowledge} from './sentenceIndex.js'
import {logVisit,profileRows,commonSense,paths,contrast} from './recallTools.js'
import {captionAt,difficulty,filterClips,marked,toggleMark} from './practiceLab.js'
import {reconcile,recurring} from './chapterEdit.js'

function memoryLab(){
  const values=new Map()
  return {getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)}
}

test('consulta é local à obra, intencional e desligável',()=>{
  const store=memoryLab()
  for(let i=0;i<10;i++)assert.equal(logVisit(store,'w','山田',i*500).count,1)
  assert.equal(logVisit(store,'w','山田',31000).count,2)
  assert.equal(logVisit(store,'w','山田',31001,'ignore').skip,true)
  assert.equal(logVisit(store,'w','山田',80000).count,0)
  assert.equal(logVisit(store,'b','山田',80000).count,1)
  logVisit(store,'b','山田',80001,'toggle')
  assert.equal(logVisit(store,'b','山田',180000).count,0)
  const rows=[{id:'x',term:'読む',definition:'よむ'},{id:'b',term:'読む',definition:'read'}]
  assert.deepEqual(profileRows(rows,'quick'),[rows[0]])
  assert.deepEqual(profileRows(rows,'mono'),[rows[0]])
  assert.equal(commonSense(rows,[{card:'x',work:'1'},{card:'b',work:'2'}],'2','読む').definition,'read')
})

test('flexões e contraste preservam alternativas',()=>{
  const [steps]=paths('読む','読めなかった')
  assert.deepEqual(steps.map(x=>x.label),['Potencial','Negação','Passado'])
  assert.deepEqual(steps.map(x=>x.form),['読める','読めない','読めなかった'])
  assert.equal(contrast('読む',steps).answer,'書けなかった')
  assert.equal(contrast('書く',paths('書く','書いていなかった')[0]).answer,'読んでいなかった')
  assert.ok(paths('食べる','食べられた').length>=2)
})

test('fila local aplica assunto, novidade e ouvir depois sem modificar os cartões',()=>{
  const store=memoryLab(),index=knowledge([{term:'猫',reading:'ねこ',known:true}])
  const rows=[{card:{labels:'escola'},ex:{sentence:'猫',id:'1'}},{card:{},ex:{sentence:'猫',id:'2'}}]
  toggleMark(store,'1')
  assert.deepEqual(filterClips(rows,'escola','0',marked(store),true,index),[rows[0]])
  assert.equal(toggleMark(store,'1').size,0)
  assert.equal(difficulty(index,'猫').hide,true)
})

test('legendas mostram dúvidas, respeitam atraso e permitem revelação',()=>{
  const lex=knowledge([{term:'生',reading:'なま',known:true},{term:'生',reading:'せい',known:true}])
  const rows=[{body:'生',e:3},{body:'生',e:6}]
  assert.equal(captionAt('novel',rows,0,1,-1,lex),0)
  assert.equal(captionAt('manual',rows,0,2,-1),-1)
  assert.equal(captionAt('after',rows,1,4,-1),0)
  assert.equal(captionAt('after',rows,1,4,1),1)
  assert.equal(captionAt('after',rows,-1,10,-1),-1)
})

test('ajuste pessoal preserva cenas e não confunde abertura e recapitulação',()=>{
  const report={duration:500,marks:[{type:'op',start:0,end:90,source:'file'},{type:'ed',start:400,end:499,source:'aniskip'}],
    original:[{type:'scene',start:480,end:500}]}
  const op={type:'op',start:90,end:180,source:'personal'}
  const result=reconcile(report,{op,recap:{type:'recap',start:0,end:90,source:'personal'}})
  assert.deepEqual(result.marks.map(x=>x.end),[90,180,480])
  assert.equal(result.sections.at(-1).type,'scene')
  assert.equal(reconcile(report,{op:null}).marks.length,1)
  assert.equal(recurring([result],'op',500),undefined)
  assert.equal(recurring([result,{marks:[{...op,start:91}]}],'op',500).count,2)
})
