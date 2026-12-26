import {useEffect,useMemo,useState} from 'react'
import {ChevronRight,Compass,TrendingUp} from 'lucide-react'
import {call, num, type Data, type Work} from './core'
import {wordKnowledge} from './jlpt'
import {paceLabel,percent,profileAsync,recommend,scopeLabel,type Profile,type Stats} from './immersion'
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
    <small>{scopeLabel(p)}</small>
    {p.density>0 && <small>{paceLabel(p)}</small>}
    <small>Estimativa baseada nas palavras dominadas e nas flexões reconhecidas. Leituras incertas e nomes podem aparecer entre os termos a estudar. A dificuldade geral da obra é independente do seu progresso.</small>
    {!!p.missing.length && <button className="secondary" aria-expanded={show} onClick={()=>showWords(!show)}>
      {show?'Ocultar termos':'Ver termos por frequência'}</button>}
    {show && <><div className="profile-words">{p.missing.slice(0,limit).map(([term,n])=>
      <span key={term} lang="ja">{term} <small>{n}×</small></span>)}</div>
      {limit<p.missing.length && <button onClick={()=>more(limit+48)}>Mostrar mais</button>}</>}
  </section>
}

export function Routes({works,table,open,failed}:{works:Work[];table:Map<string,Profile|null>;open:(w:Work)=>void;failed:boolean}) {
  const ready=works.every(w=>table.has(w.id))
  if(!ready)return <p className="profile-empty" role="status">Analisando o vocabulário local · {table.size} de {works.length}</p>
  const {now,next}=recommend(works.map(w=>({w,profile:table.get(w.id)||null})))
  const unavailable=works.filter(w=>!table.get(w.id)).length
  return <section className="study-routes">
    <div>{[now,next].map((row,i)=>row?.profile &&
      <button key={row.w.id} onClick={()=>open(row.w)}>
        <b>{i?<TrendingUp/>:<Compass/>}{i?'Para avançar':'Para acompanhar agora'}</b>
        <strong lang="ja">{row.w.title}</strong>
        <small>{percent(row.profile.rate)} de cobertura · {row.profile.missing.length} termos a estudar</small>
        {row.profile.density>0 && <small>{paceLabel(row.profile)}</small>}
        <ChevronRight/>
      </button>)}</div>
    <small>{now?'Ordem pela cobertura pessoal e pelo ritmo estimado da parte atual de cada obra.':'Sem texto suficiente para recomendar. Processe as obras com texto ou legendas.'}
    {!!unavailable && ' Sem análise em '+unavailable+' obra(s).'} {failed && 'Alguns índices não puderam ser lidos.'}</small>
  </section>
}
