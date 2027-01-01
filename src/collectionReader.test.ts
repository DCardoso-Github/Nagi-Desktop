import { it, expect, vi } from 'vitest'
import { collectionReader } from './collectionReader'

it('compartilha uma leitura ao receber foco, mas descarta projeções anteriores à edição', async () => {
  const load = vi.fn().mockResolvedValueOnce('antiga').mockResolvedValue('nova')
  const publish = vi.fn()
  const read = collectionReader(load, publish)
  const first = read()
  expect(read(false)).toBe(first)
  expect(load).toHaveBeenCalledTimes(1)
  expect(read()).toBe(first)
  expect(read()).toBe(first)
  await first
  expect(load).toHaveBeenCalledTimes(2)
  expect(publish.mock.calls).toEqual([['nova']])
})

it('permite nova tentativa e mantém a atualização recebida durante uma leitura falha', async () => {
  const load = vi
    .fn()
    .mockRejectedValueOnce(Error('indisponível'))
    .mockRejectedValueOnce(Error('versão antiga'))
    .mockResolvedValue('atual')
  const publish = vi.fn()
  const read = collectionReader(load, publish)
  await expect(read()).rejects.toThrow('indisponível')
  const next = read()
  read()
  await next
  expect(publish.mock.calls).toEqual([['atual']])
})

it('libera a leitura após falha síncrona da ponte', async () => {
  const load = vi.fn().mockImplementationOnce(() => { throw Error('ponte') }).mockResolvedValue('ok')
  const publish = vi.fn()
  const read = collectionReader(load, publish)
  await expect(read()).rejects.toThrow('ponte')
  await read()
  expect(publish.mock.calls).toEqual([['ok']])
})
