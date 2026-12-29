import type { Work } from './core'
import type { Candidate } from './identity'
export type Item = Candidate & { mangaUnit?: 'volume'|'chapter'; episode?: number; seasonNumber?: number }
export function taste(works: Work[], sessions: import('./core').Data['sessions']): {weights: Map<string,number>; keys:Set<string>}
export type Hub = {
  enqueue: typeof import('./downloads').enqueue
  profile:()=>ReturnType<typeof taste>
  cover: (url: string) => string
  online: () => boolean
  request: (op: string, args?: Record<string, unknown>) => Promise<unknown>
  match: (item: Item, n?: number, season?: number) => Work | undefined
  open: (w: Work) => void
  attach: (w: Work, path: string) => Promise<void>
  importFiles: (item: Item, n: number, season: number, subtitle: string) => Promise<string>
}
export function finishTransfer(item: Item, episode: number, season: number): boolean
export function downloads(item: Item, api: Hub, episode?: number, season?: number): void
export function mountDiscover(root: HTMLElement, api: Hub): () => void
export function showTitle(item: Item, api: Hub): void

export function mangaNumbers(name:string): Partial<Record<'chapter'|'volume',[number,number]>>
export function mangaFile(name:string,unit:'volume'|'chapter',selected:number):{unit:'volume'|'chapter';number:number}|null
