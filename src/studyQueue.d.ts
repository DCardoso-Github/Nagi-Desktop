import type {Data,Example,Card} from './core'
import type {Level,Hit,Phrase} from './language'
import type {Knowledge,Ranked} from './sentenceIndex'
type Word = Phrase & {level:string;reading?:string}
export function spread<T>(rows:T[],limit:number):T[]
export function termScanner(levels:Level[]): (s:string,add:(word:Word)=>void)=>void
export function suggestions(hits:Hit[], sentences:string[], through:number, goal:string, knowledge:Knowledge):
  {hit:Hit; places:NonNullable<Hit['places']>; count:number; onTarget:boolean; best:Ranked}[]
export function listeningQueue(cards:Card[], examples:Example[], reviews:Data['reviews'], deck?:string,
  mistakesOnly?:boolean): {card:Card; ex:Example; missed:boolean}[]
