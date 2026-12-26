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
  assert.deepEqual(recommend([{profile:slow},{profile:fast}]),{})
  const enough=Array(10).fill(['猫','海','空']).flat()
  const full=span=>profile(enough,{...sample,span},index)
  const {now,next}=recommend([{id:1,profile:full(20)},{id:2,profile:full(60)},{id:3,profile:null}])
  assert.equal(now.id,2)
  assert.equal(next.id,1)
  assert.equal(recommend([{profile:slow},{profile:slow}]).next,undefined)
  assert.equal(profile(['。'],{...sample,span:0},index),null)
})

import {occurrence} from './sentenceIndex.js'
import {profileAsync} from './immersion.js'
import {suggestions} from './studyQueue.js'
test('the full local vocabulary sample is position independent and recalculates mastery',async()=>{
  const k=knowledge([{term:'猫',known:true},{term:'犬',known:false}])
  const stats={characters:36000,readable:600,total:600}
  for(const line of ['猫。'.repeat(15)+'犬。'.repeat(15),'犬。'.repeat(15)+'猫。'.repeat(15)]){
    const lines=Array(600).fill(line)
    const p=profile(lines,stats,k)
    assert.equal(p.rate,.5)
    assert.equal(p.fraction,1)
    assert.equal(p.analyzed,36000)
    assert.equal(profile(lines,stats,knowledge([{term:'猫',known:true},{term:'犬',known:true}])).rate,1)
    assert.equal(await profileAsync(lines,stats,k,()=>false),null)
  }
  const large=profile(['猫。'.repeat(36000)+'犬。'.repeat(36000)],{...stats,characters:144000},k)
  assert.equal(large.rate,.5)
  assert.equal(large.fraction,.5)
  assert.equal(large.analyzed,72000)
  assert.equal(profile(['😸海'],{characters:2},k).analyzed,2)
})

test('shared lexemes keep original offsets and compound boundaries with or without ICU',()=>{
  const native=Intl.Segmenter
  try {
    for(const seg of [native,undefined]){
      Intl.Segmenter=seg
      const words=['私','明日','帰る','読む','食べる','先生','生','将来','夢'].map(term=>({term,known:true}))
      const k=knowledge(words)
      const out=[]
      k.scan('🌊私は明日帰ります。読めなかった。食べさせられた。先生。将来の夢。',x=>out.push(x))
      assert.deepEqual(out.map(x=>x.lemma),['私','明日','帰る','読む','食べる','先生','将来','夢'])
      assert.deepEqual([out[0].at,out[0].end],[2,3])
      assert.equal(occurrence('先生','生'),undefined)
      assert.deepEqual(occurrence('先生','生','kanji'),{surface:'生',at:1})
      assert.equal(occurrence('将来の夢','将来').at,0)
      assert.equal(occurrence('読めなかった','読む').surface,'読めなかった')
      assert.equal(occurrence('食べさせられた','食べる').surface,'食べさせられた')
    }
  } finally {Intl.Segmenter=native}
})

test('speech recovery flags meaning changes without discarding manual choices',()=>{
  const match=(sentence,body)=>originalMatches([{body,s:4,e:7}],{sentence,pos:4},true)[0]
  assert.match(match('明日の朝は駅の前で待ってください','明日の朝は駅の前で待たないでください').warning,/negação/)
  assert.match(match('待ってください','待たないでください').warning,/negação/)
  assert.match(match('今日の支払いは1.5万円になります','今日の支払いは15万円になります').warning,/número/)
  assert.match(match('明日の朝は田中さんと駅の前で待ってください','明日の朝は山田さんと駅の前で待ってください').warning,/nome/)
  assert.equal(match('海が見えた。','海が見えた！').type,'equivalent')
  assert.equal(match('海が見えた。','海が見えた。').type,'exact')
})
test('study picks use distributed visible occurrences and exclude spoilers',()=>{
  const k=knowledge([{term:'猫',known:true},{term:'犬'}])
  const rows=[...Array(16).fill('犬と空'),'猫と空',...Array(900).fill('犬と空'),'猫と空']
  const hit={term:'空',reading:'そら',level:'N5',kind:'term',state:'Sem cartão',
    places:rows.map((_,line)=>({line,at:2,surface:'空'}))}
  const pick=n=>suggestions([hit],rows,n,'N5',k)[0]
  assert.equal(pick(16).best.line,16)
  assert.equal(pick(15).best.plusOne,false)
  assert.equal(pick(15).places.length,16)
  assert.equal(pick(rows.length-1).best.line,rows.length-1)
  assert.ok(pick(16).best.reason)
})
