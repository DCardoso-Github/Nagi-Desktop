import type {Knowledge} from './sentenceIndex'
export type Match = {first:number; last:number; body:string; start:number; end:number; exact:boolean; before:string; after:string
  type:'exact'|'equivalent'|'different'; warning:string; label:string; diff:string[]}
export function originalMatches(cues:({s:number;e:number;body:string;skip?:boolean}|undefined)[],example:{sentence:string;pos:number},timed:boolean):Match[]
export type Stats = {total:number;readable:number;characters:number;span:number;timed:boolean;comic:boolean}
export type Profile = Stats & {blocks:number;difficult:number;snippets:Map<string,string>;candidates:[string,number][];analyzed:number;missing:[string,number][];rate:number;familiar:number;occurrences:number;density:number;effort:number;fraction:number;confidence:string;sparse:boolean}
export function profileAsync(lines:string[],stats:Stats,index:Knowledge,active?:()=>boolean):Promise<Profile|null>
export function profile(lines:string[],stats:Stats,index:Knowledge):Profile|null
export function recommend<T extends {profile:Profile|null}>(items:T[]):{now?:T;next?:T}
export function percent(rate:number):string
export function scopeLabel(p:Profile):string
export function paceLabel(p:Profile):string
