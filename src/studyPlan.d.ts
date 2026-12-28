import type { Knowledge } from './sentenceIndex'
import type { Topic } from './jlpt'
import type { Card, Data } from './core'
export function forecast(cards: Card[], reviews: Data['reviews'], now: number, extra?: number, light?: boolean, eligible?:(card: Card)=>boolean): {
  days: {date:Date; until:number; reviews:number; added:number}[]
  fresh:number
  median:number|null
  goal:number
}
export function observer(lex:()=>Knowledge,reference:()=>Topic[]):{visit:(position:number,body:string)=>void;flush:()=>void}
