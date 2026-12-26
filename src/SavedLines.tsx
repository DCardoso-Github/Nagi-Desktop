import {useEffect,useState} from 'react'
import {ListVideo, BookmarkPlus, StepForward, GraduationCap, Bookmark, Search, ChartNoAxesCombined, ChevronRight, Play, Plus, Trash2, Clock3} from 'lucide-react'
import {call,notifyError,parseSubs,type Work,type Cue} from './core'
import {Modal} from './ui'
import {draftAt,following,type Draft} from './preparation'
import {clipClock} from './subtitleRange'
import './preparation.css'
import './studyDock.css'

const hotkey = 'nagi.lastLineKey'
const allowed = ['KeyG','KeyR','KeyJ','KeyB','KeyL']
function list(key:string): Draft[] {
  try {return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}
}
export function keepDraft(id:string,d:Draft|null,msg:(m:string)=>void){
  if(!d)return msg('Reproduza um trecho antes de guardar.')
  const key='nagi.savedLines.'+id
  const stored=list(key)
  if(stored.some(x=>x.start===d.start&&x.end===d.end&&x.track===d.track&&x.revision===d.revision))return msg('Fala já guardada.')
  try{localStorage.setItem(key,JSON.stringify([d,...stored]));msg('Fala guardada · '+clipClock(d.start))}
  catch{msg('Sem espaço para guardar a fala.')}
}
export function SavedLines({w,make,msg,show,pause,go,create,study}:{
  study?:{position:string;marks:number;lines:number;text?:string;selection:boolean;navigate:(name:string)=>void}
  w:Work;make:()=>ReturnType<typeof draftAt>;msg:(m:string)=>void;show:boolean
  pause:()=>void;go:(x:Draft)=>void;create:(x:Draft)=>Promise<void>
}){
  const key='nagi.savedLines.'+w.id
  const [items,set]=useState(()=>list(key))
  const [opened,open]=useState(false)
  const [tools,expand]=useState(false)
  const [query,search]=useState('')
  const [busy,wait]=useState(false)
  const [shortcut,change]=useState(()=>localStorage.getItem(hotkey)||'KeyG')
  function save(next:Draft[]){
    try{localStorage.setItem(key,JSON.stringify(next));set(next);return true}
    catch{msg('Sem espaço para guardar a fala.');return false}
  }
  function keep(){
    const draft=make()
    if(!draft&&study?.selection)return msg('Ajuste a duração do recorte antes de guardar.')
    keepDraft(w.id,draft,msg);set(list(key))
  }
  useEffect(()=>{
    function handle(e:KeyboardEvent){
      if(!show||e.repeat||e.isComposing||e.code!==shortcut||!e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||
        (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')||document.querySelector('[role=dialog],.minipop'))return
      e.preventDefault();e.stopImmediatePropagation();keep()
    }
    window.addEventListener('keydown',handle,true)
    return ()=>window.removeEventListener('keydown',handle,true)
  })
  const filtered=!opened?[]:!query.trim()?items:items.filter(d=>(d.text+' '+clipClock(d.start)).normalize('NFKC').toLowerCase().includes(query.trim().normalize('NFKC').toLowerCase()))
  const browse=()=>{pause();set(list(key));search('');expand(false);open(true)}
  const update=(d:Draft,text:string)=>save(list(key).map(x=>x.created===d.created?{...x,text}:x))
  const run=async(action:()=>Promise<void>)=>{wait(true);try{await action()}catch(e){msg(notifyError(e))}finally{wait(false)}}
  return <>
    {study?<div className="study-dock">
      {show&&<button type="button" className="study-keep" aria-label={study.selection?"Guardar recorte":"Guardar fala"} title={'Alt+'+shortcut.slice(-1)} onClick={keep}><BookmarkPlus/><span>{study.selection?'Guardar recorte':'Guardar fala'}</span></button>}
      <button type="button" className="study-open" aria-label="Estudar" aria-haspopup="dialog" onClick={()=>{pause();set(list(key));expand(true)}}><GraduationCap/><span>Estudar</span></button>
    </div>:<>
      {show&&<button className="icon" aria-label="Guardar última fala" title={'Guardar última fala · Alt+'+shortcut.slice(-1)} onClick={keep}><BookmarkPlus/></button>}
      <button className="icon" aria-label="Falas guardadas" title={'Falas guardadas · '+items.length} onClick={browse}><ListVideo/></button>
    </>}
    {study && tools && <Modal title="Estudar" heading={<span className="dialog-name"><GraduationCap/>Estudar</span>} close={()=>expand(false)}>
      <section className="scene-study">
        <div className="scene-excerpt">
          <div><Clock3/>{study.position} · {study.selection?'Recorte selecionado':'Agora'}</div>
          {study.text?<p lang="ja">{study.text}</p>:<p>Sem fala ativa. Você pode guardar os últimos sete segundos de áudio.</p>}
          <button className="primary" onClick={()=>{keep();expand(false)}}><BookmarkPlus/>{study.selection?'Guardar recorte':'Guardar fala'}<kbd>Alt + {shortcut.slice(-1)}</kbd></button>
        </div>
        <nav aria-label="Ferramentas da obra">
          {[
            {label:'Falas guardadas',hint:items.length?items.length+' para consultar':'Reouvir e criar cartões',Icon:ListVideo,action:browse},
            {label:'Buscar na obra',hint:study.lines+' falas · Ctrl + F',Icon:Search,action:()=>study.navigate('search')},
            {label:'Marcar posição',hint:study.marks?study.marks+' marcadores':'Nomear e revisitar cenas',Icon:Bookmark,action:()=>study.navigate('marks')},
            {label:'Japonês da obra',hint:'JLPT, gramática e sugestões',Icon:ChartNoAxesCombined,action:()=>study.navigate('inspect')},
          ].map(({label,hint,Icon,action})=><button key={label} aria-label={label} onClick={()=>{expand(false);action()}}>
            <Icon/><span><strong>{label}</strong><small>{hint}</small></span><ChevronRight/>
          </button>)}
        </nav>
      </section>
    </Modal>}
    {opened&&<Modal title="Falas guardadas" heading={<span className="dialog-name"><ListVideo/>Falas guardadas · {items.length}</span>} close={()=>open(false)}>
      <div className="saved-dialogue">
        <div className="saved-toolbar">
        {!!items.length&&<label><Search/><input aria-label="Pesquisar falas guardadas" type="search" placeholder="Texto ou tempo" value={query} onChange={e=>search(e.target.value)}/></label>}
        <label className="line">Atalho para guardar<select value={shortcut} onChange={e=>{change(e.target.value);localStorage.setItem(hotkey,e.target.value)}}>
          {allowed.map(code=><option key={code} value={code}>Alt + {code.slice(-1)}</option>)}
        </select></label></div>
        {!items.length&&<p>Guarde uma fala durante a reprodução. Sem legenda, ficam os últimos sete segundos.</p>}
        {!!items.length&&!filtered.length&&<p>Nenhuma fala encontrada.</p>}
        {filtered.map(d=>{
          const changed=d.revision!==(w.fileRevision||w.path)
          return <section key={d.created}>
            <header><Clock3/><b>{clipClock(d.start)} – {clipClock(d.end)}</b><small>Áudio {d.track+1}</small>
              <button className="icon" title="Excluir fala" aria-label="Excluir fala" disabled={busy} onClick={()=>save(list(key).filter(x=>x.created!==d.created))}><Trash2/></button>
            </header>
            {changed&&<small>A mídia original mudou. Confira a edição.</small>}
            <textarea aria-label="Texto da fala" lang="ja" placeholder="Digite a fala em japonês" value={d.text} disabled={busy} onChange={e=>update(d,e.target.value)}/>
            <div className="line">
              <button className="secondary" disabled={busy||changed} onClick={()=>{open(false);go(d)}}><Play/>Ir ao trecho</button>
              {!d.text.trim()?<button className="secondary" disabled={busy||changed} onClick={()=>run(async()=>{
                const raw=await call<string>('library',{op:'draftSpeech',...d})
                update(d,parseSubs(raw).map((x:Cue)=>x.body).join(''))
              })}>{busy?'Transcrevendo…':'Transcrever com Whisper'}</button>:
              <button className="primary" disabled={busy||changed} onClick={()=>run(async()=>{await create(d);open(false)})}><Plus/>Criar cartão</button>}

            </div>
          </section>
        })}
      </div>
    </Modal>}
  </>
}

export function NextPart({w,quit,pause,msg}:{w:Work;quit:()=>Promise<void>;pause:()=>void;msg:(m:string)=>void}){
  const [next,set]=useState<ReturnType<typeof following>>(null)
  const [confirm,ask]=useState(false)
  useEffect(()=>{
    let active=true
    call<Work[]>('library',{op:'sequence',work:w.id}).then(items=>{
      if(active&&Array.isArray(items))set(following(w,items))
    }).catch(()=>{})
    return ()=>{active=false}
  },[w.id])
  if(!next)return null
  const {work,gap,ambiguous}=next
  return <>
    <button className="icon" title={'Próxima parte · '+work.title} aria-label="Próxima parte" onClick={()=>{pause();ask(true)}}><StepForward/></button>
    {confirm&&<Modal title="Próxima parte" close={()=>ask(false)}>
      {gap&&<p role="alert">{gap}</p>}
      <h3 lang="ja">{work.title}</h3>
      {ambiguous?<p>Há mais de uma edição. Escolha a parte na Biblioteca.</p>:
      !work.path||work.fileOnline===0?<p>Arquivo indisponível. Transfira pela rede local ou reconecte a origem.</p>:
      <button className="primary" onClick={async()=>{
        try{await call('readerWindow',{id:work.id});ask(false);await quit()}catch(e){msg(notifyError(e))}
      }}>{gap?'Avançar mesmo assim':'Abrir próxima parte'}</button>}
    </Modal>}
  </>
}
