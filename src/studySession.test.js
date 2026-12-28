import {assert,test} from 'vitest'
import {recordResult,resumeQueue,queueTitle} from './studySession.js'

test('retoma apenas uma versão elegível do cartão do mesmo dia',()=>{
  const at=new Date(2026,4,2,23,59).getTime()
  const row={id:'b',deck:'日本語',reps:3}
  const saved={...row,time:at}
  const other={...row,id:'a'}
  const queue=[other,row]
  assert.deepEqual(resumeQueue(queue,saved,at),[row,other])
  assert.deepEqual(queue,[other,row])
  assert.equal(resumeQueue([other],saved,at),undefined)
  assert.equal(resumeQueue([{...row,reps:4}],saved,at),undefined)
  assert.equal(resumeQueue([{...row,deck:'N1'}],saved,at),undefined)
  assert.equal(resumeQueue(queue,saved,at+60000),undefined)
})

test('conta respostas por baralho sem alterar o resumo de uma sessão pausada',()=>{
  const first=recordResult(new Map(),'N1',1)
  const end=recordResult(recordResult(first,'N1',3),'N2',4)
  assert.deepEqual(first.get('N1'),{answers:1,again:1})
  assert.deepEqual(end.get('N1'),{answers:2,again:1})
  assert.deepEqual(end.get('N2'),{answers:1,again:0})
  assert.equal(queueTitle(0,false,0),'Baralho vazio')
  assert.equal(queueTitle(2,false,0),'Revisão em dia')
  assert.match(queueTitle(2,true,0),/Limite/)
})
