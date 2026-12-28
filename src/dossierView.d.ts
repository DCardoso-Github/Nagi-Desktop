import type { Work } from './core'
export function connectFacts(node:HTMLElement,w:Work):()=>void
export function pref(w: Work, kind: string, fallback?: string): string
export function remember(w: Work, kind: string, value: string): void
export type Api = { works: Work[]; online: () => boolean; fetch: (q: object) => Promise<unknown> }
export function batch(node: HTMLElement, api: Api, works: Work[], done: () => void): () => void
export function mountDossier(
  node: HTMLElement,
  api: Api & {
    work: Work
    settings?:import('./core').Data['settings']
    catalogCover?:(url:string)=>string
    play: (w: Work) => void
    choose: (w: Work) => void
    frame?: (w:Work,time:number)=>Promise<string>
    cover: (w: Work) => string | undefined
    facts?:(html:string)=>void
    acquire?:(n:number,season:number)=>void
    transfer: () => void
    save: (op: object) => Promise<void>
  },
  tab: string,
): () => void
