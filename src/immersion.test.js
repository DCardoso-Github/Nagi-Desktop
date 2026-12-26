import {test} from 'vitest'
import assert from 'node:assert/strict'
import {knowledge} from './sentenceIndex'
import {originalMatches,profile,recommend} from './immersion'

test('matches split speech in the right edition and rejects timing gaps',()=>{
  const cues=[{body:'海が',s:1,e:2},{body:'見える！',s:2,e:4},{body:'海が見える',s:12,e:14}]
  const ex={sentence:'海が見える。',pos:12}
  assert.deepEqual(originalMatches(cues,ex,true).map(m=>[m.first,m.last,m.exact]),[[2,2,true],[0,1,true]])
  assert.equal(originalMatches([cues[0],undefined,cues[1]],ex,false).length,0)
  assert.equal(originalMatches([cues[0],{...cues[1],s:7,e:9}],ex,true).length,0)
  assert.equal(originalMatches([{...cues[0],body:'星の光が今も見えるよ'}],{sentence:'星の光が今も見えるね',pos:0},true)[0].exact,false)
  assert.deepEqual(originalMatches([{...cues[0],body:'森が'}],{sentence:'海が',pos:0},true),[])
})

test('counts occurrences and distinct terms separately and accounts for subtitle density',()=>{
  const index=knowledge([{term:'猫',known:true},{term:'海',known:false}])
  const sample={total:12,readable:10,characters:100,timed:true,comic:false}
  const lines=['猫','猫','猫','海','海']
  const slow=profile(lines,{...sample,span:60},index)
  const fast=profile(lines,{...sample,span:20},index)
  assert.equal(slow.rate,.6)
  assert.deepEqual(slow.missing,[['海',2]])
  assert.equal(fast.density,300)
  assert.equal(slow.analyzed,5)
  const {now,next}=recommend([{id:1,profile:fast},{id:2,profile:slow},{id:3,profile:null}])
  assert.equal(now.id,2)
  assert.equal(next.id,1)
  assert.equal(recommend([{profile:slow},{profile:slow}]).next,undefined)
  assert.equal(profile(['。'],{...sample,span:0},index),null)
})
