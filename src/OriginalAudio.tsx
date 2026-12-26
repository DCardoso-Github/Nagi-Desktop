import { useEffect, useRef, useState } from 'react'
import { BookAudio, ChevronLeft, Check, Volume2 } from 'lucide-react'
import { call, notifyError, type Example, type Cue, type Work } from './core'
import { activeRows, listeningCues, type SyncMeta, type ChapterSub } from './narration'
import { initialTracks, loadTracks, type Stream } from './Tracks'
import { joinedCues, clipOrigin, clipClock, speechMargins } from './subtitleRange'
import { pauseMedia, playMedia } from './audioFocus'
import { originalMatches, type Match } from './immersion'
import { Modal, type Services } from './ui'
import './studyFit.css'

async function originalSource(w:Work) {
  const notes=await call<{items:{field:string;value:string}[]}>('annotations',{work:w.id})
  const info:{sync?:Cue[];syncMeta?:SyncMeta}=Object.fromEntries(
    notes.items.filter(x=>['sync','syncMeta'].includes(x.field)).map(x=>[x.field,JSON.parse(x.value)]))
  if(w.kind==='Novel'){
    const cues=activeRows(info.sync,info.syncMeta)||[]
    return (ex:Example)=>originalMatches(cues,ex,false).map(match=>({
      ...match, track:'Narração vinculada',payload:{audioStart:match.start,end:match.end}
    }))
  }
  const input=await call<{sub?:string;streams?:Stream[];external?:string;linked?:Cue[];chapterSubs?:ChapterSub[]}>('openWork',{id:w.id})
  const cues=info.sync?.length?info.sync:listeningCues(input)
  const {audio,delay,sub}=initialTracks(input.streams||[],loadTracks(w.id),input.external)
  return (ex:Example)=>originalMatches(cues,ex,true).flatMap(match=>{
    const span=joinedCues(cues,{anchor:match.first,edge:match.last})!
    const origin=clipOrigin(cues,span,{delay,subtitle:sub,track:audio,...speechMargins})
    if(origin.clip.end<=origin.clip.start || origin.clip.end-origin.clip.start>90) return []
    return [{...match,track:'Faixa '+(audio+1),start:origin.clip.start,end:origin.clip.end,payload:{audio,...origin}}]
  })
}
type Result = {ex:Example;work:Work;matches:(Match & {payload:object;track:string})[]}
export function OriginalAudio({api,examples,back,close}:{
  api:Services;examples:Example[];back:()=>void;close:()=>void
}) {
  const [results,set]=useState<Result[]>([])
  const [done,count]=useState(0)
  const [skipped,skip]=useState(0)
  const [limit,more]=useState(10)
  const [busy,wait]=useState(false)
  const [saved,save]=useState(new Set<string>())
  const [error,fail]=useState('')
  const [preview,select]=useState('')
  const [enhance,toggle]=useState(()=>localStorage.getItem('nagi.voice.clips')==='on')
  const player=useRef<HTMLAudioElement>(null)
  const [pending]=useState(()=>examples.filter(e=>!e.voice))
  useEffect(()=>{
    let live=true
    const audio=player.current
    async function search(){
      const works=new Map(api.db.works.map(w=>[w.id,w]))
      const remote=new Set<string>()
      try{
        const status=await call<{catalog?:{slot:string;id:string}[]}>('cloud',{op:'drive',cmd:'status'})
        for(const item of status?.catalog||[])if(item.slot==='voice')remote.add(item.id)
      }catch{ /* The native write checks the current catalog again. */ }
      const table=new Map<string,Example[]>()
      for(const ex of pending) {
        if(remote.has(ex.id))continue
        if(!table.has(ex.work)) table.set(ex.work,[])
        table.get(ex.work)!.push(ex)
      }
      let n=pending.filter(ex=>remote.has(ex.id)).length
      if(live){count(n);skip(n)}
      for(const [id,list] of table){
        if(!live) return
        const work=works.get(id)
        try {
          if(work?.path && ['Novel','Escuta','Vídeo'].includes(work.kind)) {
            const match=await originalSource(work)
            const rows:Result[]=[]
            for(const ex of list){
              if(!live) return
              const matches=match(ex)
              if(matches.length) rows.push({ex,work,matches})
              if(++n%10===0)await new Promise(resolve=>setTimeout(resolve,0))
            }
            if(live)set(prev=>[...prev,...rows])
          } else if(live)skip(x=>x+list.length)
        }catch{if(live)skip(x=>x+list.length)}
        if(live)count(x=>x+list.length)
      }
    }
    void search()
    return ()=>{live=false;pauseMedia(audio)}
  },[pending])
  async function act({work,ex,matches}:Result,i:number,confirm:boolean){
    const key=ex.id+':'+i
    if(busy || (confirm && preview!==key)) return
    wait(true)
    fail('')
    pauseMedia(player.current)
    const payload={captureId:crypto.randomUUID(),work:work.id,card:ex.card,example:ex.id,
      sentence:ex.sentence,fileRevision:work.fileRevision,processingRevision:work.processingRevision,
      enhanceVoice:enhance,...matches[i].payload}
    try{
      if(confirm){
        await call('recoverExampleAudio',payload)
        save(s=>new Set(s).add(ex.id))
        select('')
        await api.refresh()
      }else{
        select('')
        const src=await call<string>('exampleAudio',payload)
        if(!player.current) return
        player.current.src=src
        await playMedia(player.current,true)
        select(key)
      }
    }catch(e){fail(notifyError(e))}
    finally{wait(false)}
  }
  return <Modal title="Narração original" wide close={()=>{if(!busy)close()}}>
    <div className="original-audio stack">
      <button className="textbtn" disabled={busy} onClick={back}><ChevronLeft/> Adicionar áudio</button>
      <b role="status">{done} de {pending.length} frases verificadas · {results.length} com áudio sugerido · {saved.size} salvas</b>
      {done<pending.length && <progress value={done} max={pending.length}/>}
      {!!skipped && <small>Fonte local indisponível ou incompatível em {skipped} frase(s).</small>}
      {done===pending.length && !results.length && <p>Nenhuma fala correspondente. Confira a narração, as legendas e a sincronização da obra.</p>}
      <audio ref={player}/>
      <label className="line"><input type="checkbox" disabled={busy} checked={enhance}
        onChange={e=>{pauseMedia(player.current);select('');toggle(e.target.checked)}}/> Realçar voz no recorte</label>
      <small>Compare as frases e ouça o trecho antes de confirmar. O áudio só será adicionado à frase escolhida.</small>
      {error && <p role="alert">{error}</p>}
      {results.slice(0,limit).map(row=><article className="original-card" key={row.ex.id}>
        <strong><BookAudio/> {row.work.title}</strong>
        {saved.has(row.ex.id)?<b><Check/> Áudio adicionado</b>:row.matches.map((m,i)=>
          <section key={i}>
            <div className="compare-clip">
              <div><small>Cartão</small><p lang="ja">{row.ex.sentence}</p></div>
              <div><small>{m.label} · {m.track} · {clipClock(m.start)} – {clipClock(m.end)}</small>
                <p lang="ja">{m.body}</p></div>
            </div>
            {m.type==='different' && <div className="speech-diff" role="note">
              <strong>{m.warning||'Confira a diferença'}</strong>
              <span lang="ja">{m.diff[0]||'∅'} → {m.diff[1]||'∅'}</span>
              <small>Ouça a fala e confirme se o sentido foi preservado.</small>
            </div>}
            {(m.before||m.after) && <details><summary>Ver contexto</summary><p lang="ja">{m.before} <b>{m.body}</b> {m.after}</p></details>}
            <div className="line wrap">
              <button className="secondary" disabled={busy} onClick={()=>void act(row,i,false)}><Volume2/> Ouvir trecho</button>
              <button className="primary" disabled={busy||preview!==row.ex.id+':'+i} onClick={()=>void act(row,i,true)}>Usar este áudio</button>
            </div>
          </section>)}
      </article>)}
      {results.length>limit && <button onClick={()=>more(limit+10)}>Mostrar mais</button>}
    </div>
  </Modal>
}
