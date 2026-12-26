import {test,assert} from 'vitest'
import {Evidence, mergeCollection, project, totals, baseLength, available} from './collectionV2.js'
const w={id:'ep1',title:'空',kind:'Vídeo',path:'local.mkv',position:900,progress:'15:00'}
const entry=(id,at,from,to,extra={})=>({id,work:w.id,v:2,kind:'entry',at,stamp:at,offset:0,ranges:[[from*1000,to*1000]],...extra})
const view=(...ops)=>project([w],[],mergeCollection(ops))
test('first valid occurrence owns the overlap across devices, with stable replay',()=>{
  const a=entry('a',1000,0,600),b=entry('b',2000,480,900)
  const db=view(b,a,b)
  assert.equal(totals(db.sessions).seconds,900)
  assert.equal(db.sessions[0].seconds,300)
  assert.equal(view(a,b,{...entry('del',3000,0,0),kind:'remove',target:'a'}).sessions[0].seconds,420)
  const edit={...entry('edit',4000,0,0),kind:'edit',target:'b',patch:{ranges:[[200000,500000]]}}
  assert.equal(totals(view(a,b,edit).sessions).seconds,600)
})
test('reset gates late checkpoints and old imports, next generation counts again',()=>{
  const reset={kind:'reset',id:'clear',work:w.id,ids:[w.id],v:2,at:5}
  const late=entry('offline',200,0,600)
  const session={id:'legacy',work:w.id,seconds:450,stamp:50}
  assert.equal(project([w],[session],{}).sessions[0].seconds,450)
  const cleared=project([w],[session],{late,reset})
  assert.equal(cleared.sessions.length,0)
  assert.equal(cleared.works[0].position,0)
  assert.equal(cleared.works[0].status,'Planejada')
  assert.equal(totals(view(late,reset,entry('new',210,0,60,{gen:'clear'})).sessions).seconds,60)
})
test('double speed and seeking, reread, corrected OCR, timezone and narration',()=>{
  const e=new Evidence(w)
  e.tick(0,1,2);e.tick(2,1,2);e.tick(92,1,2);e.tick(94,1,2);e.tick(null,1)
  e.visit(1,'<ruby>空<rt>そら</rt></ruby> と 海')
  e.visit(1,'空と海')
  assert.equal(baseLength('<ruby>空<rt>そら</rt></ruby> と 海'),3)
  const proof=e.snapshot('s')
  const db=project([w],[{id:'s',work:w.id,seconds:10,stamp:10}],{proof})
  assert.deepEqual(totals(db.sessions),{seconds:4,pages:0,chars:3})
  const day=view(entry('a',1000,0,0,{offset:180,positions:{p3:1,p4:2}}),entry('b',2000,0,0,{positions:{p3:5,p9:0}}))
  assert.equal(day.sessions[1].day,'1969-12-31')
  assert.deepEqual(totals(day.sessions),{seconds:0,pages:3,chars:7})
})
test('no estimates for completion, filenames and titles do not establish identity',()=>{
  assert.equal(available(w,'ready'),true)
  assert.equal(available({...w,archived:true},'ready'),false)
  assert.equal(available({...w,path:''},'remote'),true)
  const works=[w,{...w,id:'ep2'}]
  const ops=[entry('a',10,0,30),entry('b',11,0,30,{work:'ep2'})]
  assert.equal(totals(project(works,[],ops).sessions).seconds,60)
  const link={kind:'personal',v:2,id:'link',work:'ep2',at:12,data:{linkTo:w.id}}
  assert.equal(totals(project(works,[],[...ops,link]).sessions).seconds,30)
  assert.equal(totals(project(works,[],[...ops,link,{...link,id:'split',at:13,data:{linkTo:''}}]).sessions).seconds,60)
  const record=view(entry('m',1000,0,0,{complete:true}))
  assert.equal(record.works[0].status,'Concluída')
  assert.equal(record.sessions[0].seconds,0)
})
