import type { Work, Data } from './core'
export type Passage = { work: string; line: number; position: number; body: string; online: number }
export type PassageState = {
  query?: string
  kind?: string
  work?: string
  page?: number
  title?: string
  hit?: string
}
export function mountPassages(
  root: HTMLElement,
  api: {
    works: Work[]
    settings?: Data['settings']
    state: PassageState
    index: () => Promise<string[]>
    load: (query: string, ids: string[], offset: number, limit: number) => Promise<Passage[]>
    open: (w: Work, position: number) => void
  },
): () => void
