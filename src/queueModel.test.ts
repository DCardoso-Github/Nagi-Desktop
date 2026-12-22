import { it, expect } from 'vitest'
import { coverage, queueView, jobFacts } from './queueModel'
import type { Job } from './processing'

function job(work: string, state: string, online = 1): Job {
  return {
    work,
    state,
    online,
    title: 'メダリスト ' + work,
    kind: 'Mangá',
    revision: 0,
    done: 0,
    total: 0,
    detail: '',
    report: '',
  }
}
const jobs = [
  job('1', 'running'),
  job('2', 'queued'),
  job('3', 'error'),
  job('4', 'error', 0),
  job('5', 'waiting'),
  job('6', 'done'),
  job('7', 'cancelled'),
  job('8', 'error'),
]

it('mostra o motor registrado e mantém dados pessoais fora do diagnóstico', () => {
  const task = {
    ...jobs[0],
    detail: 'OCR em lote · CUDA · C:/Users/Pessoal/Teste.cbz',
    done: 12,
    total: 32,
    report: 'Privado',
  }
  const receipt = jobFacts(task, true)
  expect(receipt.state).toBe('Pausando')
  expect(receipt.engine).toBe('CUDA')
  expect(receipt.diagnostic).toContain('12 de 32 páginas')
  expect(receipt.diagnostic).not.toMatch(/Pessoal|Users|メダリスト|Privado|Teste/)
  expect(jobFacts(jobs[1], true).state).toBe('Em pausa')
  expect(jobFacts(jobs[3], false).state).toBe('Desconectado')
  expect(jobFacts(jobs[1], false).engine).toBe('Sem registro')
})

it('mantém a ordem do servidor e limita a repetição às falhas visíveis e conectadas', () => {
  const view = queueView(jobs, 'attention', 'めだりすと', 4)
  expect(view.counts).toEqual({ all: 8, attention: 5, queued: 1, running: 1, done: 1 })
  expect(view.visible.map((x) => x.work)).toEqual(['3', '4', '5', '7'])
  expect(view.failures).toEqual(['3'])
  expect(queueView(jobs, 'attention', '８', 40).failures).toEqual(['8'])
  expect(queueView(jobs, 'done', '', 40).failures).toEqual([])
})
it('separa termos conhecidos de ocorrências sem depender de um relatório válido', () => {
  const known = new Set(['練習 れんしゅう'])
  expect(coverage('invalid', known)).toBe(undefined)
  expect(coverage('null', known)).toBe(undefined)
  const report = {
    words: [
      ['練習', 'れんしゅう', 3],
      ['氷', 'こおり', 4],
    ],
    terms: 2,
    tokens: 7,
    grammar: 0,
    kanji: 3,
  }
  expect(coverage(JSON.stringify(report), known)).toMatchObject({
    words: 1,
    hits: 3,
    tokens: 7,
    terms: 2,
  })
})
