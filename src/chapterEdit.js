import {chapterName} from './episodeChapters.js'

const names = {file:'Arquivo',aniskip:'AniSkip',estimate:'Estimativa',personal:'Ajuste pessoal'}
export const origin = mark=>names[mark?.source]||'Sem marca'
const supported=['recap','op','ed']
const key=job=>'nagi.personalChapters:'+job.id
function state(job){
  try {
    const value=JSON.parse(localStorage.getItem(key(job)))
    if(value?.file===job.file && value.patch)return value
  } catch {}
  return {file:job.file,patch:{}}
}
export function adjusted(job,report){
  return reconcile(report,state(job).patch)
}
export function reconcile(report,patch){
  if(!report&&!Object.keys(patch).length)return
  const sections=report?.original||report?.sections||[]
  const keep=sections.filter(p=>p.type==='scene'||p.type==='preview')
  const priority={personal:0,file:1,aniskip:2,estimate:3}
  const candidates=[...Object.values(patch).filter(Boolean),...(report?.marks||[]).filter(m=>!(m.type in patch))]
  const marks=[]
  for(const candidate of candidates.sort((a,b)=>priority[a.source]-priority[b.source])){
    const m={...candidate}
    if(!supported.includes(m.type)||!Number.isFinite(m.start)||!Number.isFinite(m.end)||m.start<0)continue
    if(report?.duration)m.end=Math.min(m.end,report.duration)
    for(const p of [...keep,...marks]){
      if(m.start>=p.end||m.end<=p.start)continue
      if(m.start<p.start)m.end=p.start
      else if(m.start>=p.start&&p.type==='recap'&&m.type==='op')m.start=p.end
      else m.end=m.start
    }
    if(m.end-m.start>=1)marks.push(m)
  }
  marks.sort((a,b)=>a.start-b.start)
  let list=sections.filter(p=>!supported.includes(p.type))
  for(const m of marks)list=list.flatMap(p=>{
    if(p.end<=m.start||p.start>=m.end)return [p]
    return [{...p,end:m.start},{...p,start:m.end}].filter(x=>x.end-x.start>=1)
  })
  return {...report,marks,sections:[...list,...marks.map(m=>({...m,label:chapterName(m.type)}))].sort((a,b)=>a.start-b.start)}
}
// Suggest only when independent local episodes agree to within two seconds.
// ED is measured from the end. No media leaves the device.
export function recurring(peers,type,duration){
  const points=[]
  for(const row of peers){
    const m=row?.marks.find(p=>p.type===type&&['file','personal'].includes(p.source))
    if(!m || type==='ed'&&!(row.duration&&duration))continue
    const offset=type==='ed'?duration-row.duration:0
    const start=m.start+offset,end=m.end+offset
    if(start>=0&&end<=duration)points.push({start,end})
  }
  let best=[]
  for(const p of points){
    const matches=points.filter(x=>Math.abs(x.start-p.start)<=2&&Math.abs(x.end-p.end)<=2)
    if(matches.length>best.length)best=matches
  }
  if(best.length<2||best.length<=points.length/2)return
  const median=key=>best.map(p=>p[key]).sort((a,b)=>a-b)[Math.floor(best.length/2)]
  return {start:median('start'),end:median('end'),count:best.length}
}

export function chapterEditor(root,{job,raw,peers,position,duration,jump,changed}){
  const field=(id,name)=>'<div class="mark-row"><button type="button" data-stamp="'+id+'">'+name+' aqui</button><input type="number" min="0" step="0.1" aria-label="'+name+' em segundos" data-number="'+id+'"><input type="range" min="0" step="0.1" aria-label="Ajustar '+name+'" data-range="'+id+'"></div>'
  root.innerHTML='<details class="mark-editor"><summary>Ajustar capítulos</summary>'+
    '<select aria-label="Tipo de capítulo"><option value="op">Abertura</option><option value="recap">Recapitulação</option><option value="ed">Encerramento</option></select>'+
    '<small></small><button type="button" data-hint></button>'+field('start','Início')+field('end','Fim')+
    '<div class="mark-row"><button type="button" data-play>Ver início</button><button type="button" data-save>Salvar ajuste</button><button type="button" data-hide>Não pular</button><button type="button" data-undo>Desfazer</button></div><span role="status"></span></details>'
  const el=s=>root.querySelector(s), type=el('select'), status=el('[role=status]')
  const num=id=>el('[data-number='+id+']'), slider=id=>el('[data-range='+id+']')
  const length=()=>Number(duration())||raw()?.duration||0
  function set(id,n){
    num(id).value=slider(id).value=(Math.round(n*10)/10).toString()
  }
  for(const id of ['start','end']){
    num(id).oninput=()=>{slider(id).value=num(id).value}
    slider(id).oninput=()=>{num(id).value=slider(id).value}
    el('[data-stamp='+id+']').onclick=()=>set(id,position())
  }
  function load(){
    const t=type.value,limit=length()
    const m=adjusted(job,raw())?.marks.find(p=>p.type===t)
    el('small').textContent=origin(m)+' · Limites em segundos'
    for(const id of ['start','end'])num(id).max=slider(id).max=String(limit)
    set('start',m?.start??position())
    set('end',m?.end??Math.min(position()+90,limit))
    const hint=recurring(peers(),t,limit), btn=el('[data-hint]')
    btn.hidden=!hint
    if(hint){
      btn.textContent='Usar tempos de '+hint.count+' episódios locais'
      btn.onclick=()=>{set('start',hint.start);set('end',hint.end);status.textContent='Confira os tempos antes de salvar.'}
    }
    el('[data-undo]').disabled=!state(job).previous
    status.textContent=''
  }
  function commit(value,undo=false){
    const s=state(job), patch=undo?s.previous:{...s.patch,[type.value]:value}
    if(!patch)return
    try {localStorage.setItem(key(job),JSON.stringify({file:job.file,patch,previous:undo?undefined:s.patch}))}
    catch {status.textContent='Não foi possível salvar o ajuste.';return}
    changed()
    load()
    status.textContent=undo?'Ajuste desfeito.':'Alteração salva neste dispositivo.'
  }
  el('[data-save]').onclick=()=>{
    const start=num('start').valueAsNumber,end=num('end').valueAsNumber
    if(!(start>=0&&end-start>=1&&end<=length()+.05)){
      status.textContent='Confira os limites. Use pelo menos um segundo dentro do episódio.'
      return
    }
    const mark={start,end:Math.min(end,length()),type:type.value,source:'personal'}
    const report=adjusted(job,raw())
    if(report?.sections.some(p=>['scene','preview'].includes(p.type)&&start<p.end&&end>p.start)||
      report?.marks.some(p=>p.source==='personal'&&p.type!==mark.type&&start<p.end&&end>p.start)){
      status.textContent='Há outra marca pessoal, cena pós-créditos ou prévia nesse intervalo.'
      return
    }
    commit(mark)
  }
  el('[data-hide]').onclick=()=>commit(null)
  el('[data-undo]').onclick=()=>commit(null,true)
  el('[data-play]').onclick=()=>{const t=num('start').valueAsNumber;if(t>=0&&t<length())jump(t)}
  type.onchange=load
  el('details').ontoggle=()=>{if(el('details').open)load()}
}
