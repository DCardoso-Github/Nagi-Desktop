import {useEffect,useMemo,useRef,useState} from 'react'
import {guidePanel,prepPanel} from './plannerPanels'
import {call, num, type Data, type Work} from './core'
import {wordKnowledge} from './jlpt'
import {paceLabel,percent,profileAsync,scopeLabel,type Profile,type Stats} from './immersion'
import './studyFit.css'

async function sample(w:Work,index:ReturnType<typeof wordKnowledge>,active:()=>boolean) {
  if(!w.path || w.fileOnline===0) return null
  const data=await call<(Stats & {lines:{body:string}[]})|null>('library',{op:'studySample',work:w.id})
  if(!data?.lines?.length)return null
  const {lines,...stats}=data
  return profileAsync(lines.map(x=>x.body),{...stats,timed:['Vídeo','Escuta'].includes(w.kind),comic:w.kind==='Mangá'},index,active)
}

const empty=new Map<string,Profile|null>()
export function useProfiles(db:Data,works:Work[],active:boolean) {
  const [result,set]=useState(empty)
  const [failed,fail]=useState(false)
  useEffect(()=>{
    let live=true
    set(empty)
    fail(false)
    if(!active || !works.length)return
    const index=wordKnowledge(db)
    async function compute(){
      const table=new Map<string,Profile|null>()
      for(const w of works) {
        if(!live)return
        try {table.set(w.id,await sample(w,index,()=>live))}
        catch {table.set(w.id,null);if(live)fail(true)}
        if(!live)return
        if(table.size%4===0)set(new Map(table))
        await new Promise(resolve=>setTimeout(resolve,0))
      }
      if(live)set(table)
    }
    void compute()
    return ()=>{live=false}
  },[works,db.cards,db.settings,active])
  return {result,failed}
}

export function WorkCoverage({db,w}:{db:Data;w:Work}) {
  const works=useMemo(()=>[w],[w])
  const {result,failed}=useProfiles(db,works,true)
  const p=result.get(w.id)
  const prep=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(p&&prep.current)prepPanel(prep.current,w,p)},[p,w.id])
  const [limit,more]=useState(24)
  const [show,showWords]=useState(false)
  if(!p)return <p className="panel profile-empty" role="status">{failed?'Não foi possível ler o índice. Tente processar a obra novamente.':
    p===undefined?'Analisando o vocabulário…':'Sem texto japonês disponível. Confira o arquivo local, as legendas ou o OCR e processe esta parte.'}</p>
  return <section className="panel work-profile">
    <div className="line spread"><b>Cobertura pessoal</b><span>{w.title}</span></div>
    <div className="profile-summary">
      <div><strong>{percent(p.rate)}</strong><small>das ocorrências familiares</small></div>
      <div><strong>{num(p.familiar)} / {num(p.occurrences)}</strong><small>ocorrências de vocabulário</small></div>
      <div><strong>{num(p.missing.length)}</strong><small>termos distintos a estudar</small></div>
    </div>
    <progress value={p.familiar} max={p.occurrences} aria-label="Cobertura pessoal"/>
    <small>{p.occurrences < 300 && 'Amostra curta · '}{scopeLabel(p)}</small>
    {p.density>0 && <small>{paceLabel(p)}</small>}
    <small>Estimativa baseada nas palavras dominadas e nas flexões reconhecidas. Leituras incertas e nomes podem aparecer entre os termos a estudar. A dificuldade geral da obra é independente do seu progresso.</small>
    <div ref={prep}/>
    {!!p.missing.length && <button className="secondary" aria-expanded={show} onClick={()=>showWords(!show)}>
      {show?'Ocultar termos':'Ver termos por frequência'}</button>}
    {show && <><div className="profile-words">{p.missing.slice(0,limit).map(([term,n])=>
      <span key={term} lang="ja">{term} <small>{n}×</small></span>)}</div>
      {limit<p.missing.length && <button onClick={()=>more(limit+48)}>Mostrar mais</button>}</>}
  </section>
}

export function Routes({works,table,open,failed}:{works:Work[];table:Map<string,Profile|null>;open:(w:Work)=>void;failed:boolean}) {
  const ready=works.every(w=>table.has(w.id))
  const root=useRef<HTMLDivElement>(null)
  const visit=useRef(open)
  visit.current=open
  useEffect(()=>{
    if(ready&&root.current)guidePanel(root.current,works.map(work=>({work,profile:table.get(work.id)})),w=>visit.current(w))
  },[works,table,ready])
  if(!ready)return <p className="profile-empty" role="status">Analisando o vocabulário local · {table.size} de {works.length}</p>
  return <><div ref={root}/>{failed && <small>Alguns índices não puderam ser lidos.</small>}</>
}
