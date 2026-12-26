import { it, expect } from 'vitest'
import { suggestions, listeningQueue } from './studyQueue'
import { inspect } from './language'
import { knowledge } from './sentenceIndex'
import { type Card, type Example } from './core'

it('sugere até cinco termos sem cartão, sem revelar frases futuras, com preferência pela meta',()=>{
  const levels = ['海','空','花','犬','魚','水','風','木','猫','雪'].map((term,i)=>({
    term,level:i===4?'N2':'N5',reading:'かな'
  }))
  const index=knowledge([...levels,{term:'猫',reading:'かな',known:true}])
  const lines = ['海と海。','猫。','雪。','魚。','花。','犬。','風。','水。','木。','空。','魚と猫。']
  const hits=inspect(lines,levels,[],[{kind:'term',term:'雪',reading:'かな'} as Card],index)
  const before=suggestions(hits,lines,2,'N2',index)
  expect(before.map(p=>[p.hit.term,p.count])).toEqual([['海',1]])
  const after=suggestions(hits,lines,9,'N2',index)
  expect(after).toHaveLength(5)
  expect(after[0]).toMatchObject({hit:{term:'魚'},count:1,onTarget:true,best:{body:'魚。'}})
  expect(suggestions(hits,lines,10,'N2',index)[0].best.plusOne).toBe(true)
})

it('usa a última nota e só gravações disponíveis, respeita sub-baralhos e não altera a agenda',()=>{
  const cards = ['a','b','c','d'].map((id,i)=>({id,suspended:i===3?1:0,deck:i===2?'abc':'a::b'} as Card))
  const examples = ['a','b','c','d','b','a'].map((card,i)=>({
    card,id:String(i),voice:i===5?'':'voice',sentence:'海。',created:i
  } as Example))
  const reviews = [{card:'a',stamp:4,grade:3},{card:'b',stamp:2,grade:1,example:'1'},
    {card:'c',stamp:2,grade:1},{card:'a',stamp:1,grade:1}]
  const snapshot=structuredClone({cards,examples,reviews})
  expect(listeningQueue(cards,examples,reviews,'a',true).map(x=>x.ex.id)).toEqual(['1','4'])
  expect(listeningQueue(cards,examples,reviews,'a').map(x=>x.ex.id)).toEqual(['1','4','0'])
  expect({cards,examples,reviews}).toEqual(snapshot)
})
