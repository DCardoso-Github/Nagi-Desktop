// Shared Windows / Android contract. Keep the raw journal intact. The view is disposable.
const num = n => Number.isFinite(n) && n >= 0 ? n : 0
const order = (a,b) => a.at-b.at || (a.id > b.id ? 1 : a.id < b.id ? -1 : 0)
export const uuid = () => globalThis.crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('')
export function mergeCollection(...sources) {
  const out = Object.create(null)
  for(const src of sources) for(const op of Object.values(src || {})) {
    if(op?.v!==2 || !/^[\w-]{1,150}$/.test(op.id) || !op.work || !num(op.at))continue
    const prev=out[op.id]
    if(!prev || order(prev,op)<0 || (prev.at===op.at && (prev.seq||0)<(op.seq||0)))out[op.id]=op
  }
  return out
}
export function collectionSettings(settings) {
  const ops = Object.create(null)
  for(const {key,value} of settings||[]) if(key.startsWith('v02:')) {
    try { ops[key.slice(4)]=JSON.parse(value) } catch { /* skip malformed legacy settings */ }
  }
  return ops
}
export function dayAt(stamp,offset=new Date(stamp).getTimezoneOffset()){
  return new Date(stamp-offset*60000).toISOString().slice(0,10)
}
// Inclusive start, exclusive end. Compute only the increment belonging to this occurrence.
function cover(ranges,start,end) {
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>1e9)return 0
  let extra=end-start,i=0
  while(i<ranges.length && ranges[i][1]<start)i++
  const first=i
  while(i<ranges.length && ranges[i][0]<=end){
    const [a,b]=ranges[i++]
    extra-=Math.min(b,end)-Math.max(a,start)
    start=Math.min(a,start)
    end=Math.max(b,end)
  }
  ranges.splice(first,i-first,[start,end])
  return extra
}
export function baseLength(text){
  return [...String(text||'').replace(/<(rt|rp)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>|[\s\u200b\ufeff]/gu,'')].length
}
export class Evidence {
  constructor(work){
    this.work=work.id
    this.gen=work.generation||''
    this.parts=[]
    this.seq=0
  }
  part(){
    const stamp=Date.now(),offset=new Date(stamp).getTimezoneOffset()
    let part=this.parts.at(-1)
    if(!part || dayAt(stamp,offset)!==dayAt(part.stamp,part.offset)){
      part={stamp,offset,ranges:[],positions:{}}
      this.parts.push(part)
    }
    return part
  }
  tick(time,elapsed,rate=1){
    const last=this.last
    this.last=time
    if(last===undefined && time>0 && time<=elapsed*(rate||1)+0.2)
      cover(this.part().ranges,0,Math.round(time*1000))
    if(time==null || last==null || !Number.isFinite(time) || time<=last || time-last>elapsed*(rate||1)*1.2+0.22)return
    cover(this.part().ranges,Math.round(last*1000),Math.round(time*1000))
  }
  visit(position,text,manga=false) {
    if(!Number.isInteger(position)||position<0)return
    this.part().positions[(manga?'p':'t')+position]=baseLength(text)
  }
  snapshot(session) {
    return {v:2,id:'ev-'+session,work:this.work,kind:'evidence',session,gen:this.gen,at:Date.now(),seq:++this.seq,parts:this.parts}
  }
}

export function project(works,sessions,source){
  const ops=Object.values(mergeCollection(source)).sort(order)
  const index=new Map(works.map(w=>[w.id,{...w,personal:{},generation:'',versions:[],archived:false}]))
  const manual=new Map(),resets=new Map(),proof=new Map(),edits=new Map(),removed=new Set(),entries=[]
  for(const op of ops) {
    if(op.kind==='reset')for(const id of (Array.isArray(op.ids)?op.ids:[op.work]))resets.set(id,op)
    if(op.kind==='personal' && op.session)manual.set(op.session,op)
    if(op.kind==='evidence')proof.set(op.session,op)
  }
  for(const w of index.values()){
    const reset=resets.get(w.id)
    if(reset){
      w.generation=reset.id
      w.status='Planejada'
      w.progress=''
      w.position=0
      w.units=0
    }
  }
  for(const op of ops) {
    const w=index.get(op.work)
    if(!w)continue
    if(op.kind==='archive')w.archived=!!op.value
    if(op.kind==='personal'){
      if(w.personal.notes && typeof op.data?.notes==='string' && op.data.notes!==w.personal.notes)w.versions.push(w.personal.notes)
      w.personal={...w.personal,...op.data}
    }
    if((op.gen||'')!==w.generation)continue
    if(op.kind==='personal' && op.status){w.status=op.status;w.statusAt=op.at}
    if(op.kind==='entry')entries.push({...op,manual:1})
    if(op.kind==='remove')removed.add(op.target)
    if(op.kind==='edit')edits.set(op.target,op)
    if((op.kind==='evidence'||op.session) && op.resume && (!w.resumeAt||w.resumeAt<=op.at)) {
      w.resumeAt=op.at
      w.playback=op.resume.playback
      if(w.generation||op.at>=w.changed){
        w.position=op.resume.position??w.position
        w.progress=op.resume.progress
      }
    }
  }
  for(const s of sessions){
    const ev=proof.get(s.id)
    if(ev && ev.work===s.work){
      if(!Array.isArray(ev.parts))continue
      ev.parts.forEach((part,i)=>entries.push({...s,...part,id:i?s.id+'-'+i:s.id,gen:ev.gen,at:ev.at,measured:true}))
    }else entries.push({...s,gen:manual.get(s.id)?.gen||'',legacy:true,at:s.stamp})
  }
  const history=[]
  for(const raw of entries){
    const w=index.get(raw.work),edit=edits.get(raw.id)
    if(!w||w.generation!==(raw.gen||'')||removed.has(raw.id))continue
    const s={...raw,...(edit?.work===w.id?edit.patch:null),title:w.title,kind:w.kind}
    if(!(s.stamp>0 && s.stamp<8640000000000000))continue
    s.day=dayAt(s.stamp,s.offset)
    history.push(s)
  }
  history.sort((a,b)=>a.stamp-b.stamp||order(a,b))
  const identity=id=>{
    const w=index.get(id),other=index.get(w.personal.linkTo)
    return other && other.kind===w.kind && !other.personal.linkTo ? other.id : id
  }
  const groups=new Map(),latestText=new Map()
  for(const s of history)for(const [key,n] of Object.entries(s.positions||{}))latestText.set(identity(s.work)+'|'+key,num(n))
  for(const s of history){
    const w=index.get(s.work)
    const state=groups.get(identity(s.work))||{ranges:[],pages:[],positions:new Set(),ms:0}
    groups.set(identity(s.work),state)
    if(!s.legacy || s.ranges || s.pageRange){
      let ms=0
      for(const r of s.ranges||[])if(Array.isArray(r))ms+=cover(state.ranges,r[0],r[1])
      s.seconds=s.listening=Math.round((state.ms+ms)/1000)-Math.round(state.ms/1000)
      state.ms+=ms
      s.pages=0
      s.chars=0
      if(s.pageRange)s.pages=cover(state.pages,s.pageRange[0],s.pageRange[1])
      for(const key of Object.keys(s.positions||{})){
        if(state.positions.has(key))continue
        state.positions.add(key)
        if(/^p\d+$/.test(key))s.pages+=cover(state.pages,+key.slice(1),+key.slice(1)+1)
        s.chars+=latestText.get(identity(s.work)+'|'+key)||0
      }
    }
    if(s.complete && s.at>=(w.statusAt||0)) {
      w.status='Concluída'
      w.completed=s.day
      w.statusAt=s.at
    }else if((w.status==='Planejada'||!w.status) && s.at>(w.statusAt||0))w.status='Em andamento'
    w.firstDay??=s.day
    w.lastDay=s.day
    w.lastPart=s.part||w.lastPart
  }
  return {works:[...index.values()],sessions:history.reverse()}
}
export const totals=rows=>rows.reduce((t,s)=>({seconds:t.seconds+num(s.seconds),pages:t.pages+num(s.pages),chars:t.chars+num(s.chars)}),{seconds:0,chars:0,pages:0})
export const available=(w,filter)=>!w.archived && (filter==='remote' ? (!w.path||w.fileOnline===0) && !w.personal?.registered :
  !!w.path && w.fileOnline!==0 && (filter==='continue' ? !!(w.position||w.progress) && w.status!=='Concluída' :
  filter==='preparing' ? ['pending','running','queued','processing'].includes(w.processingState)||!studyReady(w) : true))
export const studyReady=w=>!!w.path && (w.kind==='Novel'||!!w.subtitle||!!w.ocr||!!w.searchable||w.ready===true)
