import type { Knowledge } from './sentenceIndex'
import type { Topic } from './jlpt'
export function observer(lex:()=>Knowledge,reference:()=>Topic[]):{visit:(position:number,body:string)=>void;flush:()=>void}
