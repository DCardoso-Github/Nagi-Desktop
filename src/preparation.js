// The local reader keeps positions in seconds and never stores media bytes in a draft.
const clean = v => String(v ?? '').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase()
export function sequence(w) {
  let p=w.details?.identity?.local || {}
  try { if(w.partPlan) p=JSON.parse(w.partPlan)||p } catch {}
  const title=clean(w.title)
  const suffix=title.match(/(?:\s*第\s*\d+\s*[期話巻章])+\s*$/u)?.[0] || ''
  const counter=suffix.match(/第\s*(\d+)\s*([話巻章])/u)
  const season=Number(p.season||suffix.match(/第\s*(\d+)\s*期/u)?.[1]||1)
  const part=Number(p.number ?? p.episode ?? p.volume ?? p.chapter ?? counter?.[1] ?? w.part)
  const base=clean(p.title||w.series||title.slice(0,title.length-suffix.length))||w.id
  const axis=p.axis||({'話':'episode','巻':'volume','章':'chapter'})[counter?.[2]]||w.kind
  const key=JSON.stringify([w.kind,base,season,axis,clean(p.edition||w.edition)])
  return {key,part,season}
}
export function following(w,all) {
  const {key,part}=sequence(w)
  if(!Number.isInteger(part)||part<0)return null
  const candidates=all.filter(x=>x.id!==w.id).map(x=>({...sequence(x),work:x}))
    .filter(x=>x.key===key && x.part>part).sort((a,b)=>a.part-b.part)
  if(!candidates.length)return null
  const next=candidates[0]
  const gap=next.part!==part+1 ? 'Falta a parte '+(part+1)+' antes da '+next.part+'.' : ''
  return {work:next.work,gap,ambiguous:candidates[1]?.part===next.part}
}
export function language(v) {
  const code=clean(v).split(/[-_]/)[0]
  return ({jp:'ja',jpn:'ja',japanese:'ja','日本語':'ja',eng:'en',por:'pt',und:''})[code]??code
}
export function preferred(tracks,hint) {
  if(!hint || !language(hint.language))return -1
  const byLanguage=t=>language(t?.language)===language(hint.language)
  const n=tracks.findIndex(t=>byLanguage(t)&&clean(t.title)===clean(hint.title))
  return n>=0?n:tracks.findIndex(byLanguage)
}
export function draftAt(work,time,cues,delay=0,track=0,subtitle='auto',duration=Infinity) {
  if(!Number.isFinite(time)||time<0)return null
  const now=time-delay
  let row
  for(const c of cues){
    const start=c.s??c.position, end=c.e??c.end
    if(start>now)break
    if(!c.skip && c.body?.trim() && start>=0 && end>start && end-start<=88 && now<end+1.25)
      row={start:start+delay,end:end+delay,text:c.body}
  }
  const start=Math.max(0,row?.start??time-7),end=Math.min(duration||Infinity,row?.end??time)
  if(!(end-start>=.1))return null
  return {work:work.id,revision:work.fileRevision||work.path,start,end,frame:Math.min(end-.05,Math.max(start,time)),
    text:row?.text||'',track,subtitle,delay,created:Date.now()}
}
export function samples(cues) {
  const lines=cues.filter(c=>c.body?.trim()&&Number.isFinite(c.s??c.position))
  return [...new Set([0,Math.floor(lines.length/2),lines.length-1])].map(n=>lines[n]).filter(Boolean)
    .map(c=>({at:c.s??c.position,body:c.body.slice(0,95)}))
}
export function bubbleIssue(b,previous) {
  if(!b.text?.trim())return 'Sem texto'
  if(b.corrected)return ''
  if(b.confidence!=null && b.confidence<.82)return 'Conferir texto'
  const p=previous?.box, q=b.box
  if(p&&q && (q[3]<p[1] && q[0]>=p[2] || (q[1]<p[3] && q[3]>p[1] && q[0]>p[2])))return 'Conferir ordem'
  return ''
}
// Reject OCR noise and invalid regions. Corrected boxes own their area on re-scans.
export function mergeBubbles(old,found) {
  const kept=old.filter(b=>b.corrected)
  const result=[...kept]
  for(const b of found){
    const q=b.box
    if(!b.text?.trim()||!/[一-龯々ぁ-んァ-ヺ]/u.test(b.text)||q?.length!==4||!q.every(Number.isFinite)||q[0]>=q[2]||q[1]>=q[3])continue
    if(!kept.some(({box:p})=>p && Math.max(p[0],q[0])<Math.min(p[2],q[2])&&Math.max(p[1],q[1])<Math.min(p[3],q[3])))
      result.push(b)
  }
  return result.sort((a,b)=>Math.min(a.box[3],b.box[3])>Math.max(a.box[1],b.box[1])?b.box[0]-a.box[0]:a.box[1]-b.box[1])
}
