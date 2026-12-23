export interface Resource {
  slot:string;id:string;title:string;kind:string;size?:number;enabled?:boolean|number
}
export function keyOf(a:Resource):string
export function synchronize(io:(cmd:string,args?:object)=>Promise<unknown>,account:{device:string;provider:string},job?:{upload?:Resource[],download?:string[],choices?:{key:string;use:string}},progress?:(title:string,n:number,total:number,direction:string)=>void,stage?:(name:string,index?:number,count?:number)=>void):Promise<{catalog:Resource[],downloaded:unknown[]}>
