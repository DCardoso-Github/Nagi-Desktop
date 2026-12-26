import type {Work, Session} from './core'
export const scopes:[string,string][]
export function mountCollection(root:HTMLElement, api:{
  works:Work[]
  sessions:Session[]
  edit?:Session
  close?:()=>void
  open?:(work:Work)=>void
  search:(query:string,kind:string)=>Promise<unknown[]>
  cover:(w:Work)=>string
  catalogCover?:(path:string)=>string
  save:(data:object)=>Promise<void>
  canRelease:(w:Work)=>boolean
  release:(w:Work)=>Promise<void>
}, state:object):()=>void
