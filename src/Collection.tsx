import { useEffect, useRef, useState } from 'react'
import { BookOpen, History } from 'lucide-react'
import type { Services } from './ui'
import { call, url, type Work, type Session } from './core'
import { mountCollection, scopes } from './collectionView.js'
import './collectionHistory.css'

export function CollectionNav({scope,change,update}:{scope:string;change:(scope:string)=>void;update?:React.ReactNode}){
  const history=scope==='history'
  return <div className="cv cv-row cv-between cv-nav">
    <div className="cv-tabs">
      <button aria-pressed={!history} className={history?'':'is-current'} onClick={()=>change('ready')}><BookOpen/>Imersão</button>
      <button aria-pressed={history} className={history?'is-current':''} onClick={()=>change('history')}><History/>Meu histórico</button>
    </div>
    {!history && <div className="cv-tabs">{scopes.map(([key,label])=>
      <button key={key} aria-pressed={scope===key} className={scope===key?'is-current':''} onClick={()=>change(key)}>{label}</button>)}</div>}
    {update}
  </div>
}
export function Collection({api,open,edit,close}:{api:Services;open?:(w:Work)=>void;edit?:Session;close?:()=>void}){
  const root=useRef<HTMLDivElement>(null)
  const filters=useRef({})
  const {works,sessions}=api.db
  const cleanup=useRef<()=>void>(()=>{})
  const [revision,redraw]=useState(0)
  useEffect(()=>()=>cleanup.current(),[])
  useEffect(()=>{
    const node=root.current!
    if(node.querySelector('dialog[open]')){
      node.querySelector('dialog')?.addEventListener('close',()=>redraw(n=>n+1),{once:true})
      return
    }
    cleanup.current()
    cleanup.current=mountCollection(node,{
      works,sessions,edit,open,close,
      catalogCover:src=>/^https:\/\/(?:s4?\.anilist\.co|cdn\.jiten\.moe)\//.test(src)?src:'',
      cover:w=>w.cover||w.autoCover?url(w.cover||w.autoCover||''):'',
      search:async(query,kind)=>{
        const provider=kind==='Vídeo'?'Anime':'Mangá'
        const data=await call<unknown[]>('explore',{query,provider})
        return Array.isArray(data)?data:[]
      },
      canRelease:w=>!!(w.path && w.originalPath && !w.external),
      release:async w=>{await call('releaseCopy',{work:w.id});await api.refresh();api.msg('Cópia local removida.')},
      save:async data=>{await call('collectionV2',data);await api.refresh();api.msg('Coleção atualizada.')}
    },filters.current)
  },[works,sessions,edit,revision])
  return <div ref={root}/>
}
