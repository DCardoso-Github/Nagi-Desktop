import {it,expect} from 'vitest'
import {sessionDuration,sessionStamp,localDate} from './sessionTime'

it('mantém segundos exatos e distingue registro manual sem duração de zero',()=>{
  expect(sessionDuration('1','1')).toBe(61)
  expect(sessionDuration('','')).toBeNull()
  expect(sessionDuration('0','')).toBe(0)
  expect(sessionDuration('1440','0')).toBe(86400)
  expect(sessionDuration('1440','1')).toBe(undefined)
  expect(sessionDuration('5','60')).toBe(undefined)
  expect(sessionDuration('0.3','0')).toBe(undefined)
})
it('preserva hora local e frações de segundo e rejeita datas impossíveis',()=>{
  const d=new Date(2026,11,22,23,59,57,400).getTime()
  expect(localDate(d)).toBe('2026-12-22')
  expect(sessionStamp(d,localDate(d))).toBe(d)
  expect(sessionStamp(d,'2026-12-20')).toBe(new Date(2026,11,20,23,59,57,400).getTime())
  expect(sessionStamp(d,'2026-02-29')).toBe(undefined)
})
