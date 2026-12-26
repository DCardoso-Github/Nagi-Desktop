import type {Card,Data,Example} from './core'
export function reinforcement(cards:Card[], reviews:Data['reviews'], deck?:string, includeHard?:boolean):
  {card:Card;grade:number;stamp:number}[]
export function alreadyAttached(examples:Example[], card:string, work:string, sentence:string, position:number):boolean
export function pauseLength(duration:number, rate:number):number
export function canDictate(text:string):boolean
export type Difference = {edits:number;parts:{expected:string;answer:string;wrong:boolean}[]}
export function checkDictation(ex:Example,card:Card,answer:string):Difference|null
