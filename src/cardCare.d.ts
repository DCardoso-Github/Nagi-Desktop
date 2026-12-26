import type {Card,Data,Example,Work} from './core'
export type Repair={id:string;card:string;sentence:string;target:string;from:number;to:number}
export const checks:Record<string,[string,string]>
export function arrange(items:Example[],order?:string):Example[]
export function reorder(items:Example[],from:number,to:number):string
export function diagnose(cards:Card[],examples:Example[],reviews:Data['reviews'],works:Pick<Work,'id'|'kind'>[],broken?:string[]):{card:Card;issues:string[];fixes:Repair[]}[]
