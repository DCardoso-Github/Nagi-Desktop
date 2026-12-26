import { useEffect, useMemo, useState } from 'react'
import { call, type Card, notifyError } from './core'
import { Modal, type Services } from './ui'
import { checks, diagnose, type Repair } from './cardCare'
import './care.css'

export function CareReport({api,cards,close,open,undo,remember}:{
  api:Services;cards:Card[];close:()=>void;open:(card:Card)=>void
  undo:Repair[];remember:(rows:Repair[])=>void
}){
  const {db,refresh,msg}=api
  const [invalid,found]=useState<string[]>(),[busy,lock]=useState(false)
  const [type,filter]=useState(''),[index,page]=useState(0),[chosen,pick]=useState<string[]>([])
  useEffect(()=>{
    let active=true
    call<string[]>('inspectCards').then(ids=>{if(active)found(ids)}).catch(e=>{if(active){notifyError(e);found([])}})
    return ()=>{active=false}
  },[])
  const report=useMemo(()=>diagnose(cards,db.examples,db.reviews,db.works,invalid),[cards,db,invalid])
  const list=report.filter(r=>!type||r.issues.includes(type))
  const first=Math.min(index,Math.max(0,Math.ceil(list.length/25)-1)*25)
  const rows=list.slice(first,first+25)
  const fixes=rows.flatMap(r=>r.fixes).slice(0,500)
  const pending=fixes.filter(r=>chosen.includes(r.id))
  async function apply(revert:boolean){
    lock(true)
    const changes=revert?undo:pending
    try{
      await call('repairCards',{changes,undo:revert})
      remember(revert?[]:changes)
      pick([])
      await refresh()
      msg(revert?'Destaques restaurados.':'Destaques atualizados. As revisões foram preservadas.')
    }catch(e){notifyError(e)}finally{lock(false)}
  }
  function navigate(next:number,key=type){filter(key);page(next);pick([])}
  return <Modal title="Manutenção de cartões" wide close={()=>!busy&&close()}>
    <div className="care">
      <p>{invalid?report.length+' de '+cards.length+' cartões para conferir.':'Conferindo arquivos…'} Apenas os destaques marcados serão alterados.</p>
      <div className="care-actions">
        {['',...Object.keys(checks)].map(key=><button key={key} disabled={busy} className={type===key?'primary':'secondary'}
          onClick={()=>navigate(0,key)}>{checks[key]?.[0]||'Todos'} · {key?report.filter(r=>r.issues.includes(key)).length:report.length}</button>)}
      </div>
      <div className="care-list">
        {rows.map(({card:c,issues,fixes:proposals})=><section key={c.id}>
          <div><b lang="ja">{c.term}　{c.reading}</b> · {c.deck}</div>
          <button className="secondary" disabled={busy} onClick={()=>open(c)}>Abrir cartão</button>
          {issues.map(key=><small key={key}><strong>{checks[key][0]}</strong> · {checks[key][1]}</small>)}
          {proposals.map(r=><label key={r.id}>
            <input type="checkbox" disabled={busy||!fixes.includes(r)} checked={chosen.includes(r.id)}
              onChange={e=>pick(e.target.checked?[...chosen,r.id]:chosen.filter(id=>id!==r.id))}/>
            <span>Reposicionar · {r.from+1} → {r.to+1}　<span lang="ja">{r.sentence.slice(0,r.to)}<mark>{r.target}</mark>{r.sentence.slice(r.to+r.target.length)}</span></span>
          </label>)}
        </section>)}
        {!rows.length&&invalid&&<p>Nenhuma pendência neste filtro.</p>}
      </div>
      <div className="care-actions">
        {list.length>25&&<><button disabled={busy||!first} onClick={()=>navigate(first-25)}>Anterior</button>
          {first+1}–{first+rows.length} de {list.length}
          <button disabled={busy||first+25>=list.length} onClick={()=>navigate(first+25)}>Próxima</button></>}
        {!!fixes.length&&<button className="secondary" disabled={busy} onClick={()=>pick(chosen.length===fixes.length?[]:fixes.map(r=>r.id))}>{chosen.length===fixes.length?'Desmarcar':'Marcar destaques da página'}</button>}
        {!!undo.length&&<button className="secondary" disabled={busy} onClick={()=>apply(true)}>Desfazer último lote</button>}
        <button className="primary" disabled={busy||!invalid||!pending.length} onClick={()=>apply(false)}>Aplicar · {pending.length}</button>
      </div>
    </div>
  </Modal>
}
