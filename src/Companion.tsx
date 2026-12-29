import {useEffect,useRef,useState} from 'react'
import {Smartphone, X, Copy, Check} from 'lucide-react'
import {call,notifyError} from './core'

type Snapshot={line:string;ms:number;previous:()=>void}
type Session={id:string;code:string}
type Status={peer:string;active:boolean;frame:number;command:[number,'previous']|null}
const stop=(id:string)=>void call('companion',{op:'stop',id}).catch(()=>{})

export function Companion({current,msg}:{current:()=>Snapshot;msg:(s:string)=>void}){
  const [session,connect]=useState<Session>()
  const [status,update]=useState<Status>()
  const [busy,wait]=useState(false)
  const [visible,show]=useState(false)
  const host=useRef<HTMLDivElement>(null)
  const [copied,setCopied]=useState(false)
  const [remaining,setRemaining]=useState(120)
  const expires=useRef(0)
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
      expires.current=Date.now()+120000
      setRemaining(120)
      setCopied(false)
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
          if(view&&state.command[1]==='previous'&&!document.querySelector('[role=dialog],.minipop'))view.previous()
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
  useEffect(()=>{
    if(!visible||!session||status?.peer)return
    const tick=()=>setRemaining(Math.max(0,Math.ceil((expires.current-Date.now())/1000)))
    tick()
    const timer=window.setInterval(tick,1000)
    return ()=>clearInterval(timer)
  },[visible,session,status?.peer])
  useEffect(()=>{
    if(!visible||pending)return
    const dismiss=(e:PointerEvent)=>{if(!host.current?.contains(e.target as Node))show(false)}
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=='Escape')return
      e.preventDefault()
      e.stopPropagation()
      show(false)
      host.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown',dismiss,true)
    window.addEventListener('keydown',escape,true)
    return ()=>{
      document.removeEventListener('pointerdown',dismiss,true)
      window.removeEventListener('keydown',escape,true)
    }
  },[visible,pending])
  return <div className="companion" ref={host}>
    <button className={'icon'+(session?' on':'')} aria-label="Segunda tela" title="Segunda tela" aria-expanded={!!(session&&(visible||pending))} aria-pressed={!!session}
      disabled={busy} onClick={start}><Smartphone/></button>
    {session&&(visible||pending)&&<section className="n-result" aria-label="Conexão local">
      <div className="pair-title"><Smartphone/><strong>Segunda tela</strong>
        {!pending&&<button aria-label="Ocultar segunda tela" onClick={()=>show(false)}><X/></button>}
      </div>
      <span className="pair-status">{status?.active?'Conectada':pending?'Aguardando aprovação':remaining?'Rede local · '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0'):'Código expirado'}</span>
      {status?.peer?<><small>Android · {status.peer}</small>
        {pending&&<><small>Permitir que o celular veja a legenda atual e volte à frase anterior?</small>
          <button className="n-primary" onClick={()=>{approval.current=status.peer}}>Permitir controle</button></>}
        {status.active&&<small>O vídeo fica no PC. A sessão dura até 90 minutos.</small>}
      </>:remaining>0?<><small>No Android, abra Sincronização → Rede local → Segunda tela e insira o código.</small>
        <code>{session.code}</code>
        <button className="n-primary" onClick={async()=>{
          try{await navigator.clipboard.writeText(session.code);setCopied(true)}
          catch{msg('Selecione o código para copiar.')}
        }}>{copied?<Check/>:<Copy/>}{copied?'Código copiado':'Copiar código'}</button></>:<small>Encerre e abra uma nova sessão para gerar outro código.</small>}
      <button onClick={()=>{connect(undefined);update(undefined)}}>Encerrar sessão</button>
    </section>}
  </div>
}
