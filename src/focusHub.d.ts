import type {Data, Work} from './core'

type Row = {work:Work; title:string; part:string; stamp:number; action:string; position:string; kind:string; percent:number}
export function homeRows(works:Work[],sessions:Data['sessions'],settings?:Data['settings']):Row[]
export function mountStage(root:HTMLElement,rows:Row[],host:{
  selected:string
  select:(id:string)=>void
  cover:(w:Work)=>string|undefined
  artwork:(w:Work)=>Promise<string>
  add:()=>void
  open:(w:Work)=>void
  details:(w:Work)=>void
  library:()=>void
  restore:()=>void
}):()=>void
export function openHub(options:{
  area:string
  dispatch:(key:string)=>void
  extras?:string[][]
  resume?:string
  review?:string
  onClose?:()=>void
}):(()=>void)|undefined
