import { useState } from 'react'
import { Check, ListOrdered, RotateCcw, ArrowDown01 } from 'lucide-react'
import { base, notifyError, type Work } from './core'
import { Modal, type Services } from './ui'
import { library } from './processing'
import { partOf, type Series } from './series'
import { conflicts, partName, decision, suggestPart, type PartPlan } from './partPlan'

type InputProps = { plan:PartPlan; label:string; onChange:(p:PartPlan)=>void; disabled?:boolean }
export function NumberFields({plan,label,onChange,disabled}:InputProps) {
  const field=(key:'season'|'number',name:string)=><label>{name}
    <input type="number" aria-label={name+' de '+label} placeholder="—" min={key==='season'?1:0}
      max={9999} disabled={disabled} step={1} value={plan[key]??''}
      onChange={e=>onChange({...plan,manualNumber:true,[key]:e.target.value===''?null:e.target.valueAsNumber})}/>
  </label>
  return <div className="part-numbers">
    {plan.axis==='episode'&&field('season','Temporada')}
    {field('number',partName[plan.axis])}
  </div>
}

function initialPart(work:Work,title:string):PartPlan {
  const reviewed=decision(work)
  if(reviewed)return reviewed
  const part=partOf(work)
  return {title,number:part.number??null,season:part.season??null,
    axis:['Vídeo','Anime','Série','Filme'].includes(work.kind)?'episode':
      work.kind==='Escuta'||(part.chapter!=null&&part.parsed.volume==null)?'chapter':'volume'}
}
export function PartEditor({api,series,close}:{api:Services;series:Series;close:()=>void}) {
  // Keep the initial snapshot for the optimistic concurrency check even after a refresh.
  const [original]=useState(()=>series.items.filter(w=>w.path).map(w=>({
    w,id:w.id,kind:w.kind,plan:initialPart(w,series.title),source:w.originalPath||w.path
  })))
  const [rows,setRows]=useState(original)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [sort,order]=useState(false)
  const issues=conflicts(rows.map(row=>({...row,plan:{...row.plan,title:series.title}})))
  const changed=rows.filter((row,i)=>row.plan.number!==original[i].plan.number||
    row.plan.season!==original[i].plan.season)
  const edited=new Set(changed.map(r=>r.id))
  const visible=sort?[...rows].sort((a,b)=>a.source.localeCompare(b.source,'ja',{numeric:true})):rows
  async function save(){
    if(!changed.length||issues.size||busy)return
    wait(true)
    try{
      await library('organizeParts',{items:rows.map(({w,plan})=>({
        work:w.id,previous:w.partPlan??null,previousNumber:w.part??null,plan
      }))})
      await api.refresh()
      api.msg('Numeração atualizada. Os arquivos e as posições de leitura foram preservados.')
      close()
    }catch(e){fail(notifyError(e))}finally{wait(false)}
  }
  return <Modal wide title="Organizar partes" close={()=>{if(!busy)close()}}
    heading={<span className="dialog-name"><ListOrdered/> Organizar partes</span>}>
    <div className="arrange-view">
      <div className="arrange-banner"><strong>{series.title}</strong>
        <p>Compare os nomes originais e ajuste a numeração. Os arquivos não serão movidos.</p>
      </div>
      <div className="batch-tools">
        <button className="secondary" disabled={busy} onClick={()=>order(!sort)}><ArrowDown01/>
          {sort?'Ordem da biblioteca':'Ordenar por arquivo'}</button>
        <button className="secondary" disabled={busy} onClick={()=>setRows(rows.map(row=>{
          const fromFile=suggestPart(row.source,row.kind)
          if(fromFile.number==null||fromFile.axis!==row.plan.axis)return row
          return {...row,plan:{...row.plan,manualNumber:false,number:fromFile.number,season:fromFile.season??row.plan.season}}
        }))}>Sugerir pelos arquivos</button>
        <button className="textbtn" disabled={busy||!changed.length} onClick={()=>setRows(original)}>
          <RotateCcw/>Desfazer ajustes</button>
      </div>
      <div className="arrange-list">
        {visible.map(({id,w,plan,source})=><div className="arrange-line" key={id}>
          <div><strong title={source}>{base(source)}</strong>
            <small>{w.kind} · {partOf(w).label} · {w.progress||w.status}</small>
            {edited.has(id)&&<small className="part-change">
              {partOf(w).label} → {plan.season?'Temporada '+plan.season+' · ':''}
              {plan.number==null?'Sem número':partName[plan.axis]+' '+plan.number}
            </small>}
            {issues.has(id)&&<small role="alert">{issues.get(id)}</small>}
          </div>
          <NumberFields label={base(source)} plan={plan} disabled={busy}
            onChange={p=>setRows(rows.map(row=>row.id===id?{...row,plan:p}:row))}/>
        </div>)}
      </div>
      {error&&<p role="alert">{error}</p>}
      <footer><small className="grow" role="status">{issues.size?issues.size+' itens para conferir':
        changed.length+' de '+rows.length+' com alteração'}</small>
        <button className="secondary" onClick={close} disabled={busy}>Cancelar</button>
        <button className="primary" disabled={busy||!changed.length||!!issues.size} onClick={()=>void save()}>
          <Check/>Salvar numeração</button></footer>
    </div>
  </Modal>
}
