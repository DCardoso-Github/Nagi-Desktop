import {test,assert} from 'vitest'
import {diagnose,arrange,reorder} from './cardCare.js'
import {envelope,suggest,bestFrames,frameStats,soften,comparisonGain} from './clipQuality.js'
test('diagnóstico não altera a coleção nem confunde homógrafos',()=>{
  const c={id:'c',term:'人気',reading:'にんき',kind:'term',definition:'popular',word_audio:'audio'}
  const e={id:'s',card:'c',sentence:'🌊人気',target:'人気',offset16:1,voice:'voz'}
  const log=[1,1,1,3].map((grade,i)=>({card:'c',grade,stamp:10-i}))
  const [r]=diagnose([c,{...c,id:'k',reading:'ひとけ'}],[e],log,[],['empty:s'])
  assert.deepEqual(r.issues,['lapses','empty','spelling'])
  assert.equal(r.fixes[0].to,2)
  assert.equal(e.offset16,1)
  assert.equal(diagnose([c],[{...e,sentence:'人気と人気'}],[],[])[0].fixes.length,0)
  assert.ok(diagnose([c,{...c,id:'d'}],[e],[],[])[0].issues.includes('duplicate'))
})
test('ordem estável com exemplos ausentes e novos',()=>{
  const a=[{id:'a'},{id:'b'},{id:'c'}]
  const order=reorder(a,2,0)
  assert.deepEqual(arrange(a,order),[a[2],a[0],a[1]])
  assert.deepEqual(arrange([a[0],{id:'x'},a[2]],order).map(e=>e.id),['c','a','x'])
  assert.equal(a[0].id,'a')
})
test('envelopes sintéticos com ruído, ataque e fim além da legenda',()=>{
  for(let i=0;i<60;i++){
    const x=Float32Array.from({length:3000},(_,j)=>(j%2?1:-1)*(.0001*(j%7)))
    const a=990-4*i,b=2010+5*i
    x.fill(.1+i*.005,a,b)
    const values=envelope(x,1000)
    const {start,end}=suggest(values,0,3,1,2)
    assert.ok(start<=a/1000&&end>=b/1000&&start>=0&&end<=3)
    assert.ok(comparisonGain(values)<=1)
  }
  assert.deepEqual(suggest(Array(200).fill(0),0,2,.6,1),{start:.6,end:1})
})
test('quadros sintéticos descartam preto, transição e priorizam contornos',()=>{
  function frame(time,base,k){
    const p=Uint8ClampedArray.from({length:32*32*4},(_,j)=>base+(Math.floor(j/4)%2?k:-k))
    return {time,...frameStats(p,32,32)}
  }
  const movies=[frame(0,0,0),frame(.25,90,6),frame(.5,90,55),frame(.75,90,20),frame(1,200,35)]
  assert.deepEqual(bestFrames(movies,.5).map(f=>f.time),[.5,.75,.25])
  assert.deepEqual(bestFrames([movies[0]],0),[])
})
test('redução de blocos mantém traço escuro atravessando dois blocos de processamento',()=>{
  const pixels=new Uint8ClampedArray(256*8*4).fill(245)
  pixels.fill(0,256*3*4,256*4*4)
  pixels[4*(256+127)]=235
  const result=soften(pixels.slice(),256,8,true,true)
  assert.equal(result[4*(256*3+128)],0)
  assert.ok(result[4*(256+127)]>235)
  assert.equal(pixels[4*(256+127)],235)
})
