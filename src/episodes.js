import {identify} from './dossier.js'

const canonical = s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
// Read the same confirmed part numbers on both platforms, including older LAN imports.
export function episode(w) {
  const info=identify(w)
  let plan=w.partPlan
  if(typeof plan==='string')try{plan=JSON.parse(plan)}catch{plan=null}
  const title=canonical(w.title)
  const tag=title.match(/\bs(\d+)[ ._-]*e(\d+)\b/i)
  const part=Number(info.pref.part || plan?.number || info.part || tag?.[2])
  const season=Number(info.pref.season || plan?.season || info.season || tag?.[1] || 1)
  const name=canonical(plan?.title || w.series || info.name).replace(/[\s_.-]*s\d+[ ._-]*e\d+.*$/,'')
  const key=info.known?'mal-anime:49918':info.key
  const extra=/\b(?:ova|oad|special|sp|trailer|extra|pv)\d*\b|特別編|番外編|総集編|予告/i.test(title)
  return {part:Number.isSafeInteger(part)&&part>0?part:0,season,name,key,extra,axis:plan?.axis,
    edition:canonical(plan?.edition||w.edition),group:w.adaptationId||w.personal?.group}
}
export function family(w,x){
  if(x.id===w.id)return true
  if(x.kind!==w.kind)return false
  const a=episode(w),b=episode(x)
  if(a.group&&b.group&&a.group!==b.group)return false
  if(a.key && b.key && a.key!==b.key && a.season===b.season)return false
  if(a.axis && b.axis && a.axis!==b.axis)return false
  if(a.key && a.key===b.key || a.group && a.group===b.group)return true
  return !!a.name && a.name===b.name && !!a.part && !!b.part
}
export function stamp(seconds){
  const n=Math.floor(Number(seconds)||0)
  return [n>=3600?Math.floor(n/3600):null,Math.floor(n/60)%60,n%60].filter(n=>n!=null).map(n=>String(n).padStart(2,'0')).join(':')
}
const seen=new Map()
let active=0
const pending=[]
function pump(){
  while(active<2 && pending.length){
    const task=pending.shift()
    if(!task.el.isConnected)continue
    active++
    task.run().finally(()=>{active--;pump()})
  }
}
// Limit decoding to visible tiles and skip chapter ranges used by opening/ending sequences.
export function stillTime(work, fallback = 0) {
  let timing
  try { timing = JSON.parse(localStorage.getItem('nagi:op-ed:2:'+work.id)) } catch {}
  const duration = Number(work.playback?.duration) || Number(timing?.duration) || Number(fallback)
  if (!(duration>0)) return 0
  const avoid = (Array.isArray(timing?.marks) ? timing.marks : [])
    .filter(m=>['op','ed','intro','recap','preview'].includes(m?.type))
  const part = Number(episode(work).part) || 0
  for (const ratio of [.32 + (part % 8)/100, .4, .3, .49, .57, .65, .24]) {
    const t=Math.floor(duration*ratio)
    if(!avoid.some(m=>t>=m.start-1 && t<=m.end+1))return t
  }
  return Math.floor(duration*.35)
}

export function paintStills(root,works,fetchFrame){
  if(!fetchFrame || !globalThis.IntersectionObserver)return ()=>{}
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting)continue
      observer.unobserve(target)
      const el=target.querySelector('img[data-still]')
      if(!el)continue
      const work=works[+el.dataset.still]
      if(!work || !work.path || work.remote || !['Vídeo','Anime','Série','Filme'].includes(work.kind))continue
      const time=+el.dataset.time || 0
      const key=JSON.stringify([work.id,work.fileRevision||work.path,time])
      pending.push({el,async run(){
        try{
          let frame=seen.get(key)
          if(!frame){
            frame=Promise.resolve(fetchFrame(work,time))
            seen.set(key,frame)
            if(seen.size>64)seen.delete(seen.keys().next().value)
          }
          const src=await frame
          if(!src)seen.delete(key)
          if(el.isConnected && src)el.src=src
        }catch{seen.delete(key)}
      }})
    }
    pump()
  },{rootMargin:'120px'})
  // A still has display:none until loaded. Observe its sized card instead.
  root.querySelectorAll('img[data-still]').forEach(el=>observer.observe(el.parentElement))
  return ()=>observer.disconnect()
}
