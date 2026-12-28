import { describe, expect, it, vi, afterEach } from 'vitest'
import { difficultClips, lastPractice, rateClip, remember, sampleError, sessionEstimate } from './practiceSession'

afterEach(() => vi.unstubAllGlobals())
describe('Treinar e Revisar', () => {
  it('retoma a seleção de difíceis pelo trecho e nunca grava texto ou notas', () => {
    const stored = new Map()
    vi.stubGlobal('localStorage', {getItem:k=>stored.get(k), setItem:(k,v)=>stored.set(k,v)})
    const initial = difficultClips()
    rateClip(initial,'e1',true)
    rateClip(difficultClips(),'e2',true)
    expect(initial.size).toBe(0)
    remember('listen','e2',true)
    expect(lastPractice()).toEqual({mode:'listen',clip:'e2',retry:true})
    rateClip(difficultClips(),'e2',false)
    expect([...difficultClips()]).toEqual(['e1'])
    expect(stored.size).toBe(2)
    stored.set('nagi.practice.difficult.v1','{')
    expect(difficultClips().size).toBe(0)
  })
  it('guarda apenas o modo e a referência, e ignora dados antigos inválidos', () => {
    let stored
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_, next) => {
        stored = next
      },
    })
    remember('shadow', 'ex-1')
    expect(lastPractice()).toEqual({ mode: 'shadow', clip: 'ex-1' })
    stored = '{"mode":"constructor"}'
    expect(lastPractice()).toBeUndefined()
    stored = '{'
    expect(lastPractice()).toBeUndefined()
    remember('write')
    expect(lastPractice()).toEqual({ mode: 'write', clip: '' })
  })
  it('funciona sem persistência de preferências', () => {
    vi.stubGlobal('localStorage', null)
    expect(() => remember('write')).not.toThrow()
    expect(lastPractice()).toBeUndefined()
  })
  it('valida o áudio e o tamanho da frase avulsa antes de carregar', () => {
    const wav = { type: 'audio/wav', name: 'a.wav', size: 32 * 1024 * 1024 }
    expect(sampleError('風が強い。', wav)).toBe('')
    expect(sampleError('風が強い。', { ...wav, type: '' })).toBe('')
    expect(sampleError(' ', wav)).toBeTruthy()
    expect(sampleError('日'.repeat(401), wav)).toBeTruthy()
    expect(sampleError('日', { ...wav, size: 0 })).toBeTruthy()
    expect(sampleError('日', { ...wav, size: wav.size + 1 })).toBeTruthy()
    expect(sampleError('日', { ...wav, type: 'text/plain', name: 'a.txt' })).toBeTruthy()
  })
  it('omite a estimativa quando há menos de cinco tempos válidos', () => {
    const now = Date.now()
    const log = [1, 10000, 8000, 6000, 10000, 16000].map((duration) => ({ stamp: now, duration }))
    expect(sessionEstimate(log.slice(0, 5), now, 9)).toBe('')
    expect(sessionEstimate(log, now, 0)).toBe('')
    expect(sessionEstimate(log, now, 9)).toBe('Cerca de 2 min')
  })
})
