import {useState} from 'react'
import {CalendarClock,Check,Timer} from 'lucide-react'
import {call,notifyError,type Session,type Work} from './core'
import {Modal,type Services} from './ui'
import {localDate,sessionDuration,sessionStamp} from './sessionTime'

export function SessionCorrection({w,old,api,close}:{
  w:Work;old:Session;api:Services;close:()=>void
}){
  const [date,setDate]=useState(()=>localDate(old.stamp))
  const [minutes,setMinutes]=useState(old.seconds==null?'':String(Math.floor(old.seconds/60)))
  const [seconds,setSeconds]=useState(old.seconds==null?'':String(old.seconds%60))
  const [note,setNote]=useState(old.note)
  const [busy,lock]=useState(false)
  const [error,fail]=useState('')
  const stamp=sessionStamp(old.stamp,date)
  const duration=sessionDuration(minutes,seconds)
  const valid=stamp!=null&&duration!==undefined&&(duration!==null||!!old.manual)
  const changed=stamp!==old.stamp||duration!==old.seconds||note!==old.note
  async function save(){
    if(!valid||!changed||busy)return
    lock(true)
    fail('')
    try{
      await call('correctSession',{id:old.id,work:old.work,stamp,seconds:duration,note,
        before:{stamp:old.stamp,seconds:old.seconds,note:old.note}})
    }catch(e){
      fail(notifyError(e))
      lock(false)
      return
    }
    close()
    try{await api.refresh();api.msg('Sessão corrigida.')}
    catch{api.msg('Correção salva. Reabra o histórico para atualizar os totais.')}
  }
  return <Modal title="Corrigir sessão" close={()=>{if(!busy)close()}}
    heading={<span className="dialog-name"><CalendarClock/>Corrigir sessão</span>}>
    <div className="stack">
      <div><b>{w.title}</b>
        <small style={{display:'block'}}>{w.kind} · {old.manual?'Registro manual':'Tempo medido pela Nagi'}</small>
      </div>
      <label>Data da sessão
        <input type="date" value={date} min="1970-01-01" max="9999-12-31" onChange={e=>setDate(e.target.value)}/>
      </label>
      <div className="two">
        <label>Minutos<input type="number" min={0} max={1440} value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
        <label>Segundos<input type="number" min={0} max={59} value={seconds} onChange={e=>setSeconds(e.target.value)}/></label>
      </div>
      {!valid&&<small role="alert">Confira a data e a duração. Use até 24 horas e de 0 a 59 segundos.</small>}
      {duration!=null&&old.listening!=null&&duration<old.listening&&
        <small className="line"><Timer/>O tempo de escuta ficará limitado à nova duração.</small>}
      <label>Observação<textarea rows={3} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <small>A correção mantém a posição de leitura e os dados da obra.</small>
      {error&&<div role="alert" className="error">{error}</div>}
    </div>
    <footer>
      <button className="secondary" disabled={busy} onClick={close}>Cancelar</button>
      <button className="primary" onClick={save} disabled={!valid||!changed||busy}>
        <Check/>{busy?'Salvando…':'Salvar correção'}
      </button>
    </footer>
  </Modal>
}
