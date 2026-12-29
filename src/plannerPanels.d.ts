import type { Data, Example, Work } from './core'
import type { Profile } from './immersion'
import type { Topic } from './jlpt'
import type { Knowledge } from './sentenceIndex'
export function askSkill(term:string):Promise<string>
export function reviewPanel(root:HTMLElement,options:Pick<Data,'cards'|'examples'|'reviews'>&{
  now:number;eligible:(c:Data['cards'][number])=>boolean;audio:(ex:Example)=>string
}):void
export function progressPanel(root:HTMLElement,options:{
  data:()=>Pick<Data,'cards'|'examples'|'reviews'>&{reference:Topic[];lex:Knowledge;rank:(item:Topic)=>number;grammar:Set<string>}
  groups:{name:string;items:Topic[]}[];selected:string;visit:(t:Topic)=>void;lookup:(term:string)=>void
}):void
export function guidePanel(root:HTMLElement,rows:{work:Work;profile?:Profile|null}[],open:(w:Work)=>void):void
export function prepPanel(root:HTMLElement,w:Work,p:Profile):void
