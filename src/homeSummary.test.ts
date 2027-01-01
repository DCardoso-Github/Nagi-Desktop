import { testWork } from '../scripts/work.fixture'
import { expect, it } from 'vitest'
import { initial } from './core'
import { dashboardView } from './homeSummary'
import { dashboardLists } from './navigation'
import { activity } from './jlpt'
import { partOf } from './series'
import { pickerKey } from './design/Picker'

const date = new Date(2026, 11, 22, 10)
const today = date.getTime()
const yesterday = new Date(2026, 11, 21, 10).getTime()
const works = ['Mangá', 'Anime', 'Novel'].map((kind, i) => ({
  ...testWork,
  kind,
  id: String(i),
  title: '薬屋のひとりごと',
  part: [3, 7, 2][i],
  position: [42, 736, 4][i],
}))
const sessions = works.map(({ id }, i) => ({
  id,
  work: id,
  stamp: today - i * 120000,
  seconds: 180,
  note: '',
  manual: 0,
}))
const data = {
  works,
  settings: [],
  sessions,
  answers: [
    { stamp: today, total: 2 },
    { stamp: yesterday, total: 1 },
  ],
  due: 6,
  fresh: 3,
  drafts: 1,
}

it('mantém posições e fontes separadas para adaptações homônimas', () => {
  const projected = dashboardView(data)
  expect(dashboardLists(projected)).toEqual(dashboardLists({ ...initial, works, sessions }))
  expect(dashboardLists(projected).ongoing.map((s) => s.current?.position)).toEqual([42, 736, 4])
  expect(works.map((w) => partOf(w).label)).toEqual(['第3巻', '第7話', '第2巻'])
  expect(projected.drafts).toBe(1)
})
it('combina dias agregados com sessões sobrepostas sem duplicar o tempo', () => {
  const reviews = [today, today - 1000, yesterday].map((stamp) => ({ card: '1', grade: 3, stamp }))
  const result = activity(dashboardView(data), date)
  expect(result).toEqual(activity({ ...initial, works, sessions, reviews }, date))
  expect(result.today).toMatchObject({ answers: 2, minutes: 7 })
  expect(result.streak).toBe(2)
})
it('não interpreta resposta incompleta como coleção vazia', () => {
  expect(() => dashboardView({ ...data, fresh: -1 })).toThrow()
})
it('aceita acentos e largura alternativa, preservando o dakuten e o handakuten', () => {
  expect(pickerKey('Configuração')).toBe('configuracao')
  expect(pickerKey('ｶﾞ')).toBe('ガ')
  expect(new Set(['は', 'ば', 'ぱ'].map(pickerKey)).size).toBe(3)
})

it('preserva a atividade e diferencia uma contagem pendente de uma fila vazia', () => {
  const waiting = dashboardView({ ...data, pending: true, due: 0 })
  expect(waiting.homeTotals).toMatchObject({ pending: true, fresh: 3 })
  expect(activity(waiting, date).today.answers).toBe(2)
  expect(dashboardView({...data, pending: false, due: 0}).homeTotals?.pending).toBe(false)
})
