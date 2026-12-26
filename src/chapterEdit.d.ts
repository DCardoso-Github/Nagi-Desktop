import type {Job,Mark,Report} from './episodeChapters'
export function origin(mark:Mark):string
export function adjusted(job:Job,report?:Report):Report|undefined
export function chapterEditor(root:HTMLElement,options:{
 job:Job;raw:()=>Report|undefined;peers:()=>(Report|undefined)[];position:()=>number;duration:()=>number
 jump:(position:number)=>void;changed:()=>void
}):void
