export type Adjustments = {start:number;end:number;frame?:number;image?:string;enhance:boolean;isolate?:boolean}
export function mountStudio(root:HTMLElement,options:{
  start:number;end:number;duration?:number;at?:number;enhance?:boolean;isolate?:boolean
  frame?:(time:number)=>Promise<string>
  image?:()=>string
  audio?:(start:number,end:number,enhance:boolean,isolate?:boolean)=>Promise<string>
  commit:(value:Adjustments|null)=>void
}):()=>void
