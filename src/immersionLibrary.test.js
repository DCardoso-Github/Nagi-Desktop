import {test,expect} from 'vitest'
import {project} from './collectionV2.js'
import {periodStart, recommendations, summarize, textMeter, vocabulary, weightedLevel} from './immersionLibrary.js'

const reference=Array.from('水風雨海犬猫鯨島山家空星魚雪花本').map((term,i)=>({term,reading:term,level:i<14?'N5':i===14?'N3':'N1'}))
const sample={lines:Array(5).fill(reference.map(x=>x.term).join(' '))}

test('a dificuldade estimada da amostra é independente do conhecimento pessoal',async()=>{
  const unknown=await textMeter(reference,()=>false)(sample)
  const known=await textMeter(reference,()=>true)(sample)
  expect(unknown).toMatchObject({level:'N4',rate:0,distinct:16,count:80,found:80})
  expect(known).toEqual({...unknown,rate:1})
})
test('sem amostra representativa, o nível fica em aberto',async()=>{
  const classify=textMeter(reference,()=>false)
  expect(await classify(null)).toBeNull()
  expect((await classify({lines:sample.lines.slice(0,2)})).level).toBeNull()
  expect((await classify({lines:Array(90).fill('風')})).level).toBeNull()
  expect((await classify({...sample,total:100,readable:20})).level).toBeNull()
  expect(await classify({lines:Array(180).fill(sample.lines[0])},()=>false)).toBeNull()
})
const story={key:'series'}, stories=new Map([['s1',story],['s2',story]])
const stamp=new Date(2026,11,28,12).getTime()
const entry=(id,work,from,to)=>({id,work,v:2,kind:'entry',at:stamp,stamp,ranges:[[from*1000,to*1000]],positions:{p1:8}})
test('tempo, páginas, caracteres e gêneros partem das sessões corrigidas de cada episódio',()=>{
  const db=project([{id:'s1'},{id:'s2'}],[],[
    entry('a','s1',0,100),entry('b','s1',60,150),entry('c','s2',0,50),
    {...entry('e','s1',0,0),kind:'edit',target:'b',patch:{ranges:[[60000,120000]]}},
  ])
  const genres=new Map([['s1',['Ação','Drama']],['s2',['Drama']]])
  const recent=summarize({...db,reviews:[{stamp},{stamp:1}]},stories,genres,'2026-12-01')
  expect(recent).toMatchObject({active:1,reviews:1,seconds:170,pages:2,chars:16,ranking:[['Drama',170],['Ação',120]]})
  expect(recent.recent).toHaveLength(1)
  expect(summarize({...db,reviews:[]},stories,genres,'2027-01-01').consumed).toHaveLength(0)
  expect(periodStart(30,stamp)).toBe('2026-11-29')
})
test('a média só pesa partes avaliadas e informa o denominador total',()=>{
  const rows=[{work:'a',seconds:60},{work:'b',seconds:180},{work:'c',seconds:60}]
  const levels=new Map([['a',{level:'N5'}],['b',{level:'N1'}]])
  expect(weightedLevel(rows,levels)).toEqual({mean:2,duration:240,total:300})
  expect(weightedLevel(rows,new Map()).mean).toBeNull()
})
test('consultas, exemplos únicos e domínio não se confundem entre episódios',()=>{
  const cards=[{id:'a',term:'星',reading:'ほし',kind:'term'},{id:'b',term:'水',kind:'term'},{id:'c',term:'夜',kind:'kanji'}]
  const examples=['a','a','b','c','a'].map((card,i)=>({card,work:i?'s2':'s1',created:stamp}))
  const events=[{id:'["s2","犬"]',last:stamp},{id:'["s1","空"]',last:1},{id:'ilegível',last:stamp}]
  const bank=vocabulary({cards,examples,lookups:{events},known:t=>t==='星'},stories,'2026-12-01')
  expect(bank.saved.size).toBe(2)
  expect([...bank.queried.values()].map(x=>x.term)).toEqual(['犬'])
  expect([...bank.byStory.get('series').mastered.values()].map(x=>x.term)).toEqual(['星'])
})
test('as sugestões explicam a preferência e excluem a obra em destaque',()=>{
  const candidates=['a','b','c','d'].map(id=>({work:{id,status:id==='c'?'Em andamento':'Planejada'},story,genres:id==='b'?['Ação']:[]}))
  const scores=new Map([['d',{count:100,rate:.75}]])
  const list=recommendations(candidates,[['Ação',130]],scores,'a')
  expect(list.map(s=>s.work.id)).toEqual(['c','b','d'])
  expect(list.map(s=>s.reason)).toEqual(['Continue de onde parou','Você acompanha ação','75% de cobertura pessoal'])
})

test('um termo repetido não desloca toda a obra para N1, mas uma amostra avançada sim',async()=>{
  const frequent=await textMeter(reference,()=>false)({lines:[...sample.lines,'本 '.repeat(140)]})
  expect(frequent.level).toBe('N4')
  const advanced=await textMeter(reference.map(w=>({...w,level:'N1'})),()=>false)(sample)
  expect(advanced.level).toBe('N1')
  const easy=await textMeter(reference.map(w=>({...w,level:'N5'})),()=>false)(sample)
  expect(easy.level).toBe('N5')
})
