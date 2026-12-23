import {listen} from '@tauri-apps/api/event'
import {isTauri} from '@tauri-apps/api/core'
import {advance,observe,Progress,useOperation} from './Operations'
import {Exchange} from './Exchange'
import {BookOpen,Wifi,Layers3,History,Headphones,LibraryBig,Image,ArrowRight} from 'lucide-react'
import {driveIO} from './reviewTransfer'
import './cloudSync.css'
import {useEffect,useRef,useState} from 'react'
import {Cloud,CloudCog,Triangle,Download,RefreshCw,Upload,Unplug,Check,AlertCircle} from 'lucide-react'
import {call,notifyError} from './core'
import type {Services} from './ui'
import {keyOf,synchronize,type Resource} from './drive.js'

type Account={provider:string;device:string;last?:number;catalog?:Resource[];google:boolean;microsoft:boolean;report?:{conflicts:{key:string;local:string;remote:string}[]}}
const io=<T,>(cmd:string,data:object={})=>call<T>('cloud',{op:'drive',cmd,...data})
const status=()=>io<Account>('status')
let active=false
let started=false
const groups=[
  {name:'Dicionários',slots:['dictionary'],Icon:BookOpen},
  {name:'Áudios',slots:['word','voice','bank'],Icon:Headphones},
  {name:'Imagens',slots:['image'],Icon:Image}
]
async function sync(info:Account,job?:Parameters<typeof synchronize>[2]){
  if(active)throw Error('Já há uma sincronização em andamento.')
  active=true
  try{
    const name=info.provider==='google'?'Google Drive':'OneDrive'
    await observe('cloud',info.provider,name,()=>synchronize(driveIO,info,job,
      (file,done,total)=>advance('cloud',{phase:job?.upload?.length?'Enviando':'Baixando',file,done,total}),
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
const size=(n?:number)=>!n?'':n<1048576?' · '+Math.ceil(n/1024)+' KB':' · '+(n/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB'
export function CloudSync({api}:{api:Services}){
  const [lane,group]=useState(0),[localOpen,openNetwork]=useState(false),[page,setPage]=useState(0)
  const [account,set]=useState<Account>()
  const [sources,local]=useState<Resource[]>([])
  const job=useOperation('cloud')
  const [pending,task]=useState(''),[error,fail]=useState(''),[query,search]=useState(''),[mode,tab]=useState('download')
  const busy=!!pending||job?.state==='running'
  async function reload(){
    const info=await status()
    set(info)
    local(await io<Resource[]>('sources'))
  }
  useEffect(()=>{if(!account||job?.state==='complete'||job?.state==='error')reload().catch(e=>fail(notifyError(e)))},[job?.state])
  async function run(op:string,item?:Resource,choices?:{key:string;use:string}){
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
      await sync(info,{upload:op==='upload'&&item?[item]:[],download:op==='download'&&item?[keyOf(item)]:[],choices})
      await api.refresh()
      api.msg(item?'Transferência concluída.':'Cartões e revisões sincronizados.')
    }catch(e){fail(notifyError(e))}
    finally{if(op==='logout')await reload().catch(e=>fail(notifyError(e)));task('')}
  }
  const connected=!!account?.provider
  const catalog=(account?.catalog||[]).filter(a=>groups.some(g=>g.slots.includes(a.slot)))
  const here=new Set(sources.map(keyOf)),there=new Set(catalog.map(keyOf))
  const scoped=(mode==='download'?catalog:sources)
  const items=scoped.filter(x=>groups[lane].slots.includes(x.slot)&&(x.kind+' '+x.title).toLowerCase().includes(query.toLowerCase()))
  const at=Math.min(page,Math.max(0,Math.ceil(items.length/30)-1))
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
    <fieldset disabled={!!busy||!account}>
      <div className="cloud-options">
        <section><h3><RefreshCw/> Sincronização automática</h3>
          <div className="sync-line"><Layers3/><div><strong>Estudo</strong><p>Cartões, etiquetas, preferências e histórico de revisões.</p></div></div>
          <div className="sync-line"><LibraryBig/><div><strong>Biblioteca</strong><p>Metadados, posição, marcadores e sessões de imersão, mesmo sem o arquivo.</p></div></div>
          {!connected?<div className="cloud-services">{([['google','Google Drive',Triangle],['microsoft','OneDrive',Cloud]] as const).map(([k,name,Icon])=>
            <button key={k} disabled={!account?.[k]} title={account?.[k] ? name : 'Cadastro indisponível nesta instalação'} onClick={()=>run(k)}><Icon/>{name}</button>)}{account&&!account.google&&<small style={{gridColumn:'1/-1'}}>Atualize o aplicativo para conectar o Google Drive.</small>}</div>:<>
            <button className="primary" onClick={()=>run('sync')}><RefreshCw/> Sincronizar agora</button>
            <small>{account.last?'Última sincronização · '+new Date(account.last).toLocaleString('pt-BR'):'Primeira sincronização pendente'}</small>
            <button className="textbtn" onClick={()=>run('logout')}><Unplug/> Desconectar conta</button></>}
          {pending&&<p role="status">{pending}</p>}{error&&error!==job?.phase&&<p role="alert"><AlertCircle/> {error}</p>}
          {account?.report?.conflicts?.map(row=><div key={row.key} className="drive-conflict"><strong>Edições simultâneas</strong>
            <button onClick={()=>run('sync',undefined,{key:row.key,use:'local'})}>Manter local · {row.local}</button>
            <button onClick={()=>run('sync',undefined,{key:row.key,use:'remote'})}>Usar nuvem · {row.remote}</button></div>)}
        </section>
        <section><h3><Cloud/> Arquivos de estudo</h3>
          <p>Transfira dicionários, pronúncias e anexos dos cartões entre dispositivos.</p>
          <div className="sync-cats">{groups.map(({name,slots,Icon},i)=><button key={name} disabled={!connected} aria-pressed={i===lane} onClick={()=>{group(i);setPage(0);search('')}}><Icon/>{name}<b>{(connected?scoped:sources).filter(x=>slots.includes(x.slot)).length}</b></button>)}</div>
          {!connected&&<small>Os números mostram os arquivos disponíveis neste computador. Conecte uma conta para escolher o que transferir.</small>}
          {connected&&<>
            <div className="cloud-services"><button aria-pressed={mode==='download'} onClick={()=>{tab('download');setPage(0)}}><Download/> Baixar</button>
              <button aria-pressed={mode==='upload'} onClick={()=>{tab('upload');setPage(0)}}><Upload/> Enviar</button></div>
            <input placeholder="Buscar por nome ou tipo" type="search" aria-label="Buscar por nome ou tipo" value={query} onChange={e=>{search(e.target.value);setPage(0)}}/>
            <div className="drive-files">{!items.length&&<p>{query?'Nenhum resultado.':'Nenhum arquivo disponível.'}</p>}
            {items.slice(at*30,(at+1)*30).map(item=>{
              const id=keyOf(item),exists=mode==='download'?here.has(id):there.has(id)
              return <div key={id}><span>{item.title}<small>{item.kind}{size(item.size)}</small></span>
                {exists&&mode==='download'?<Check aria-label="Já instalado"/>:<button className="sub" onClick={()=>run(mode,item)}>{mode==='download'?'Baixar':exists?'Atualizar':'Enviar'}</button>}</div>
            })}</div>{items.length>30&&<div className="sync-pager"><button disabled={!at} onClick={()=>setPage(at-1)}>Anterior</button>{at+1} / {Math.ceil(items.length/30)}<button disabled={(at+1)*30>=items.length} onClick={()=>setPage(at+1)}>Próxima</button></div>}
          </>}
        </section>
      </div>
    </fieldset>
    <div className="sync-local"><Wifi/><div><h3>Obras pela rede local</h3><p>Envie vídeos, volumes, livros, legendas e audiolivros diretamente entre dispositivos.</p></div>
      <button className="secondary" disabled={!!busy} onClick={()=>openNetwork(true)}>Transferir obras <ArrowRight/></button>
    </div>
    {localOpen&&<Exchange api={api} network initial="" close={()=>openNetwork(false)}/>}
  </section>
}
