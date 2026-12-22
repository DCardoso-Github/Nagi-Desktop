import type { Job } from './processing'
import { normalized } from './readerContext'

export const jobLabels: Record<string,string> = {
  running:'Processando',queued:'Na fila',waiting:'Pendente',
  cancelled:'Interrompido',done:'Pronto',error:'Falha',
}
export type QueueFilter='all'|'running'|'queued'|'attention'|'done'

export function groupOf(job: Job):Exclude<QueueFilter,'all'> {
  if(!job.online)return 'attention'
  switch(job.state){
    case 'running':case 'queued':case 'done':return job.state
    default:return 'attention'
  }
}

export function queueView(jobs:Job[], filter:QueueFilter, search:string, limit:number){
  const counts={all:0,running:0,queued:0,attention:0,done:0}
  const query=normalized(search)
  const visible:Job[]=[]
  const failures:string[]=[]
  let total=0
  for(const j of jobs){
    if(query&&!normalized([j.title,j.kind,j.detail].join(' ')).includes(query))continue
    const group=groupOf(j)
    counts.all++
    counts[group]++
    if(filter!=='all'&&group!==filter)continue
    total++
    if(visible.length>=limit)continue
    visible.push(j)
    if(j.online&&j.state==='error')failures.push(j.work)
  }
  return {counts,total,visible,failures}
}

type Report = {
  words?: [string,string|null,number][]
  terms:number
  tokens:number
  grammar:number
  kanji:number
}
export function coverage(report:string, known:Set<string>){
  if(!report)return
  try{
    const r=JSON.parse(report) as Report
    if(!Array.isArray(r?.words)||![r.terms,r.tokens,r.grammar,r.kanji].every(Number.isFinite))return
    let words=0,hits=0
    for(const [term,reading,n] of r.words){
      if(!reading||!known.has(term+' '+reading))continue
      words++
      hits+=n
    }
    return {words,hits,terms:r.terms,tokens:r.tokens,grammar:r.grammar,kanji:r.kanji}
  }catch{
    // An unreadable report from an older profile must not hide other jobs.
    return
  }
}
