import { expect, it } from 'vitest'
import { initial, type Card } from './core'
import { wordKnowledge } from './jlpt'
import { grammarSightings, inspect } from './language'
import { knowledge, occurrence, rankSentences, readingAlias, searchStem } from './sentenceIndex'

it('encontra construções do JLPT sem juntar frases distintas nem contar a mesma forma duas vezes', () => {
  const topics = ['てしまう / 〜ちゃう','しか〜ない','ことにする','ようになる'].map(term=>({key:term,term}))
  const examples = ['食べちゃった。','行くことにしました。','一つしか残っていない。','泳げるように','なりました。']
  expect(grammarSightings(topics,examples.map(sentence=>({sentence}))))
    .toEqual(new Set(topics.slice(0,3).map(t=>t.key)))
  expect(grammarSightings(topics,[{sentence:'しかし、行かない。'}]).size).toBe(0)
})

it('exige confirmação para homófonos escritos em kana e não os trata como i+1', () => {
  const index = knowledge([{term:'猫',known:true}])
  const target = {term:'食べる',reading:'タベル'}
  const rows = [{body:'猫がたべた。',line:0}]
  expect(rankSentences(rows,target,index)).toHaveLength(0)
  expect(rankSentences(rows,target,index,readingAlias(target))[0])
    .toMatchObject({surface:'たべた',at:2,byReading:true,plusOne:false})
})

it('localiza a forma no texto original sem confundir apenas o radical com o verbo', () => {
  for (const [term,surface] of [['食べる','食べました'], ['泳ぐ','泳いだ'], ['行く','行って'],
    ['見る','見なかった'],['読む','読んで'], ['書く','書きませんでした'], ['来る','来た'],
    ['会う','会わない'], ['面白い','面白かった'], ['勉強する','勉強した'], ['する','した']]) {
    expect(surface).toContain(searchStem(term))
    expect(occurrence('🌊'+surface+'。',term)).toEqual({surface,at:2})
  }
  expect(occurrence('食べ物です','食べる')).toBeUndefined()
  expect(occurrence('将来の夢','将来')).toEqual({at:0,surface:'将来'})
  expect(occurrence('海','')).toBeUndefined()
})

it('prioriza i+1 com domínio por leitura, respeitando marcação manual e palavras fora da lista', () => {
  const target = {term:'食べる', reading:'たべる'}
  const card = {kind:'term',term:'猫',reading:'ネコ',mastery:'Dominado'} as Card
  const rows = ['未登録語を食べた。','食べた。','猫が魚を食べました。'].map((body,line)=>({line,body}))
  const db = {...initial,cards:[card],settings:[{key:'study:v魚|さかな',value:'Dominado'}]}
  const index = wordKnowledge(db)
  expect(index.state('猫','ねこ')).toBe('known')
  expect(index.state('魚','さかな')).toBe('known')
  const ranked = rankSentences(rows,target,index)
  expect(ranked[0]).toMatchObject({line:2,at:4,surface:'食べました',plusOne:true})
  expect(ranked.filter(r => r.plusOne)).toHaveLength(1)
  db.settings.push({key:'study:v猫|ねこ',value:'Aprendendo'})
  expect(rankSentences(rows,target,wordKnowledge(db)).some(r => r.plusOne)).toBe(false)
  db.settings.push({key:'study:v食べる|たべる',value:'Dominado'})
  expect(wordKnowledge(db).state(target.term,target.reading)).toBe('known')
})

it('não atribui o domínio de um homógrafo à outra leitura nem marca o alvo conhecido como novo', () => {
  const index = knowledge([{term:'今日',reading:'きょう',known:true},
    {term:'今日', reading:'こんにち'}, {term:'猫',known:true}, {term:'魚',known:true}])
  expect(index.state('今日')).toBe('uncertain')
  expect(index.state('今日','こんにち')).toBe('new')
  const rows = [{line:0,body:'今日は猫です。'},{line:1,body:'猫と魚。'}]
  expect(rankSentences(rows,{term:'猫'},index).some(r=>r.plusOne)).toBe(false)
  expect(rankSentences(rows,{term:'今日'},index)[0].plusOne).toBe(false)
})

it('oferece o trecho correto para cada ocorrência sem inflar o relatório em segundo plano', () => {
  const lines = ['猫が歩いた。','🌊歩きました。']
  const target = {term:'歩く',reading:'あるく',level:'N5'}
  const [hit] = inspect(lines,[target],[],[],knowledge([target]))
  expect(hit.places).toEqual([{line:0,at:2,surface:'歩いた'},{line:1,at:2,surface:'歩きました'}])
  expect(inspect(lines,[target],[],[])[0].places).toBeUndefined()
})
