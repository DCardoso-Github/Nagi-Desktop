import {test,assert} from 'vitest'
import {knowledge} from './sentenceIndex.js'
import {prosody} from './shadow.js'
import {adaptiveNotes} from './sidePanel.js'
import {updateSigns} from './visualText.js'

test('Pausas e periodicidade apenas em fala suficientemente sonora',()=>{
  const tone=Float32Array.from({length:8000},(_,i)=>i>=3200&&i<4800?0:.3*Math.sin(i*Math.PI/20))
  const result=prosody(tone,8000)
  assert.equal(result.duration,1)
  assert.equal(result.pauses,1)
  assert.equal(result.pitch[0],200)
  assert.equal(result.pitch[20],null)
  assert.equal(prosody(new Float32Array(8000),8000).pitch,null)
})
test('Furigana respeita a leitura da edição e omite apenas a leitura conhecida',()=>{
  const lex=knowledge([{term:'人気',reading:'にんき',known:true},{term:'人気',reading:'ひとけ'},{term:'明日',reading:'あした'}])
  const notes=[{at:0,length:2,reading:'ひとけ'},{at:2,length:2,reading:'にんき'}]
  assert.deepEqual(adaptiveNotes('人気人気',lex,notes),notes.slice(0,1))
  assert.deepEqual(adaptiveNotes('明日',lex),[{at:0,length:2,reading:'あした'}])
})
test('Texto confirmado agrupa quadros vizinhos sem misturar edições',()=>{
  const row={revision:'a',time:12,box:[0,0,1,1],text:'駅前'}
  const rows=updateSigns([row],{...row,time:13,text:' 駅 前 '})
  assert.equal(rows.length,1)
  assert.equal(rows[0].time,12)
  assert.equal(updateSigns(rows,{...row,revision:'b'}).length,2)
  assert.equal(updateSigns(rows,{...row,time:20}).length,2)
  assert.equal(updateSigns(rows,{...row,text:' '}).length,1)
})
