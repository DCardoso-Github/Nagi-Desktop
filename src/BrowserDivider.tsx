import { useLayoutEffect, useRef } from 'react'
import './browserDivider.css'

export function BrowserDivider({side}: {side:'filters'|'editor'}) {
  const ref = useRef<HTMLDivElement>(null)
  const left = side === 'filters'
  useLayoutEffect(()=>{
    const handle = ref.current!
    const panel = (left ? handle.previousElementSibling : handle.nextElementSibling) as HTMLElement
    const body = handle.parentElement!
    const storage = 'nagi.explorer.width.' + side
    const label = left ? 'left' : 'right'
    const min = left ? 155 : 300
    let start: {x:number; width:number} | undefined
    const maximum = () => {
      const overlay = innerWidth <= (left ? 1100 : 810)
      const other = body.querySelector<HTMLElement>(left ? '.browser-editor:not(.expanded)' : '.browser-side')
      const occupied = other && getComputedStyle(other).position !== 'absolute' ? other.offsetWidth : 0
      return Math.max(min, overlay ? Math.floor(body.clientWidth * .9) : body.clientWidth - occupied - 320)
    }
    function position(){
      handle.style[label] = panel.offsetWidth + 'px'
      handle.setAttribute('aria-valuenow',String(panel.offsetWidth))
      handle.setAttribute('aria-valuemax',String(maximum()))
    }
    function set(width:number){
      panel.style.width = Math.round(Math.max(min,Math.min(maximum(),width))) + 'px'
      position()
    }
    function restore(){
      if(start) return
      const saved = Number(localStorage.getItem(storage))
      if (Number.isFinite(saved) && saved > 0) set(saved)
      else { panel.style.removeProperty('width'); position() }
    }
    function save(){
      localStorage.setItem(storage, String(panel.offsetWidth))
    }
    handle.onpointerdown = e=>{
      if(e.button !== 0 || start) return
      handle.setPointerCapture(e.pointerId)
      start = {x:e.clientX,width:panel.offsetWidth}
      handle.dataset.dragging='true'
      e.preventDefault()
    }
    handle.onpointermove = e=>{
      if(start && handle.hasPointerCapture(e.pointerId)) set(start.width+(e.clientX-start.x)*(left?1:-1))
    }
    handle.onlostpointercapture = ()=>{
      if(start) save()
      start=undefined
      delete handle.dataset.dragging
    }
    handle.ondblclick = ()=>{ localStorage.removeItem(storage); restore() }
    handle.onkeydown = e=>{
      if(e.key === 'Enter') { localStorage.removeItem(storage); restore(); return }
      if(!['Home','End','ArrowRight','ArrowLeft'].includes(e.key)) return
      e.preventDefault()
      set(e.key==='Home'? min : e.key==='End'? maximum() :
        panel.offsetWidth + ((e.key==='ArrowRight')===left?1:-1)*(e.shiftKey?40:12))
      save()
    }
    restore()
    const observer = new ResizeObserver(position)
    observer.observe(panel)
    observer.observe(body)
    const results=body.querySelector('.browser-results')
    if(results)observer.observe(results)
    window.addEventListener('resize',restore)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('resize',restore)
      panel.style.removeProperty('width')
    }
  },[side,left])
  return <div ref={ref} role="separator" aria-orientation="vertical" tabIndex={0}
    className={'browser-divider '+side} aria-valuemin={left?155:300}
    aria-label={left?'Largura dos filtros':'Largura do editor'}
    title="Arraste ou use as setas para redimensionar · Duplo clique para restaurar"/>
}
