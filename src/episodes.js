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

// Width belongs to the work pane. Opening the sidebar must never stretch a short row.
export function partLayout(width, height, book = false) {
  const columns = book
    ? Math.max(2, Math.min(8, Math.floor((width + 18) / 182)))
    : width < 580 ? 2 : width < 780 ? 3 : width < 1000 ? 4 : width < 1220 ? 5 : 6
  const rows = width < 580 ? 2 : !book && height >= 690 ? 2 : 1
  return { columns, capacity: columns * rows }
}

export function partProgress(w, seconds = 0) {
  if (!w) return 0
  if (w.status === 'Concluída') return 100
  const duration = Number(w.playback?.duration) || seconds
  const ratio = duration > 0 ? w.position / duration : w.total > 0 ? w.units / w.total : 0
  return Math.max(0, Math.min(100, 100 * ratio || 0))
}

// Share a single decode across the backdrop, tiles and any late catalog refresh.
export function previewFrame(work, time, fetchFrame) {
  const key = JSON.stringify([work.id, work.path, work.fileRevision, time])
  if (seen.has(key)) return seen.get(key)
  const frame = (async () => {
    // A catalog duration can exceed the actual clip. Zero asks the native reader
    // to locate a frame based on the file's own duration.
    for (const at of [time, time ? 0 : 1]) {
      try {
        const src = await fetchFrame(work, at)
        if (!src) continue
        if (globalThis.Image) {
          const image = new Image()
          image.src = src
          if (image.decode) await image.decode()
        }
        return src
      } catch { /* Try the other position before falling back to a numbered tile. */ }
    }
    return ''
  })()
  seen.set(key, frame)
  if (seen.size > 64) seen.delete(seen.keys().next().value)
  frame.then(src => { if (!src && seen.get(key) === frame) seen.delete(key) })
  return frame
}

export function paintStills(root, works, fetchFrame) {
  if (!fetchFrame) return () => {}
  let stopped = false
  const schedule = el => {
    const work = works[+el.dataset.still]
    if (!work?.path || work.remote || work.fileOnline === 0) return
    pending.push({ el, async run() {
      if (stopped) return
      const src = await previewFrame(work, +el.dataset.time || 0, fetchFrame)
      if (!stopped && el.isConnected && src) el.src = src
    } })
  }
  const observer = globalThis.IntersectionObserver && new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      const el = target.querySelector('img[data-still]')
      if (el) schedule(el)
    }
    pump()
  }, { rootMargin: '160px' })
  // The empty image has no size until loaded, so observe its card.
  root.querySelectorAll('img[data-still]').forEach(el => {
    if (observer) observer.observe(el.parentElement)
    else schedule(el)
  })
  pump()
  return () => { stopped = true; observer?.disconnect() }
}
