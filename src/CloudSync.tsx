import {listen} from '@tauri-apps/api/event'
import {isTauri} from '@tauri-apps/api/core'
import {advance,observe,Progress,useOperation} from './Operations'
import {Exchange} from './Exchange'
import {BookOpen,Wifi,Layers3,History,Headphones,LibraryBig,Image,ArrowRight} from 'lucide-react'
import {driveIO} from './reviewTransfer'
import './cloudSync.css'
import {useEffect,useRef,useState} from 'react'
import {Cloud,CloudCog,Triangle,RefreshCw,Unplug,AlertCircle} from 'lucide-react'
import {call,notifyError} from './core'
import type {Services} from './ui'
import {synchronize,type Resource} from './drive.js'

type Account={provider:string;device:string;last?:number;catalog?:Resource[];google:boolean;microsoft:boolean;report?:{conflicts:{key:string;local:string;remote:string}[]}}
const io=<T,>(cmd:string,data:object={})=>call<T>('cloud',{op:'drive',cmd,...data})
const status=()=>io<Account>('status')
let active=false
let started=false
async function sync(info:Account,job?:Parameters<typeof synchronize>[2]){
  if(active)throw Error('Já há uma sincronização em andamento.')
  active=true
  try{
    const name=info.provider==='google'?'Google Drive':'OneDrive'
    await observe('cloud',info.provider,name,()=>synchronize(driveIO,info,job,
      (file,done,total,phase)=>advance('cloud',{phase,file,done,total}),
      (phase,index,count)=>advance('cloud',{phase,index,count,file:'',done:0,total:null})))
  }finally{active=false}
}
export function useCloudSync(api:Services,enabled:boolean){
  const [background,inTray]=useState(false)
  useEffect(()=>{
    if(!isTauri())return
    const off=listen<boolean>('nagi-background',event=>inTray(event.payload))
    return ()=>{void off.then(fn=>fn())}
  },[])
  const current=useRef(api)
  current.current=api
  useEffect(()=>{
    if(!isTauri())return
    let closed=false,timer:ReturnType<typeof setTimeout>
    const schedule=()=>{
      if(closed)return
      clearTimeout(timer)
      timer=setTimeout(async()=>{
        if(active)return schedule()
        try{
          const info=await status()
          if(closed||!info.provider)return
          if(active)return schedule()
          await sync(info)
          await current.current.refresh()
        }catch(e){if(!closed)current.current.msg('Sincronização pendente. '+notifyError(e))}
      },5000)
    }
    const off=listen('nagi-resources',schedule)
    return ()=>{closed=true;clearTimeout(timer);void off.then(fn=>fn())}
  },[])
  useEffect(()=>{
    if(!enabled&&!background)return
    let disposed=false
    const tick=async()=>{
      if(disposed||active)return
      try{
        const info=await status()
        if(disposed||active||!info.provider)return
        if(!background&&started&&Date.now()-(info.last||0)<15*60_000)return
        started=true
        await sync(info)
        await current.current.refresh()
        if((await status()).report?.conflicts.length)current.current.msg('Confira as edições pendentes em Configurações → Nuvem.')
      }catch(e){if(!disposed)current.current.msg('Sincronização pendente. '+notifyError(e))}
    }
    const timer=setTimeout(tick,600)
    const interval=setInterval(tick,15*60_000)
    window.addEventListener('online',tick)
    return ()=>{disposed=true;clearTimeout(timer);clearInterval(interval);window.removeEventListener('online',tick)}
  },[enabled,background])
}
import { Modes } from './StageControls'
export function CloudSync({api}:{api:Services}){
  const [section,select]=useState(0)
  const [localOpen,openNetwork]=useState(false)
  const [account,set]=useState<Account>()
  const [sources,local]=useState<Resource[]>([])
  const job=useOperation('cloud')
  const [pending,task]=useState(''),[error,fail]=useState('')
  const busy=!!pending||job?.state==='running'
  async function reload(){
    const info=await status()
    set(info)
    local(await io<Resource[]>('sources'))
  }
  useEffect(()=>{if(!account||job?.state==='complete'||job?.state==='error')reload().catch(e=>fail(notifyError(e)))},[job?.state])
  async function run(op:string,choices?:{key:string;use:string}){
    if(active||busy)return
    fail('')
    try{
      if(op==='logout'){task('Desconectando…');await io('logout');local([]);return}
      let info=account!
      if(op==='google'||op==='microsoft'){
        task('Autorize o acesso no navegador. A Nagi retomará a sincronização.')
        info=await io<Account>('login',{provider:op})
        set(info)
      }
      task('')
      await sync(info,{choices})
      await api.refresh()
      api.msg('Estudos, dicionários e mídias dos cartões sincronizados.')
    }catch(e){fail(notifyError(e))}
    finally{if(op==='logout')await reload().catch(e=>fail(notifyError(e)));task('')}
  }
  const connected=!!account?.provider
  const dicts=sources.filter(x=>x.slot==='dictionary')
  const activeCount=dicts.filter(x=>x.enabled!==false&&x.enabled!==0).length
  const bank=sources.find(x=>x.slot==='bank')
  const resources=[
    {Icon:BookOpen,label:'Dicionários',count:dicts.length,detail:dicts.length?activeCount+' ativos · '+(dicts.length-activeCount)+' desativados · Ordem preservada':'Inclui a ordem e a ativação de cada dicionário.'},
    {Icon:Headphones,label:'Banco de pronúncias',count:bank?1:0,detail:bank?.size?'Áudio local · '+(bank.size/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB':'Gravações de referência para as consultas.'},
    {Icon:Image,label:'Mídias dos cartões',count:sources.filter(x=>['word','voice','image'].includes(x.slot)).length,detail:'Áudios das palavras e frases, recortes e imagens.'},
  ]
  const stats=[
    {Icon:Layers3,label:'Cartões',count:api.db.cards.length},
    {Icon:History,label:'Revisões',count:api.db.reviews.length},
    {Icon:LibraryBig,label:'Obras',count:api.db.works.filter(w=>w.kind!=='Estudo').length},
  ]
  return <section className="cloud-panel" aria-busy={!!busy}>
    <div className="cloud-heading"><span><CloudCog/></span><div><h2>Sincronização em nuvem</h2>
      <small>{connected?(account.provider==='google'?'Google Drive':'Microsoft OneDrive'):'Conecte uma conta para manter seus dispositivos em dia.'}</small></div>
      <span data-on={connected}>{connected?'Conta conectada':'Somente local'}</span></div>
    <Progress lane="cloud"/>
    <div className="sync-totals">{stats.map(({Icon,label,count})=><div key={label}><Icon/><span>{label}</span><strong>{count.toLocaleString('pt-BR')}</strong></div>)}</div>
    {section!==0 && (error||!!account?.report?.conflicts?.length) && <button className="textbtn" onClick={()=>select(0)}>Ver pendências da conta</button>}
    <Modes label="Sincronização" items={['Conta','Recursos','Rede local']} value={section} choose={select}/>
    <fieldset hidden={section===2} disabled={!!busy||!account}>
      <div className="cloud-options">
        <section hidden={section!==0}><h3><RefreshCw/> Sincronização automática</h3>
          <div className="sync-line"><Layers3/><div><strong>Estudo</strong><p>Cartões, etiquetas, preferências e histórico de revisões.</p></div></div>
          <div className="sync-line"><LibraryBig/><div><strong>Biblioteca</strong><p>Metadados, posição, marcadores e sessões de imersão, mesmo sem o arquivo.</p></div></div>
          {!connected?<div className="cloud-services">{([['google','Google Drive',Triangle],['microsoft','OneDrive',Cloud]] as const).map(([k,name,Icon])=>
            <button key={k} disabled={!account?.[k]} title={account?.[k] ? name : 'Cadastro indisponível nesta instalação'} onClick={()=>run(k)}><Icon/>{name}</button>)}{account&&!account.google&&<small style={{gridColumn:'1/-1'}}>Atualize o aplicativo para conectar o Google Drive.</small>}</div>:<>
            <button className="primary" onClick={()=>run('sync')}><RefreshCw/> Sincronizar agora</button>
            <small>{account.last?'Última sincronização · '+new Date(account.last).toLocaleString('pt-BR'):'Primeira sincronização pendente'}</small>
            <button className="textbtn" onClick={()=>run('logout')}><Unplug/> Desconectar conta</button></>}
          {pending&&<p role="status">{pending}</p>}{error&&error!==job?.phase&&<p role="alert"><AlertCircle/> {error}</p>}
          {account?.report?.conflicts?.map(row=><div key={row.key} className="drive-conflict"><strong>Edições simultâneas</strong>
            <button onClick={()=>run('sync',{key:row.key,use:'local'})}>Manter local · {row.local}</button>
            <button onClick={()=>run('sync',{key:row.key,use:'remote'})}>Usar nuvem · {row.remote}</button></div>)}
        </section>
        <section hidden={section!==1}><h3><Cloud/> Recursos neste dispositivo</h3>
          <p>O envio e o download são automáticos. Na primeira sincronização, os arquivos maiores podem levar mais tempo.</p>
          <div className="sync-inventory">{resources.map(({Icon,label,detail,count})=>
            <div key={label} className="sync-line"><Icon/><div><strong>{label}</strong><p>{detail}</p></div>
              <b>{count.toLocaleString('pt-BR')}</b></div>)}</div>
        </section>
      </div>
    </fieldset>
    <div className="sync-local" hidden={section!==2}><Wifi/><div><h3>Obras pela rede local</h3><p>Envie vídeos, volumes, livros, legendas e audiolivros diretamente entre dispositivos.</p></div>
      <button className="secondary" disabled={!!busy} onClick={()=>openNetwork(true)}>Transferir obras <ArrowRight/></button>
    </div>
    {localOpen&&<Exchange api={api} network initial="" close={()=>openNetwork(false)}/>}
  </section>
}
