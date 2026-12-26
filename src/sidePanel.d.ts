import type {Entry} from './core'
import type {Knowledge} from './sentenceIndex'
type Note={at:number;length:number;reading:string}
export function adaptiveNotes(line:string,lex:Knowledge,original?:Note[]):Note[]
export type Pinned={select:(n:number,at:number)=>void;dispose:()=>void}
export function pinPanel(root:HTMLElement,api:{lines:string[];lex:Knowledge;line:number;at:number;find:(query:string)=>Promise<Entry[]>;close:()=>void;full:(n:number,at:number,q:string)=>void;toggle:(on:boolean)=>void}):Pinned
