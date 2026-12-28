import type { Data, Work } from './core'
import type { mountCollection } from './collectionView.js'

export function mountImmersion(root: HTMLElement,
  api: Parameters<typeof mountCollection>[1] & Pick<Data,'cards'|'examples'|'reviews'|'settings'> & {
    goal: number
    resume?: (w: Work)=>void
    reference: ()=>{term:string; reading?:string; level:string}[]
    known: ()=>(term:string, reading?:string)=>boolean
    sample: (w:Work)=>Promise<{lines:string[]}|null>
  },
  state: object
): ()=>void
