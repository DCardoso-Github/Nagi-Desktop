import { useEffect, useRef, useState } from 'react'
import type { Services } from './ui'
import { call, url, type Work, type Session } from './core'
import { mountCollection, scopes } from './collectionView.js'
import { mountImmersion } from './immersionLibraryView.js'
import { vocabularyReference, setting, wordKnowledge } from './jlpt'
import { Goals } from './StudyPath'
import { ExchangeButton } from './Exchange'
import { Target } from 'lucide-react'
import './collectionHistory.css'
import './immersionLibrary.css'

export function CollectionNav({scope,change}:{scope:string;change:(scope:string)=>void}){
  return <select className="stream-scope" aria-label="Disponibilidade da coleção" value={scope} onChange={e=>change(e.target.value)}>
    {scopes.map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select>
}
// Keep filters with the navigation entry, including a return from the work sheet.
const immersionRoutes=new WeakMap<object,{mode:string}>()
export function Collection({api,open,edit,close,resume,seed,route}:{api:Services;seed?:string;route?:object;resume?:(w:Work)=>void;open?:(w:Work)=>void;edit?:Session;close?:()=>void}){
  const root=useRef<HTMLDivElement>(null)
  const [goals,editGoals]=useState(false)
  const fallback=useRef({mode:seed==='collection:history'?'Estante':seed==='calendar'?'Calendário':seed==='history'?'Diário':'Visão geral'})
  const {works,sessions}=api.db
  const cleanup=useRef<()=>void>(()=>{})
  const [revision,redraw]=useState(0)
  useEffect(()=>()=>cleanup.current(),[])
  useEffect(()=>{
    const node=root.current!
    const filters=route ? immersionRoutes.get(route) || fallback.current : fallback.current
    if(route)immersionRoutes.set(route,filters)
    if(node.querySelector('dialog[open]')){
      node.querySelector('dialog[open]')?.addEventListener('close',()=>redraw(n=>n+1),{once:true})
      return
    }
    cleanup.current()
    const options:Parameters<typeof mountCollection>[1]={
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
    }
    const {cards,examples,reviews,settings}=api.db
    cleanup.current=edit?mountCollection(node,options,filters):mountImmersion(node,{
      ...options,cards,examples,reviews,settings,resume,goal:+setting(api.db,'minutes','30'),
      reference:vocabularyReference,
      known:()=>{const index=wordKnowledge(api.db);return (term,reading)=>index.state(term,reading)==='known'},
      sample:async w=>{
        const s=await call<{lines:{body:string}[]}|null>('library',{op:'studySample',work:w.id})
        return s?.lines?.length?{...s,lines:s.lines.map(x=>x.body)}:null
      },
    },filters)
  },[api.db,edit,revision,route])
  return <>
    <div ref={root}/>
    {!edit&&<div className="line wrap im-foot">
      <button type="button" className="textbtn" onClick={()=>editGoals(true)}><Target/>Editar metas</button>
      <ExchangeButton api={api} history/>
      {goals&&<Goals api={api} close={()=>editGoals(false)}/>}
    </div>}
  </>
}
