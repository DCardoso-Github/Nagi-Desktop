import { useMemo, useState } from 'react'
import { ArrowUp, ArrowUpRight, CheckCircle2, CircleAlert, CircleStop, Clock3, ListChecks,
  RefreshCw, Search, Activity, Unplug, X } from 'lucide-react'
import { coverage, groupOf, jobLabels, queueView, type QueueFilter } from './queueModel'
import type { Job } from './processing'
import './queue.css'

const filters=[
  ['all','Todas',ListChecks],['running','Em curso',Activity],['queued','Na fila',Clock3],
  ['attention','Atenção',CircleAlert],['done','Prontas',CheckCircle2],
] as const
const chunk=40

type Props={
  jobs:Job[]
  known:Set<string>
  busy:boolean
  change:(op:string,params:object)=>void
  open?:(id:string)=>void
}

function Vocabulary({report,known}:{report:string;known:Set<string>}){
  const stats=useMemo(()=>coverage(report,known),[report,known])
  if(!stats)return null
  return <small className="queue-coverage">
    JLPT · {stats.words}/{stats.terms} termos dominados · {stats.hits}/{stats.tokens} ocorrências conhecidas
    {' · '}{stats.grammar} construções possíveis · {stats.kanji} kanji distintos
  </small>
}

export function QueueList({jobs,known,busy,change,open}:Props){
  const [filter,pick]=useState<QueueFilter>('all')
  const [query,set]=useState('')
  const [limit,show]=useState(chunk)
  const {counts,total,visible,failures}=useMemo(()=>queueView(jobs,filter,query,limit),[jobs,filter,query,limit])
  function reset(){set('');pick('all');show(chunk)}
  return <div className="queue-board">
    <div className="queue-stats" role="group" aria-label="Filtrar processamento">
      {filters.map(([key,label,Icon])=>
        <button key={key} data-group={key} aria-pressed={key===filter}
          onClick={()=>{pick(key);show(chunk)}}>
          <Icon/><span>{label}</span><strong>{counts[key]}</strong>
        </button>)}
    </div>
    <div className="queue-tools">
      <div className="queue-query">
        <Search/><input type="text" aria-label="Buscar na fila" placeholder="Buscar obra, formato ou etapa"
          value={query} onChange={e=>{set(e.target.value);show(chunk)}}/>
        {query&&<button className="icon" aria-label="Limpar busca" onClick={()=>{set('');show(chunk)}}><X/></button>}
      </div>
      {failures.length>0&&<button className="secondary" disabled={busy}
        onClick={()=>change('batch',{action:'missing',ids:failures})}>
        <RefreshCw/>Repetir falhas visíveis ({failures.length})
      </button>}
    </div>
    <div className="queue-items" role="list" aria-label="Tarefas de processamento">
      {visible.map(j=>{
        const group=groupOf(j)
        const Icon=!j.online?Unplug:group==='attention'?CircleAlert:
          group==='done'?CheckCircle2:group==='running'?Activity:Clock3
        const status=j.online?jobLabels[j.state]||j.state:'Desconectado'
        const text=!j.online?'Reconecte o arquivo e verifique a pasta.':j.detail||'Preparação local'
        const active=j.state==='running'||j.state==='queued'
        return <div key={j.work} role="listitem" className="queue-item" data-group={group}>
          <span className="queue-status"><Icon/>{status}</span>
          <div className="queue-summary">
            {open?<button className="queue-title" onClick={()=>open(j.work)}>{j.title}<ArrowUpRight/></button>:<b>{j.title}</b>}
            <small>{j.kind} · {text}{j.total>0&&active?' · '+j.done+' / '+j.total:''}</small>
            {j.online>0&&j.state==='running'&&<progress aria-label={'Avanço de '+j.title} max={j.total||1}
              value={j.total?j.done:undefined}/>}
            {j.state==='done'&&<Vocabulary known={known} report={j.report}/>}
          </div>
          <div className="queue-actions">
            {j.online>0&&j.state==='queued'&&<button className="icon" disabled={busy} title="Priorizar"
              aria-label={'Priorizar '+j.title} onClick={()=>change('priority',{work:j.work})}><ArrowUp/></button>}
            {active?<button className="icon" disabled={busy} title="Interromper processamento"
              aria-label={'Interromper '+j.title} onClick={()=>change('batch',{action:'cancel',ids:[j.work]})}>
              <CircleStop/></button>:
              <button className="icon" disabled={busy||!j.online} title={j.online?'Reprocessar':'Arquivo desconectado'}
                aria-label={'Reprocessar '+j.title} onClick={()=>change('batch',{action:'retry',ids:[j.work]})}>
                <RefreshCw/></button>}
          </div>
        </div>
      })}
    </div>
    {!total&&<div className="queue-empty"><ListChecks/>
      <b>{jobs.length?'Nenhuma tarefa com esses filtros':'A fila está vazia'}</b>
      {jobs.length?<button className="textbtn" onClick={reset}>Limpar filtros</button>:
        <small>Adicione uma obra ou monitore uma pasta para começar.</small>}
    </div>}
    {visible.length<total&&<button className="textbtn" onClick={()=>show(limit+chunk)}>
      Mostrar mais · {visible.length} de {total}
    </button>}
  </div>
}
