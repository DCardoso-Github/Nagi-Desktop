import type {Knowledge} from './sentenceIndex'
import type {Card,Example,Cue} from './core'
export function filterClips<T extends {card:Card;ex:Example;title?:string}>(queue:T[],topic:string,count:string,later:Set<string>,only:boolean,index?:Knowledge):T[]
export function marked(storage:Storage):Set<string>
export function toggleMark(storage:Storage,id:string):Set<string>
export function captionAt(mode:string,lines:Cue[],index:number,time:number,show:number,lexicon?:Knowledge):number
