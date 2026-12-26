import type { Work } from './core'
import type { Op } from './collectionV2.js'
export type Controller={
 open:()=>void; ended:()=>void; cancel:()=>void; resumed:()=>void; skip:(n:number)=>void; dispose:()=>void; sleep:(n:number)=>void
}
export function playerQueue(api:{
 work?:Work; cover:(w:Work)=>string|undefined; message:(text:string)=>void; transfer:()=>void;
 play:(w:Work)=>Promise<void>; pause?:()=>void; seconds?:()=>number; chapterEnd?:()=>number;
 read:()=>Promise<{works:Work[];ops:Record<string,Op>}>;write:(ops:Op[])=>Promise<void>;blocked?:()=>boolean
}):Controller
