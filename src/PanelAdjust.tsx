import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Check, Crop, RotateCcw, ScanLine } from 'lucide-react'
import { Modal } from './ui'
import { cropBounds, drawCrop, renderPanel, type Bounds, type PanelDraft } from './panelCrop'

type Props = {
  draft: PanelDraft
  image: string
  disabled: boolean
  bounds: Bounds
  commit: (rect:Bounds,image:string)=>void
}

export function PanelControl({draft, image, disabled, bounds, commit}:Props) {
  const [open,show]=useState(false)
  const trigger=useRef<HTMLButtonElement>(null)
  const close=()=>{
    show(false)
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}))
  }
  return <>
    <button type="button" className="panel-trigger" ref={trigger} disabled={disabled}
      aria-label="Ajustar quadro" onClick={()=>show(true)}>
      {image?<img src={image} alt="Recorte atual"/>:<ScanLine/>}
      <span>{image?'Quadro do cartão':'Selecionar quadro'}</span>
      <Crop/> Ajustar
    </button>
    {open&&<PanelAdjust draft={draft} initial={bounds} close={close}
      apply={rect=>{commit(rect,renderPanel(draft,rect));close()}}/>}
  </>
}

function PanelAdjust({draft,initial,apply,close}:{
  draft:PanelDraft;initial:Bounds;apply:(rect:Bounds)=>void;close:()=>void
}){
  const {width,height}=draft.source
  const [rect,setRect]=useState<Bounds>(initial)
  const page=useRef<HTMLCanvasElement>(null)
  const preview=useRef<HTMLCanvasElement>(null)
  const start=useRef<{x:number;y:number;id:number;prior:Bounds}|undefined>(undefined)
  const [l,t,r,b]=rect
  const valid=r-l>=Math.min(16,width)&&b-t>=Math.min(16,height)
  useLayoutEffect(()=>{
    const canvas=page.current!
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(draft.source,0,0)
    ctx.fillStyle='rgba(12,10,29,.61)'
    ctx.fillRect(0,0,width,height)
    ctx.drawImage(draft.source,l,t,r-l,b-t,l,t,r-l,b-t)
    ctx.lineWidth=Math.max(2,width/200)
    ctx.strokeStyle='#9478ff'
    ctx.strokeRect(l,t,r-l,b-t)
    drawCrop(preview.current!,draft,rect,600)
  },[draft,rect,width,height,l,t,r,b])
  function point(e:PointerEvent<HTMLCanvasElement>){
    const box=e.currentTarget.getBoundingClientRect()
    return {x:(e.clientX-box.left)*width/box.width,y:(e.clientY-box.top)*height/box.height}
  }
  function move(e:PointerEvent<HTMLCanvasElement>){
    const from=start.current
    if(!from||from.id!==e.pointerId)return
    const {x,y}=point(e)
    const next=cropBounds(from.x,from.y,x,y,width,height)
    if(next[2]-next[0]>=4&&next[3]-next[1]>=4)setRect(next)
  }
  return <Modal title="Ajustar quadro" wide close={close}
    heading={<span className="dialog-name"><Crop/> Ajustar quadro</span>}>
    <div className="panel-adjust">
      <div className="panel-paper">
        <canvas width={width} height={height} ref={page} aria-label="Página do mangá. Arraste para delimitar o quadro."
          onPointerDown={e=>{
            if(e.button!==0||!e.isPrimary)return
            e.currentTarget.setPointerCapture(e.pointerId)
            start.current={...point(e),id:e.pointerId,prior:rect}
          }} onPointerMove={move} onPointerUp={e=>{
            if(start.current?.id===e.pointerId){move(e);start.current=undefined}
          }} onPointerCancel={e=>{
            if(start.current?.id===e.pointerId){setRect(start.current.prior);start.current=undefined}
          }}/>
      </div>
      <section>
        <header><b>No cartão</b><small>{r-l} × {b-t} px</small></header>
        <div className="panel-sample"><canvas aria-label="Prévia do quadro" ref={preview}/></div>
        <p>Arraste sobre a página ou ajuste as quatro bordas com as setas do teclado.</p>
        {['Esquerda','Topo','Direita','Base'].map((label,k)=>
          <label key={label}>{label}
            <input type="range" min={[0,0,l+1,t+1][k]} max={[r-1,b-1,width,height][k]}
              value={rect[k]} onChange={e=>{
                const next:Bounds=[...rect]
                next[k]=e.target.valueAsNumber
                setRect(next)
              }}/>
          </label>)}
        {!valid&&<small role="alert">Aumente a área selecionada.</small>}
      </section>
      <footer>
        <button type="button" className="textbtn" onClick={()=>setRect(draft.suggested)}>
          <RotateCcw/>Restaurar sugestão</button>
        <span className="grow"/>
        <button className="secondary" type="button" onClick={close}>Cancelar</button>
        <button className="primary" type="button" disabled={!valid} onClick={()=>apply(rect)}>
          <Check/>Usar quadro</button>
      </footer>
    </div>
  </Modal>
}
