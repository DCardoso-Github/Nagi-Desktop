import { base, mediaKind } from './core'
import { identifyName, libraryTitle } from './identity'

export type ImportRow = {
  path:string
  kind:string
  title:string
  checked:boolean
  state:'ready'|'done'|'exists'|'error'
  error?:string
}
export function newPaths(rows:ImportRow[], paths:string[]) {
  const id=(path:string)=>path.replaceAll('/','\\').toLowerCase()
  const seen=new Set(rows.map(r=>id(r.path)))
  const order=new Intl.Collator('ja',{numeric:true})
  return paths.filter(p=>{
    const k=id(p)
    if(seen.has(k))return false
    seen.add(k)
    return true
  }).sort(order.compare)
}
export function importRow(path:string,kind:string=mediaKind(path)):ImportRow {
  const raw=base(path).replace(/\.[^.]+$/,'')
  const info=identifyName({path,kind,title:raw})
  return {path,kind,title:libraryTitle(info)||raw,checked:true,state:'ready'}
}
export const pending=(r:ImportRow)=>r.state==='ready'||r.state==='error'
export const queue=(rows:ImportRow[])=>rows.filter(r=>pending(r)&&r.checked)
export async function importQueue(rows:ImportRow[], add:(r:ImportRow)=>Promise<string|null>,
  apply:(r:ImportRow,n:number)=>void, stopped:()=>boolean) {
  let n=0
  for(const row of queue(rows)) {
    if(stopped())break
    let result: ImportRow
    try {
      const key=await add(row)
      result={...row,state:key?'done':'exists',checked:false,error:undefined}
    } catch(e) {
      result={...row,state:'error',error:e instanceof Error?e.message:String(e)}
    }
    apply(result,++n)
  }
}
