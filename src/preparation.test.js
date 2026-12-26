import {test,assert} from 'vitest'
import {following, mergeBubbles, preferred, samples, bubbleIssue} from './preparation.js'
const episode=(part,season=1,edition='BD')=>({kind:'Vídeo',id:season+'-'+part,title:'物語 第'+season+'期 第'+part+'話',edition,path:'local'})
test('same edition and season, no silent jump over a missing episode',()=>{
  const first=episode(2),part=episode(4)
  assert.equal(following(first,[episode(3,2),episode(3,1,'TV')]),null)
  const next=following(first,[episode(3,2),part])
  assert.equal(next.work.id,part.id)
  assert.match(next.gap,/parte 3/)
  assert.equal(following(first,[episode(3),{...episode(3),id:'other'}]).ambiguous,true)
})
test('samples return first, middle and last subtitle times',()=>{
  const lines=[{position:1,end:3,body:'話'},{s:4,e:6,body:'本'},{s:7,e:10,body:'次'}]
  assert.deepEqual(samples(lines).map(x=>x.at),[1,4,7])
  assert.deepEqual(samples([]),[])
})
test('track indices can change between files',()=>{
  assert.equal(preferred([{language:'eng'},{language:'ja-JP'},{language:'ja',title:'main'}],{language:'jpn',title:'MAIN'}),2)
  assert.equal(preferred([{language:'eng'}],{language:'ja'}),-1)
})
test('manual OCR overrides survive new scans and blank regions remain reviewable',()=>{
  const right={box:[.6,.1,.9,.7],text:'手動',corrected:true},left={box:[.1,.1,.4,.7],text:'次'}
  assert.deepEqual(mergeBubbles([right],[{...right,text:'誤読'},left,{box:[0,.8,.5,.9],text:'...'}]),[right,left])
  assert.equal(bubbleIssue({text:''}),'Sem texto')
  assert.equal(bubbleIssue({...right,corrected:false},left),'Conferir ordem')
})
