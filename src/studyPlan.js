import {sequence} from './preparation.js'

export const skills={reading:'Leitura',meaning:'Sentido',grammar:'Gramática',listening:'Escuta'}
export const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('nagi.'+key))??fallback}catch{return fallback}}
export function put(key,value){
  try{localStorage.setItem('nagi.'+key,JSON.stringify(value));return true}catch{return false}
}
const norm=s=>(s||'').normalize('NFKC').trim()
const kana=s=>norm(s).replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
const variant=s=>norm(s).replace(/[剥叱填頬]/gu,c=>({剥:'剝',叱:'𠮟',填:'塡',頬:'頰'})[c])
const characters=s=>new Set(variant(s).match(/\p{Script=Han}/gu)||[])
const wordId=(term,reading)=>'v'+norm(term)+'|'+kana(reading||term)
const grammarId=s=>{
  const id=norm(s).replace(/^[〜～~…]+/u,'')
  return /^しか[〜～~…]ない$/u.test(id)?'gしか〜ない':'g'+id.replace(/[〜～~…\s]/gu,'')
}
export function ignoredTerms(work,log=get('lookup.v1',{})){
  const skip=new Set()
  for(const key of log.ignored||[]){
    try{const [w,t]=JSON.parse(key);if(work===w)skip.add(t)}catch{}
  }
  return skip
}

// Visible reader passages contribute distinct items, never minutes, grades or
// the text itself. The history switch applies to passive sightings as well.
export function observer(indexFactory,reference){
  let index,patterns,timer
  const visited=new Map(),pending=new Set()
  function flush(){
    clearTimeout(timer)
    timer=undefined
    if(!pending.size)return
    if(!get('lookup.v1',{}).off){
      const seen=new Set(get('encounters',[]))
      for(const k of pending)seen.add(k)
      put('encounters',[...seen].slice(-30000))
    }
    pending.clear()
  }
  function visit(position,body){
    if(!body||visited.get(position)===body||get('lookup.v1',{}).off)return
    if(visited.size>=500)visited.clear()
    visited.set(position,body)
    index??=indexFactory()
    if(!patterns){
      patterns=new Map()
      for(const x of reference()){
        if(x.key[0]!=='g')continue
        for(const raw of x.term.split(/[/／]/u)){
          const t=raw.replace(/^[〜～~…]+/u,'').trim()
          if(t.length<2||/[〜～~…]/u.test(t))continue
          if(!patterns.has(t[0]))patterns.set(t[0],[])
          patterns.get(t[0]).push([t,x.key])
        }
      }
    }
    for(const k of characters(body))pending.add('k'+k)
    for(const head of new Set(body)){
      for(const [phrase,id] of patterns.get(head)||[])if(body.includes(phrase))pending.add(id)
    }
    index.scan(body,m=>{
      if(!m.ambiguous&&m.reading)pending.add(wordId(m.term,m.reading))
      else if(!m.items.length&&m.term.length<=32&&/[一-龯ァ-ヶ]/u.test(m.term))pending.add('u'+m.term)
    })
    timer??=setTimeout(flush,1800)
  }
  return {visit,flush}
}

export function evidenceMap({reference,cards,examples,reviews,lex,rank,grammar=[],seen=get('encounters',[]),log=get('lookup.v1',{})}){
  const found=new Set(seen),looked=new Set(),studied=new Set(),outside=new Map(),senses=new Map()
  const index=new Map(reference.map(t=>[t.key,t])), byName=new Map()
  for(const t of reference){
    const name=norm(t.term)
    if(!byName.has(name))byName.set(name,[])
    byName.get(name).push(t)
  }
  function resolve(term,reading,kind){
    const key=kind==='grammar'?grammarId(term):kind==='kanji'?'k'+variant(term):wordId(term,reading)
    if(index.has(key))return key
    const matches=byName.get(norm(term))?.filter(t=>!kind||t.key[0]===({grammar:'g',kanji:'k',term:'v'})[kind])||[]
    if(!reading&&matches.length===1)return matches[0].key
  }
  function extra(term,reading,count=0,sentence,query=0){
    if(!term)return
    const key=wordId(term,reading)
    const row=outside.get(key)||{term,reading,count:0,queries:0,samples:[]}
    row.count+=count
    row.queries+=query
    if(sentence&&row.samples.length<3&&!row.samples.includes(sentence))row.samples.push(sentence)
    outside.set(key,row)
  }
  for(const x of seen)if(x[0]==='u'&&!byName.has(x.slice(1)))extra(x.slice(1),'',1)
  for(const k of grammar)found.add(k)
  for(const event of log.events||[]){
    try{
      const [,term]=JSON.parse(event.id)
      const key=resolve(term,event.reading,event.kind)
      if(key)looked.add(key)
      else extra(term,event.reading,0,'',event.count)
      for(const k of characters(term))looked.add('k'+k)
    }catch{}
  }
  const answers=new Set(reviews.map(r=>r.card)),targets=new Map()
  for(const c of cards){
    const id=resolve(c.term,c.reading,c.kind||'term')
    targets.set(c.id,{c,id})
    if(!id)extra(c.term,c.reading)
    if(c.reps>0||answers.has(c.id)){
      if(id)studied.add(id)
      if(c.kind!=='grammar')for(const k of characters(c.term))studied.add('k'+k)
    }
    if(!c.definition)continue
    const key=id||wordId(c.term,c.reading)
    if(!senses.has(key))senses.set(key,new Map())
    const group=senses.get(key)
    const meaning=norm(c.definition).replace(/\s+/g,' ')
    const done=c.mastery?c.mastery==='Dominado':c.reps>=3&&c.stability>=21&&c.due>Date.now()
    if(!group.get(meaning)?.done)group.set(meaning,{term:c.term,reading:c.reading,meaning,done})
  }
  for(const e of examples){
    const row=targets.get(e.card)
    if(!row||!e.sentence)continue
    const {id,c}=row
    if(id)found.add(id)
    for(const k of characters(e.sentence))found.add('k'+k)
    let counted=false
    lex.scan(e.sentence,m=>{
      if(m.ambiguous)return
      const match=resolve(m.term,m.reading,'term')
      if(match)found.add(match)
      else if(norm(m.term)===norm(c.term)&&!id){extra(c.term,c.reading,1,e.sentence);counted=true}
      else if(/[一-龯ァ-ヶ]/u.test(m.term))extra(m.term,m.reading,1,e.sentence)
    })
    if(!id&&!counted)extra(c.term,c.reading,1,e.sentence)
  }
  const missing=[]
  for(const [key,group] of senses){
    if(group.size<2&&(!index.has(key)||rank(index.get(key))!==3))continue
    for(const row of group.values())if(!row.done)missing.push({...row,key})
  }
  function summary(items){
    const counts=[0,0,0,0],mission=[]
    for(const item of items){
      const k=item.key,known=rank(item)===3
      const flags=[found.has(k),looked.has(k),studied.has(k),known]
      flags.forEach((x,i)=>{if(x)counts[i]++})
      if(!known)mission.push({item,priority:flags[1]?3:flags[0]?2:flags[2]?1:0})
    }
    return {counts,total:items.length,mission:mission.sort((a,b)=>b.priority-a.priority).slice(0,3).map(x=>x.item)}
  }
  return {summary,outside:[...outside.values()].sort((a,b)=>b.count-a.count||b.queries-a.queries),missing}
}

// Keep the episode the reader would actually open. Never promote a later
// downloaded episode because its vocabulary happens to score better.
export function currentParts(works){
  const groups=new Map()
  for(const w of works){
    const {key,part}=sequence(w)
    const id=Number.isFinite(part)?key:w.id
    if(!groups.has(id))groups.set(id,[])
    groups.get(id).push(w)
  }
  return [...groups.values()].map(rows=>{
    const started=rows.filter(w=>w.status==='Em andamento'&&(w.position||w.progress))
    if(started.length)return started.sort((a,b)=>b.changed-a.changed)[0]
    rows.sort((a,b)=>sequence(a).part-sequence(b).part)
    return rows.find(w=>w.status!=='Concluída')||rows[0]
  })
}
export function preparation(p,ignore=new Set()){
  return (p?.candidates||p?.missing||[]).filter(([t])=>!ignore.has(norm(t))).slice(0,5)
}
export function projection(p,selected,ignore){
  const terms=new Set(selected)
  const additional=preparation(p,ignore).reduce((sum,[term,n])=>sum+(terms.has(term)?n:0),0)
  return {additional,rate:p.occurrences?Math.min(1,(p.familiar+additional)/p.occurrences):0}
}

export function suggestions(rows,{goal='ease',minutes=0,topic='',feedback={}}={}){
  const remote=[],ranked=[]
  let insufficient=0
  const q=norm(topic).toLowerCase()
  for(const {work:w,profile:p} of rows){
    if(feedback[w.id]==='skip'||goal==='listen'&&!['Vídeo','Escuta'].includes(w.kind))continue
    if(q&&![w.title,w.series,w.kind,w.shelves,w.notes].some(s=>norm(String(s||'')).toLowerCase().includes(q)))continue
    if(w.remote||w.fileOnline===0||!w.path){remote.push(w);continue}
    if(!p||p.sparse||p.occurrences<25){insufficient++;continue}
    const remain=p.timed&&p.span>0?Math.max(1,Math.ceil((p.span-(+w.position||0))/60)):0
    const ignore=ignoredTerms(w.id)
    const portion=preparation(p,ignore)
    const prepared=projection(p,portion.map(x=>x[0]),ignore).rate
    const density=p.blocks?p.difficult/p.blocks:0
    const distance=goal==='grow'?Math.abs(p.rate-.85):1-p.rate
    const timePenalty=!minutes?0:!remain ? .08:Math.min(.35,Math.max(0,remain-minutes)/minutes*.18)
    const score=distance+.2*density+timePenalty-(feedback[w.id]==='like' ? .12:0)-
      (goal==='grow'?(prepared-p.rate)*.3:0)
    ranked.push({work:w,profile:p,remain,density,score,prepared,liked:feedback[w.id]==='like'})
  }
  ranked.sort((a,b)=>a.score-b.score||a.work.id.localeCompare(b.work.id))
  return {ranked,remote,insufficient}
}

// Next known due instant only. Do not guess scores for hypothetical reviews.
export function forecast(cards,reviews,now,extra=0,light=false,eligible=c=>c.due<=now){
  const day=new Date(now)
  day.setHours(0,0,0,0)
  const days=Array.from({length:7},(_,i)=>{
    const date=new Date(day)
    date.setDate(day.getDate()+i)
    const next=new Date(date)
    next.setDate(date.getDate()+1)
    return {date,until:+next,reviews:0,added:i===0?Math.max(0,Math.min(999,Math.trunc(extra)||0)):0}
  })
  let fresh=0
  for(const c of cards){
    if(c.suspended)continue
    const due=Math.max(c.due||0,c.deferred||0)
    if(!c.reps&&!c.last_review){if(due<=now)fresh++;continue}
    const ready=!(c.deferred>now)&&eligible(c)
    const i=ready?0:days.findIndex(d=>d.until>due)
    if(i>=0&&!(i===0&&due<=now&&!ready))days[i].reviews++
  }
  const durations=reviews.filter(r=>r.stamp<=now&&r.stamp>=now-90*86400000&&r.duration>=300&&r.duration<=180000)
    .map(r=>r.duration).sort((a,b)=>a-b)
  const median=durations.length<5?null:(durations[Math.floor(durations.length/2)]+durations[Math.floor((durations.length-1)/2)])/2
  const goal=light?Math.min(days[0].reviews,median?Math.max(1,Math.floor(300000/median)):10):days[0].reviews+days[0].added
  return {days,median,fresh,goal}
}

export function drills(cards,examples,reviews){
  const groups=new Map(), byCard=new Map(cards.filter(c=>!c.suspended).map(c=>[c.id,c]))
  const clips=new Map()
  for(const ex of examples){
    if(!clips.has(ex.card))clips.set(ex.card,[])
    clips.get(ex.card).push(ex)
  }
  const used=new Set()
  for(const r of [...reviews].sort((a,b)=>b.stamp-a.stamp)){
    const card=byCard.get(r.card)
    if(!card||r.grade!==1||!Object.prototype.hasOwnProperty.call(skills,r.skill)||used.has(r.id||r))continue
    used.add(r.id||r)
    const key=JSON.stringify([card.id,r.skill])
    if(!groups.has(key))groups.set(key,{card,skill:r.skill,fails:[],stamp:r.stamp})
    groups.get(key).fails.push(r.example)
  }
  for(const row of groups.values()){
    const items=clips.get(row.card.id)||[],last=items.find(e=>e.id===row.fails[0])
    const isAudio=row.skill==='listening'
    const options=items.filter(e=>e.id!==last?.id&&e.sentence&&(!isAudio||e.voice&&e.voice!==last?.voice)&&
      (!last||e.sentence!==last.sentence||isAudio))
    options.sort((a,b)=>Number(row.fails.includes(a.id))-Number(row.fails.includes(b.id))||
      Number(a.work===last?.work)-Number(b.work===last?.work))
    row.other=options[0]
    row.clip=row.other||last||items[0]
    row.count=row.fails.length
  }
  return [...groups.values()].sort((a,b)=>b.count-a.count||b.stamp-a.stamp)
}
