import {useEffect,useRef} from 'react'
import {type Capture,call} from './core'
import {mountStudio,type Adjustments} from './clipStudio'
import './clipStudio.css'

// Keep the source lines for reopening the cut. An explicit trim can start or
// end inside a cue, so intersect only its timing with the selected interval.
export function adjusted(cap:Capture,edit?:Adjustments):Partial<Capture>{
  if(!edit||edit.end<=edit.start)return {}
  const {start,end}=edit
  const clip=cap.clip
  if(clip){
    const lines=clip.lines.map(l=>({...l,s:Math.max(l.s,start-clip.delay),e:Math.min(l.e,end-clip.delay)})).filter(l=>l.e>l.s)
    if(!lines.length)throw Error('Inclua pelo menos uma fala no recorte.')
    const lead=Math.max(0,Math.min(...lines.map(l=>l.s))+clip.delay-start)
    const tail=Math.max(0,end-Math.max(...lines.map(l=>l.e))-clip.delay)
    const frame=edit.frame??clip.frame
    return {end,exactClip:true,clip:{...clip,lines,lead,tail,start,end,frame:frame!=null&&frame>=start&&frame<=end?frame:undefined}}
  }
  return cap.audioStart!=null?{audioStart:start,end,exactClip:true}:{pos:start,end,exactClip:true}
}
export function ClipAdjust({cap,image,kind,enhance,commit}:{
  cap:Capture;image?:string;kind:string;enhance:boolean;commit:(v:Adjustments|null)=>void
}){
  const host=useRef<HTMLDivElement>(null)
  const latest=useRef(commit)
  latest.current=commit
  const initial=useRef(enhance)
  useEffect(()=>{
    if(!host.current)return
    const start=cap.clip?.start??cap.audioStart??cap.pos
    const end=cap.clip?.end??cap.end??start
    const work=cap.work.id
    const timed=end>start&&(kind==='Vídeo'||kind==='Escuta'||cap.audioStart!=null)
    if(!timed&&!image)return
    return mountStudio(host.current,{
      start,end,at:cap.clip?.frame,duration:cap.clip?.duration,enhance:initial.current,
      frame:kind==='Vídeo'&&timed?time=>call<string>('mpv',{op:'frame',id:work,time,preview:true}):undefined,
      isolate:true,
      audio:timed?(a,b,voice,isolate)=>call<string>('sampleVoice',{work,fileRevision:cap.fileRevision,
        processingRevision:cap.processingRevision,track:cap.audio??cap.clip?.track??0,start:a,end:b,enhance:voice,isolate}):undefined,
      image:image?()=>image:undefined,
      commit:v=>latest.current(v)
    })
  },[cap,image,kind])
  return <div ref={host}/>
}
