import {useState,useEffect} from 'react'
import {parseSubs,time,base} from './core'
import {samples} from './preparation'
import {library} from './processing'
import type {Inspection} from './batchImport'
import './preparation.css'
function Preview({path,duration}:{path:string;duration:number}){
  const [rows,set]=useState<ReturnType<typeof parseSubs>>()
  useEffect(()=>{
    let live=true
    library<string>('subtitleSample',{path}).then(raw=>{if(live)set(parseSubs(raw))}).catch(()=>{if(live)set([])})
    return ()=>{live=false}
  },[path])
  const end=rows?.at(-1)?.e||0
  return <>{!rows?<small>Lendo…</small>:!rows.length?<small>Prévia indisponível</small>:<>
    {samples(rows).map(({at,body},i)=><small lang="ja" key={i}><b>{time(at)}</b> {body}</small>)}
    {duration>0 && end>duration+2 && <strong role="alert">A última fala ultrapassa a duração da mídia.</strong>}
  </>}</>
}
export function CompareSubs({choices,src,value,choose}:{choices:Inspection['choices'];src:string;value?:string;choose:(s:string)=>void}){
  const [media,set]=useState<{format?:{duration?:string};streams?:{codec_type:string;tags?:{language:string}}[]}>()
  useEffect(()=>{
    let live=true
    if(choices?.length)library<typeof media>('importTiming',{path:src}).then(x=>{if(live)set(x)}).catch(()=>{})
    return ()=>{live=false}
  },[src,!!choices?.length])
  if(!choices?.length)return null
  const duration=Number(media?.format?.duration)
  const languages=media?.streams?.filter(t=>t.codec_type==='audio').map(s=>s.tags?.language||'—').join(', ')
  return <div className="prep-subs"><b>Qual legenda acompanhará a obra?</b>
    <small>{Number.isFinite(duration)?time(duration)+' · ':''}{languages?'Áudio · '+languages+' · ':''}Início, meio e fim</small>
    {choices.map(c=><button type="button" key={c.path} aria-pressed={value===c.path} onClick={()=>choose(c.path)}>
      <b>{base(c.path)}</b><Preview path={c.path} duration={duration}/></button>)}
    <button type="button" aria-pressed={value===''} onClick={()=>choose('')}>Sem legenda externa</button>
  </div>
}
