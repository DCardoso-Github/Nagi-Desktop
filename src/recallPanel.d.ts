import type {Card, Example} from './core'
export function mountRecall(el:HTMLElement,options:{work:string;term:string;surface:string;reading?:string;kind?:string;cards:Card[];examples:Example[];change:(profile:string)=>void;mask:(hidden:boolean)=>void}):()=>void
