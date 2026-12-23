import { grammarSections, studyNote } from './grammarGuide'
import { describe, it, expect } from 'vitest'
import { initial, type Card } from './core'
import { areas, activity, course, coverage, grammarLevel, levels, starter, type Syllabus } from './jlpt'
const training = { words: [], grammar: [] }
const card = (term: string, reading: string): Card =>
  ({
    term,
    reading,
    kind: 'term',
    reps: 5,
    stability: 22,
    due: Date.now() + 600_000,
    mastery: '',
  }) as Card
describe('Trilha JLPT', () => {
  it('todas as frases permitem destaque literal do alvo e cobrem os cinco níveis', () => {
    expect(starter).toHaveLength(102)
    for (const lesson of starter.filter(row => row.grammar)) expect(studyNote(lesson.term)).toHaveLength(2)
    for (const row of starter) {
      expect(row.example).toContain(row.term)
      expect(levels).toContain(row.level)
      expect(row.meaning).toBeTruthy()
    }
    for (const level of levels) {
      const list = course(initial, training).filter((t) => t.level === level)
      for (const area of areas) expect(list.some((t) => t.area === area)).toBe(true)
    }
  })
  it('extrai nível do cabeçalho do pacote japonês e não de uma fórmula N1 + N2', () => {
    expect(grammarLevel('【【JLPT N１】文法・例文：〜あっての】')).toBe('1')
    expect(grammarLevel('[JLPT レベル]\n N4')).toBe('4')
    expect(grammarLevel('N1 + あってのN2')).toBeUndefined()
  })
  it('fixa as quinze listas e os 2.136 Jōyō mesmo sem dicionários ou cartões',()=>{
    const items=course(initial)
    expect(levels.map(level=>areas.map(area=>items.filter(t=>t.level===level&&t.area===area).length))).toEqual([
      [674,81,84],[630,98,169],[1659,101,387],[1778,123,398],[3070,123,1345],
    ])
    expect(new Set(items.map(t=>t.key)).size).toBe(items.length)
    const joyo=items.filter(t=>t.grade)
    expect(new Set(joyo.map(t=>t.term)).size).toBe(2136)
    expect([1,2,3,4,5,6,8].map(g=>joyo.filter(t=>t.grade===g).length)).toEqual([80,160,200,202,193,191,1110])
    expect(joyo.every(t=>t.strokes && (t.on||t.kun))).toBe(true)
    expect(joyo.find(t=>t.term==='𠮟')).toBeTruthy()
    expect(items.find(t=>t.term==='しか〜ない')?.level).toBe('N4')
    expect(items.find(t=>t.term==='しかない')?.level).toBe('N3')
  })
  it('distingue leituras e sentidos, agrupando duplicatas no nível e mantendo a prioridade da primeira fonte', () => {
    const idx: Syllabus = {
      words: [
        { term: '生', reading: 'なま', level: 'N4' },
        { term: '生', reading: 'せい', level: 'N2' },
        { term: '先生', reading: 'せんせい', level: 'N5' },
      ],
      grammar: [
        { term: '〜あっての', definition: '【JLPT N１】', dict: 'A' },
        { term: 'あっての', definition: '【JLPT N２】', dict: 'B' },
      ],
    }
    const c = card('生', 'ナマ')
    const gram = { ...card('あっての', 'あっての'), kind: 'grammar' }
    const list = course({ ...initial, cards: [c, c, gram] }, idx)
    const vocab = list.filter((t) => t.area === areas[0])
    expect(coverage(vocab)).toEqual({ total: 7811, known: 1, learning: 0, percent: 0 })
    expect(vocab.find(t=>t.key==='v生|なま')).toMatchObject({cards:2,level:'N3'})
    expect(list.map(t=>[t.key,t.level])).toEqual(course(initial).map(t=>[t.key,t.level]))
    expect(list.find((t) => t.area === 'Kanji' && t.term === '生')).toMatchObject({
      level: 'N5',
      status: 'Aprendendo',
    })
    expect(list.filter((t) => t.key === 'gあっての')).toMatchObject([
      { source: 'A', status: 'Dominado', level: 'N1' },
    ])
  })
  it('não transforma um cartão novo em kanji aprendido nem duplica evidências',()=>{
    const a=card('海','うみ')
    const item=(cards:typeof a[])=>course({...initial,cards},training).find(t=>t.key==='k海')
    expect(item([{...a,mastery:'',reps:0}])).toMatchObject({cards:1,status:'Novo'})
    expect(item([a,a])).toMatchObject({status:'Aprendendo'})
    expect(item([a,card('海辺','うみべ')])).toMatchObject({status:'Dominado'})
  })
  it('prioriza ajuste manual e restaura os estados de revisão', () => {
    const db = { ...initial, cards: [card('海', 'うみ')] }
    const tracked = (value: string) =>
      course({ ...db, settings: [{ key: 'study:v海|うみ', value }] }, training).find(
        (x) => x.term === '海' && x.area === areas[0],
      )
    expect(tracked('Novo')).toMatchObject({ status: 'Novo', manual: true })
    expect(tracked('')).toMatchObject({ status: 'Dominado', manual: false })
  })
  it('soma revisões e tempo em dias locais sem contar registros vazios', () => {
    const date = new Date(2026, 11, 20, 14)
    const db = {
      ...initial,
      sessions: [{ stamp: +date, seconds: 120, work: 'a', id: 's', note: '', manual: 1 }],
      reviews: [{ stamp: +new Date(2026, 11, 19, 20), card: 'a', grade: 3 }],
    }
    const log = activity(db, date)
    expect(log.streak).toBe(2)
    expect(log.today.minutes).toBe(2)
    expect(log.calendar).toHaveLength(91)
    expect(activity(db, new Date(2026, 11, 21, 14)).streak).toBe(2)
    expect(activity(db, new Date(2026, 11, 22, 14)).streak).toBe(0)
  })
})

it('deduplica tempos sobrepostos e separa os dias locais', () => {
  const stamp = +new Date(2026, 2, 10, 23, 58)
  const sessions = [0, 60].map((offset, i) => ({
    work: String(i),
    id: String(i),
    stamp: stamp + offset * 1000,
    seconds: 180,
    note: '',
    manual: 0,
  }))
  const { week } = activity({ ...initial, sessions }, new Date(stamp + 200000))
  expect(week.slice(-2).map((d) => d.minutes)).toEqual([2, 2])
})

it('organiza o verbete japonês sem repetir o título nem perder exemplos e títulos desconhecidos', () => {
  expect(grammarSections('【【JLPT N１】文法・例文：かたわら 】\r\n[意味]\n一方で\n［接続］V + かたわら\nN + のかたわら\n【例文】教えるかたわら、本を書く。\n[出典] 本')).toEqual([
    {title:'Sentido',lines:['一方で']},
    {title:'Formação',lines:['V + かたわら','N + のかたわら']},
    {title:'Exemplos',lines:['教えるかたわら、本を書く。']},
    {title:'出典',lines:['本']},
  ])
  expect(grammarSections('apesar de')).toEqual([{title:'Sentido',lines:['apesar de']}])
  expect(studyNote('〜かたわら')?.[0]).toContain('のかたわら')
  expect(studyNote('constructor')).toBeUndefined()
})

it('separa seções sem colchetes após os metadados de nível do JLPT', () => {
  expect(grammarSections('【   【JLPT N４】文法・例文：〜って  】\n[意味]\n定義\n[JLPT レベル]\nN4\n例文\nAってB\n類似文型\n例の表現')).toEqual([
    {title:'Sentido',lines:['定義']},
    {title:'Exemplos',lines:['AってB']},
    {title:'Construções semelhantes',lines:['例の表現']},
  ])
})
