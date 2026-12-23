import './design/operations.css'
import {useEffect,useSyncExternalStore} from 'react'
import {Cloud,CheckCircle2,AlertCircle,Download,ChevronRight,X} from 'lucide-react'
import {listen} from '@tauri-apps/api/event'
import {isTauri} from '@tauri-apps/api/core'
import {call,notifyError} from './core'

type Lane='cloud'|'install'
type Item={
  key:string;title:string;state:'running'|'complete'|'error';phase:string
  done?:number;total?:number|null;file?:string;index?:number;count?:number
}
const jobs:Partial<Record<Lane,Item>>={}
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function useOperation(lane:Lane){return useSyncExternalStore(subscribe,()=>jobs[lane])}
export function runningTasks(){return Object.values(jobs).some(j=>j?.state==='running')}
function publish(lane:Lane,item?:Item){
  jobs[lane]=item
  listeners.forEach(fn=>fn())
}
export function advance(lane:Lane,step:Partial<Item>){
  const job=jobs[lane]
  if(job?.state==='running')publish(lane,{...job,...step})
}
export async function observe<T>(lane:Lane,key:string,title:string,fn:()=>Promise<T>){
  if(jobs[lane]?.state==='running')throw Error('Esta tarefa já está em andamento.')
  publish(lane,{key,title,phase:'Preparando…',state:'running'})
  try {
    const result=await fn()
    const item:Item={key,title,state:'complete',phase:lane==='install'?'Instalação concluída':'Sincronização concluída'}
    publish(lane,item)
    setTimeout(()=>{if(jobs[lane]===item)publish(lane)},6500)
    return result
  } catch(e) {
    publish(lane,{key,title,phase:notifyError(e),state:'error'})
    throw e
  }
}
export function install<T=unknown>(key:string,title:string,folder='',op='download'){
  return observe('install',key,title,()=>call<T>('components',{op,key,folder}))
}
const bytes=(n:number)=>n<1048576?Math.round(n/1024)+' KB':(n/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB'
export function Progress({lane,open}:{lane:Lane;open?:(id:number)=>void}){
  const job=useOperation(lane)
  if(!job)return null
  const {state,phase,title,done=0,total,file,index,count}=job
  const running=state==='running'
  const percent=total&&total>0?Math.min(100,Math.floor(100*done/total)):undefined
  const Icon=state==='complete'?CheckCircle2:state==='error'?AlertCircle:lane==='cloud'?Cloud:Download
  const content=<>
    <Icon/>
    <span className="task-info"><b>{title}</b>
      <span role="status">{phase}{index&&count?' · '+index+' de '+count:''}{file?' · '+file:''}</span>
      {running&&<progress aria-label={title} value={percent} max={100}/>}
    </span>
    <span className="task-numbers">{percent!==undefined && <b>{percent}%</b>}
      {(!!total||done>0)&&<small>{bytes(done)}{total?' / '+bytes(total):''}</small>}</span>
  </>
  return <div className="n-task" data-lane={lane} data-state={state}>
    {open?<button onClick={()=>open(lane==='cloud'?8:6)}>{content}<ChevronRight/></button>:content}
    {!running&&<button type="button" aria-label="Dispensar aviso" onClick={()=>publish(lane)}><X/></button>}
  </div>
}
export function OperationDock({open,hidden}:{open:(id:number)=>void;hidden:boolean}){
  useEffect(()=>{
    if(!isTauri())return
    const ready=listen<Partial<Item>>('nagi-component-progress',e=>advance('install',e.payload))
    return ()=>{void ready.then(off=>off())}
  },[])
  if(hidden)return null
  return <div className="operation-dock"><Progress lane="cloud" open={open}/><Progress lane="install" open={open}/></div>
}
