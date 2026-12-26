import {useEffect,useRef,useState} from 'react'
import {Smartphone} from 'lucide-react'
import {call,notifyError} from './core'

type Snapshot={line:string;ms:number;previous:()=>void;save:()=>void}
type Session={id:string;code:string}
type Status={peer:string;active:boolean;frame:number;command:[number,'save'|'previous']|null}
const stop=(id:string)=>void call('companion',{op:'stop',id}).catch(()=>{})

export function Companion({current,msg}:{current:()=>Snapshot;msg:(s:string)=>void}){
  const [session,connect]=useState<Session>()
  const [status,update]=useState<Status>()
  const [busy,wait]=useState(false)
  const [visible,show]=useState(false)
  const mounted=useRef(false)
  const latest=useRef(current)
  const approval=useRef('')
  latest.current=current
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  async function start(){
    if(session){show(!visible);return}
    wait(true)
    try{
      const info=await call<Session>('companion',{op:'start'})
      if(!mounted.current){stop(info.id);return}
      approval.current=''
      update(undefined);connect(info);show(true)
    }catch(e){msg(notifyError(e))}
    finally{wait(false)}
  }
  useEffect(()=>{
    if(!session)return
    const id=session.id
    let live=true,ack=0,frame=0,timer=0,paired=false
    const history=new Map<number,Snapshot>()
    async function tick(){
      const snap=latest.current()
      const peer=approval.current
      history.set(++frame,snap)
      history.delete(frame-10)
      try{
        const state=await call<Status>('companion',{op:peer?'approve':'tick',peer,id,frame,ack,line:snap.line,ms:snap.ms})
        if(!live)return
        if(state.active&&!paired){approval.current='';paired=true;show(false);msg('Segunda tela conectada.')}
        if(state.command&&state.command[0]>ack&&state.active){
          ack=state.command[0]
          const view=history.get(state.frame)
          if(view&&!document.querySelector('[role=dialog],.minipop'))view[state.command[1]]()
        }
        update(old=>old?.active===state.active&&old.peer===state.peer?old:state)
        timer=window.setTimeout(tick,300)
      }catch{
        if(live){connect(undefined);update(undefined);msg('Segunda tela desconectada.')}
      }
    }
    void tick()
    return ()=>{live=false;clearTimeout(timer);stop(id)}
  },[session])
  const pending=status?.peer&&!status.active
  return <div className="companion">
    <button className={'icon'+(session?' on':'')} aria-label="Segunda tela" title="Segunda tela" aria-pressed={!!session}
      disabled={busy} onClick={start}><Smartphone/></button>
    {session&&(visible||pending)&&<section className="n-result">
      <strong>Segunda tela · {status?.active?'Conectada':'Rede local'}</strong>
      {status?.peer?<><small>Android · {status.peer}</small>
        {pending&&<><small>Permitir ver a legenda atual, voltar uma frase e guardar trechos neste computador?</small>
          <button className="n-primary" onClick={()=>{approval.current=status.peer}}>Permitir controle</button></>}
        {status.active&&<small>O vídeo fica no PC. A sessão dura até 90 minutos.</small>}
      </>:<><small>No Android, abra Sincronização → Rede local → Segunda tela. Digite o código em até 2 min.</small>
        <code>{session.code}</code></>}
      <button onClick={()=>{connect(undefined);update(undefined)}}>Encerrar sessão</button>
    </section>}
  </div>
}
