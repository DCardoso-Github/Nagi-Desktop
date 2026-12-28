import { afterEach, expect, it, vi } from 'vitest'
import type { Card, Data } from './core'
import { scheduled } from './deckOptions'
import { defaultTiming, retentionTargets, timingSource } from './deckTiming'
import { eligible } from './reviewQueue'
import { forecast } from './studyPlan'
import { normalizeStudy } from './studySync'

const prefix = 'nagi.15.personal.deck-options.'
const timing = { retention: 94, retry: 7, maximum: 180 }
const now = +new Date(2026, 11, 28, 12)
const card = (id:string, deck:string, difficulty=5, stability=7) =>
  ({id, deck, term:id, reps:1, due:now-1, last_review:now-86_400_000, stability, difficulty}) as Card

afterEach(() => vi.unstubAllGlobals())

it('herda agendamento separadamente da ordem e aplica a meta à fila Instant', () => {
  const entries: Record<string,string> = {
    [prefix+'JP']: JSON.stringify({timing}),
    [prefix+'JP::Vídeos']: JSON.stringify({order:'mix'}),
  }
  vi.stubGlobal('localStorage', {...entries, getItem:(key:string) => entries[key]})
  expect(timingSource('JP::Vídeos')).toEqual({name:'JP',timing})
  expect(retentionTargets()).toEqual({JP:94})
  const scores = {scores:{a:.92},asOf:now}
  expect(eligible(card('a','JP::Vídeos'),scores,now)).toBe(true)
  expect(eligible(card('a','Outro'),scores,now)).toBe(false)
  expect(defaultTiming({settings:[]} as unknown as Data)).toEqual({retention:90,retry:1,maximum:36500})
})

it('não compartilha pesos e descarta intervalos inválidos', () => {
  const row = normalizeStudy('deck/JP',{timing:{...timing,weights:[1]},reviewOrder:'hard'})
  expect(row).toMatchObject({timing,reviewOrder:'hard'})
  expect(row).not.toHaveProperty('timing.weights')
  expect(normalizeStudy('deck/',{timing})).not.toHaveProperty('timing')
  expect(normalizeStudy('deck/JP',{timing:{...timing,retry:0}})).not.toHaveProperty('timing')
})

it('diferencia dificuldade de estabilidade e preserva os espaços das outras filas', () => {
  const cards = [card('a','JP',3,1),card('b','B'),card('c','JP',9,20)]
  const db = {cards,reviews:[]} as unknown as Data
  const queue = (order:'weak'|'hard')=>scheduled(db,cards,now,{limit:0},
    name=>({limit:0,reviewOrder:name==='JP'?order:'risk'})).map(c=>c.id)
  expect(queue('hard')).toEqual(['c','b','a'])
  expect(queue('weak')).toEqual(['a','b','c'])
})

it('conta atrasos hoje, sem criar vencimentos para novos ou suspensos', () => {
  const c = card('a','JP')
  const rows = [c,{...c,due:now+86400000},{...c,suspended:1},{...c,reps:0,last_review:0}]
  expect(forecast(rows,[],now).days.map(d=>d.reviews)).toEqual([1,1,0,0,0,0,0])
})
