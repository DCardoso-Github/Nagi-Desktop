import { useEffect, useState, type ReactNode } from 'react'
import { Film, ListMusic, Pause, Plus, Volume2, X } from 'lucide-react'
import { call, type Cue } from './core'
import { frameTime, preciseTime, validClip } from './subtitleRange'

export function useClipFrame(work:string,clip:Cue|undefined,selection:string) {
  const [choice,pick]=useState({selection:'',value:50})
  const [result,set]=useState<{request:string;image:string}>()
  const value=choice.selection===selection?choice.value:50
  const instant=clip&&validClip(clip)?frameTime(clip,value):undefined
  const request=instant==null?'':work+'@'+instant
  useEffect(()=>{
    if(!request||instant==null)return
    let active=true
    const timer=setTimeout(()=>{
      call<string>('mpv',{op:'frame',id:work,time:instant,preview:true})
        .then(image=>{if(active)set({request,image:image||''})})
        .catch(()=>{if(active)set({request,image:''})})
    },220)
    return ()=>{active=false;clearTimeout(timer)}
  },[work,instant,request])
  const loading=!!request&&result?.request!==request
  return {instant,value,loading,image:request&&result?.request===request?result.image:'',
    change:(value:number)=>pick({selection,value})}
}

type Margins={lead:number;tail:number;before:(v:number)=>void;after:(v:number)=>void}
export function ClipMargins({lead,tail,before,after}:Margins){
  const field=(name:string,value:number,set:(v:number)=>void)=>
    <label>{name} (s)
      <input type="number" min={0} max={10} step={0.1} value={value}
        onChange={e=>set(Math.max(0,Math.min(10,+e.target.value)))}/>
    </label>
  return <div className="clip-margins">
    {field('Antes',lead,before)}
    {field('Depois',tail,after)}
  </div>
}

type Props={
  children:ReactNode
  frame:ReturnType<typeof useClipFrame>
  margins:Margins
  count:number
  clip:Cue
  playing:boolean
  clear:()=>void
  listen:()=>void
  create:()=>void
}
export function ClipSelection({children,frame,margins,count,clip,playing,clear,listen,create}:Props){
  const valid=validClip(clip)
  return <section className="clip-selection" aria-label="Legendas para o cartão">
    <header>
      <ListMusic/><strong>{count} {count===1?'fala':'falas'}</strong>
      <small>{preciseTime(clip.s)} – {preciseTime(clip.e)}</small>
      <button className="icon" aria-label="Limpar seleção" onClick={clear}><X/></button>
    </header>
    <div className="caption-phrase" title="Selecione uma palavra para consultar o dicionário">
      {children}
    </div>
    {frame.instant!=null&&<div className="clip-frame">
      {frame.image?<img src={frame.image} alt="Quadro selecionado para o cartão"/>:<Film/>}
      <label>Imagem · {preciseTime(frame.instant)}
        <input type="range" aria-label="Escolher instante da imagem" min={0} max={100} step={1}
          value={frame.value} onChange={e=>frame.change(e.target.valueAsNumber)}/>
        <small>{frame.loading?'Carregando quadro…':frame.image?'Prévia do cartão':'Sem prévia. Será usado o quadro central, se disponível.'}</small>
      </label>
    </div>}
    <ClipMargins {...margins}/>
    {valid?<footer>
      <button className="secondary" onClick={listen}>{playing?<Pause/>:<Volume2/>}{playing?'Pausar':'Ouvir'}</button>
      <button className="primary" disabled={frame.loading} onClick={create}><Plus/>Criar cartão</button>
    </footer>:<small role="alert">Ajuste a seleção e as margens. O trecho deve ter entre 0 e 90 segundos.</small>}
  </section>
}
