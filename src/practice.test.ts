import { expect, it } from 'vitest'
import type { Card,Example } from './core'
import { checkDictation, pauseLength, reinforcement, alreadyAttached } from './practice'

const card={id:'1',kind:'term',term:'海',reading:'うみ',deck:'日本語::練習'} as Card
const ex={card:'1',sentence:'海です。',offset16:0,target:'海',work:'a',pos:1} as Example

it('distingue erros de grafia, aceita a leitura e ignora pontuação e largura',()=>{
  for(const text of ['海です','うみです','ｳﾐ　デス！'])
    expect(checkDictation(ex,card,text)?.edits).toBe(0)
  const result=checkDictation(ex,card,'海す')
  expect(result?.edits).toBe(1)
  expect(result?.parts.filter(p=>p.wrong)).toEqual([{expected:'で',answer:'',wrong:true}])
  expect(checkDictation(ex,card,'海でです')?.edits).toBe(1)
  expect(checkDictation(ex,card,'海デシ')?.edits).toBe(1)
  expect(checkDictation(ex,card,'。')).toBeNull()
  expect(checkDictation(ex,card,'海'.repeat(401))).toBeNull()
  expect(checkDictation({...ex,sentence:'海と海',offset16:2},card,'うみと海')?.edits).toBeGreaterThan(0)
  expect(checkDictation({...ex,sentence:'海と海',offset16:2},card,'海とうみ')?.edits).toBe(0)
})
it('calcula a pausa pela duração efetiva da gravação',()=>{
  expect(pauseLength(4,.8)).toBe(5)
  expect(pauseLength(600,1)).toBe(30)
  expect(pauseLength(NaN,1)).toBe(2)
})
it('prioriza o último erro, inclui difíceis por opção e considera o cartão e a obra de destino',()=>{
  const cards=[card,{...card,id:'2'},{...card,id:'3',suspended:1},{...card,id:'4'}]
  const reviews=cards.map(c=>({card:c.id,grade:c.id==='2'?2:1,stamp:10}))
  reviews.unshift({card:'4',grade:3,stamp:11})
  expect(reinforcement(cards,reviews).map(r=>r.card.id)).toEqual(['1'])
  expect(reinforcement(cards,reviews,'日本語',true).map(r=>r.card.id)).toEqual(['1','2'])
  expect(alreadyAttached([ex],'1','a',ex.sentence,1.00005)).toBe(true)
  expect(alreadyAttached([ex],'1','b',ex.sentence,1)).toBe(false)
  expect(alreadyAttached([ex],'2','a',ex.sentence,1)).toBe(false)
})
