import type {Work,Cue} from './core'
import type {Stream} from './Tracks'
export type Draft={work:string;revision:string;start:number;end:number;frame:number;text:string;track:number;subtitle:string|number;delay:number;created:number}
export function draftAt(w:Work,t:number,cues:Cue[],delay:number,track:number,sub:string|number,duration?:number):Draft|null
export function samples(rows:Cue[]):{at:number;body:string}[]
export function sequence(w:Work):{key:string;part:number;season:number}
export function following(w:Work,all:Work[]):{work:Work;gap:string;ambiguous:boolean}|null
export function preferred(tracks:Stream['tags'][],hint?:Stream['tags']):number
export function bubbleIssue(b:{text:string;box:number[];corrected?:boolean;confidence?:number|null},p?:{box:number[]}):string
