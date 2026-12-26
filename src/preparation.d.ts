import type {Work,Cue} from './core'
import type {Stream} from './Tracks'
export function samples(rows:Cue[]):{at:number;body:string}[]
export function sequence(w:Work):{key:string;part:number;season:number}
export function following(w:Work,all:Work[]):{work:Work;gap:string;ambiguous:boolean}|null
export function preferred(tracks:Stream['tags'][],hint?:Stream['tags']):number
export function bubbleIssue(b:{text:string;box:number[];corrected?:boolean;confidence?:number|null},p?:{box:number[]}):string
