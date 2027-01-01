import {test,assert} from 'vitest'
import {knowledge} from './sentenceIndex.js'
import {profile} from './immersion.js'
import * as plan5 from './studyPlan.js'
test('counts independent evidence, homophones and unknown senses without growing the reference',()=>{
  const reference=[{key:'v雨|あめ',term:'雨'},{key:'v飴|あめ',term:'飴'},{key:'k雨',term:'雨'}]
  const cards=[{id:'1',term:'雨',reading:'アメ',definition:'rain',reps:1},{id:'2',term:'雨',reading:'あめ',definition:'shower'},
    {id:'3',term:'星空',reading:'ほしぞら'}]
  const report=plan5.evidenceMap({reference,cards,reviews:[],examples:[{card:'3',sentence:'星空'}],rank:t=>t.term==='飴'?3:0,
    seen:['k雨'],lex:knowledge(cards),log:{events:[{id:JSON.stringify(['w','雨']),kind:'term',reading:'あめ',count:1}]}})
  const result=report.summary(reference)
  assert.deepEqual(result.counts,[1,2,2,1])
  assert.equal(result.total,3)
  assert.equal(report.missing.length,2)
  assert.deepEqual(report.outside[0].samples,['星空'])
  assert.equal(report.outside[0].level,undefined)
  assert.equal(reference.length,3)
})
test('offers a different clip per listening error group without duplicate grades',()=>{
  const cards=[{id:1,term:'海'}], examples=[{id:'a',card:1,sentence:'海だ',voice:'x'},{id:'b',card:1,sentence:'海が見える',voice:'y'}]
  const error={stamp:20,card:1,example:'a',grade:1,skill:'listening'}
  const reviews=[{...error,id:1},{...error,id:2},{...error,id:2},{...error,id:3,skill:'reading'}]
  const before=JSON.stringify({cards,reviews})
  const tasks=plan5.drills(cards,examples,reviews)
  assert.equal(tasks[0].count,2)
  assert.equal(tasks[0].other.voice,'y')
  assert.equal(tasks[1].skill,'reading')
  assert.equal(JSON.stringify({cards,reviews}),before)
})
test('previews disjoint occurrences once and skips ignored names',()=>{
  const lex=knowledge(['東京大学','東京','海','山','田中','川','星','空'].map(term=>({term})))
  const p=profile(['東京大学','東京大学','田中','山','川','星','空','海'],{characters:15},lex)
  const skip=plan5.ignoredTerms('w',{ignored:[JSON.stringify(['w','田中'])]})
  const terms=plan5.preparation(p,skip).map(x=>x[0])
  assert.equal(terms.length,5)
  assert.equal(terms.includes('田中'),false)
  assert.equal(plan5.projection(p,['田中','東京大学','東京大学','東京'],skip).additional,2)
  assert.equal(p.rate,0)
  assert.equal(lex.state('東京大学'),'new')
})
test('keeps the current part, respects refusals and separates network media',()=>{
  const works=[1,2,3].map(i=>({id:String(i),title:'花 第'+i+'話',kind:'Vídeo',path:'a',status:i===1?'Concluída':'Novo'}))
  assert.equal(plan5.currentParts(works.reverse())[0].id,'2')
  const p={occurrences:40,familiar:30,rate:.75,blocks:2,difficult:1}
  const rows=[...works.map(work=>({work,profile:p})),{work:{id:'4',remote:true}},{work:{id:'5',path:'b'}}]
  const data=plan5.suggestions(rows,{feedback:{'1':'skip','2':'like'}})
  assert.deepEqual(data.ranked.map(x=>x.work.id),['2','3'])
  assert.equal(data.ranked[0].density,.5)
  assert.equal(data.remote.length,1)
  assert.equal(data.insufficient,1)
})
test('plans seven local days with a personal median, no rescheduling and no suspended cards',()=>{
  const now=+new Date(2026,11,31,15)
  const cards=[{due:0,reps:1},{due:+new Date(2027,0,1),reps:2},{due:1,reps:3,suspended:true},{due:0,reps:0},{due:+new Date(2027,0,7),reps:2}]
  const before=JSON.stringify(cards)
  const times=[1000,3000,500,5000,7000].map(duration=>({stamp:now,duration}))
  const w=plan5.forecast(cards,times,now,4)
  assert.deepEqual(w.days.map(x=>x.reviews),[1,1,0,0,0,0,0])
  assert.equal(w.goal,5)
  assert.equal(w.fresh,1)
  assert.equal(w.median,3000)
  assert.equal(plan5.forecast(cards,times.slice(1),now).median,null)
  assert.equal(plan5.forecast(cards,times,now,4,true).goal,1)
  assert.equal(JSON.stringify(cards),before)
})

test('a agenda respeita adiamentos de novos e revisões sem alterar a data do FSRS',()=>{
  const now=+new Date(2026,1,6,14)
  const deferred=+new Date(2026,1,7)
  const cards=[{reps:1,due:now-1000,deferred},{reps:0,due:0,deferred}]
  const plan=plan5.forecast(cards,[],now,0,false,()=>true)
  assert.equal(plan.fresh,0)
  assert.deepEqual(plan.days.map(d=>d.reviews),[0,1,0,0,0,0,0])
  assert.equal(cards[0].due,now-1000)
})
