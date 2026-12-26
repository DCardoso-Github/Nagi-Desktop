import type {Work} from './core'
export function visualText(opts:{work:Work;time:number;frame:(time:number)=>Promise<string>;read:(src:string)=>Promise<string>;create:(text:string,image:string,time:number)=>void}):()=>void
