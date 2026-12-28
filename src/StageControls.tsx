import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'

// A history entry owns its page and filters until the user leaves that branch.
const memory = new WeakMap<object, Map<string,unknown>>()
export function usePanelState<T>(route:object|undefined,key:string,initial:T) {
  const [value,set] = useState<T>(()=>(route ? memory.get(route)?.get(key) as T : undefined) ?? initial)
  useEffect(()=>{
    if(!route)return
    if(!memory.has(route))memory.set(route,new Map())
    memory.get(route)!.set(key,value)
  },[route,key,value])
  return [value,set] as const
}

export function Pages({total,size,page,set}:{total:number;size:number;page:number;set:(next:number)=>void}) {
  const last=Math.ceil(total/size)-1
  if(last<1)return null
  const pos=Math.min(page,last)
  return <nav className="ops-pages" aria-label="Paginação">
    <button type="button" aria-label="Página anterior" disabled={pos===0} onClick={()=>set(pos-1)}><ArrowLeft/></button>
    <span aria-live="polite">{pos+1} / {last+1}</span>
    <button type="button" aria-label="Próxima página" disabled={pos===last} onClick={()=>set(pos+1)}><ArrowRight/></button>
  </nav>
}

export function Modes({items,value,choose,label}:{items:readonly string[];value:number;choose:(id:number)=>void;label:string}) {
  return <div className="ops-modes" role="group" aria-label={label}>
    {items.map((item,i)=><button type="button" key={item} aria-pressed={value===i} onClick={()=>choose(i)}>{item}</button>)}
  </div>
}
