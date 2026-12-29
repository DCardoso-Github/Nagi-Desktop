import {dayAt, totals, sessionDay} from './collectionV2.js'
import {lexicalScanner} from './sentenceIndex.js'
import {passages} from './immersion.js'

const levels = ['N5','N4','N3','N2','N1']
const norm = text => String(text || '').normalize('NFKC').trim()
const key = (term, reading) => norm(term)+'|'+norm(reading || term).replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
const dated = stamp => Number.isFinite(stamp) && stamp>0 && stamp<8640000000000000 ? dayAt(stamp) : ''

// A relative score for local samples, using the broad Japanese bands published
// at learnnatively.com/our-grading-system/. No external book ratings are used.
export function difficultyBand(score){
  return score>=34?'N1':score>=27?'N2':score>=20?'N3':score>=13?'N4':'N5'
}
function difficulty(frequencies, characters, sentences, kanji) {
  // Diminishing returns keep a recurring name or catchphrase from deciding a level.
  let mass=0, complexity=0, advanced=0
  for(const {band,count} of frequencies.values()){
    const weight=Math.min(4,Math.sqrt(count))
    mass+=weight
    complexity+=weight*band
    if(band>=3)advanced+=weight
  }
  const lexical=8 + 11*complexity/mass + 6*advanced/mass
  // Text density and clause length can only adjust the result by a few points.
  const density=characters>=250 ? Math.max(-1,Math.min(2,(kanji/characters-.22)*12)) : 0
  const length=sentences>=8 ? Math.max(-1,Math.min(2,(characters/sentences-18)/12)) : 0
  return Math.min(40,Math.round(lexical+density+length))
}

// Always segment against the same reference. Learning a card changes coverage,
// never the level assigned to the work. Ambiguous readings carry no JLPT vote.
export function textMeter(reference, known) {
  const scan = lexicalScanner(reference.filter(w=>levels.includes(w.level)))
  return async (sample, active = ()=>true) => {
    if (!sample?.lines?.length) return null
    const hits = [0,0,0,0,0], terms = new Map()
    let characters=0, kanji=0, sentences=0
    let used=0, found=0, familiar=0, count=0, batch=0
    for(const line of passages(sample.lines,sample.sampled ? 0 : sample.characters||0)) {
      characters+=(line.match(/[ぁ-ゖァ-ヺー\p{Script=Han}]/gu)||[]).length
      kanji+=(line.match(/\p{Script=Han}/gu)||[]).length
      sentences+=line.split(/[。！？!?\n]+/).filter(part=>/[ぁ-ゖァ-ヺ\p{Script=Han}]/u.test(part)).length
      scan(line, ({term, reading, items, ambiguous})=>{
        if(!/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(term))return
        count++
        if(ambiguous)return
        if(known(term,reading))familiar++
        if(!reading || !items.length || !items.every(w=>w.level===items[0].level))return
        const band=levels.indexOf(items[0].level), id=key(term,reading)
        hits[band]++
        const row=terms.get(id)||{band,count:0}
        row.count++
        terms.set(id,row)
        found++
      })
      used+=line.length
      if(used-batch>1600){
        batch=used
        await new Promise(resolve=>setTimeout(resolve,0))
        if(!active())return null
      }
    }
    if(!count)return null
    const enough = found>=50 && terms.size>=15 && found>=count*.25 &&
      (!sample.total || sample.readable>=sample.total*.25)
    const score=enough ? difficulty(terms,characters,sentences,kanji) : null
    const level=enough ? difficultyBand(score) : null
    return {level,score,hits, found, distinct:terms.size, count, rate:familiar/count}
  }
}

export function levelDistribution(rows,profiles) {
  const buckets = new Map(levels.map(level=>[level,0]))
  for(const row of rows){
    const level=profiles.get(row.work)?.level
    if(buckets.has(level))buckets.set(level,buckets.get(level)+(row.seconds||0))
  }
  return [...buckets]
}

export function weightedLevel(rows, profiles) {
  let duration=0, weighted=0, total=0
  for(const s of rows){
    const seconds=s.seconds||0
    total+=seconds
    const level=profiles.get(s.work)?.level
    if(!level || !levels.includes(level))continue
    duration+=seconds
    weighted+=seconds*Number(level[1])
  }
  return {duration,total,mean:duration?weighted/duration:null}
}

export function periodStart(days, stamp=Date.now()){
  if(!days)return ''
  const d=new Date(stamp)
  d.setDate(d.getDate()-days+1)
  return dayAt(d.getTime())
}

export function vocabulary({cards,examples,lookups,known},storyOf,since){
  const byStory=new Map(), saved=new Map(), mastered=new Map(), queried=new Map()
  function add(work,kind,word){
    const story=storyOf.get(work)
    if(!story || !word.term)return
    const k=key(word.term,word.reading)
    const group=byStory.get(story.key)||{saved:new Map(),mastered:new Map(),queried:new Map()}
    group[kind].set(k,word)
    if(kind==='queried')queried.set(k,word)
    else{
      saved.set(k,word)
      if(known(word.term,word.reading)){
        group.mastered.set(k,word)
        mastered.set(k,word)
      }
    }
    byStory.set(story.key,group)
  }
  const byCard=new Map(cards.filter(c=>c.kind==='term').map(c=>[c.id,c]))
  for(const example of examples){
    const c=byCard.get(example.card)
    if(!c || dated(example.created||c.created)<since)continue
    add(example.work,'saved',{term:c.term,reading:c.reading})
  }
  for(const event of Array.isArray(lookups?.events)?lookups.events:[]){
    if(!event || dated(event.last)<since || (event.kind && event.kind!=='term'))continue
    try{
      const [work,term]=JSON.parse(event.id)
      add(work,'queried',{term,reading:event.reading})
    }catch{/* An obsolete entry cannot invalidate the remaining history. */}
  }
  return {byStory,saved,queried,mastered}
}

// Inputs are projected sessions. Their ranges have already been corrected,
// deduplicated and split across days. Never union ranges from different episodes.
export function summarize({sessions,reviews},storyOf,genres,since){
  const days=new Map(),groups=new Map(),consumed=[],scores=new Map()
  function day(id){
    if(!days.has(id))days.set(id,{seconds:0,reviews:0,records:0})
    return days.get(id)
  }
  for(const s of sessions){
    const story=storyOf.get(s.work)
    const at=sessionDay(s)
    if(!story || !at)continue
    const d=day(at)
    d.seconds+=s.seconds||0
    d.records++
    if(at<since)continue
    const group=groups.get(story.key)||{story,rows:[],last:s}
    if(s.stamp>group.last.stamp)group.last=s
    group.rows.push(s)
    groups.set(story.key,group)
    consumed.push(s)
    for(const genre of genres.get(s.work)||[]){
      if(s.seconds>0)scores.set(genre,(scores.get(genre)||0)+s.seconds)
    }
  }
  for(const r of reviews){
    const id=dated(r.stamp)
    if(id)day(id).reviews++
  }
  const recent=Array.from(groups.values()).sort((a,b)=>b.last.stamp-a.last.stamp)
  const ranking=[...scores].sort((a,b)=>b[1]-a[1])
  const active=[...days].filter(([at,d])=>at>=since && (d.records || d.reviews))
  return {recent,days,ranking,consumed,active:active.length,reviews:active.reduce((n,[,d])=>n+d.reviews,0),...totals(consumed)}
}

export function recommendations(candidates, ranking, profiles, skip){
  return candidates.flatMap(({work,story,genres})=>{
    if(work.id===skip)return []
    const match=ranking.findIndex(([genre])=>genres.includes(genre))
    const profile=profiles.get(work.id)
    const continuation=work.status==='Em andamento'
    const affinity=match<0?0:1/(1+match)
    const rate=profile?.count>=50?profile.rate:0
    const reason=continuation?'Continue de onde parou':affinity?'Você acompanha '+ranking[match][0].toLocaleLowerCase('pt-BR'):
      rate?Math.round(rate*100)+'% de cobertura pessoal':work.status==='Planejada'?'Na sua lista':'Disponível neste aparelho'
    return [{work,story,reason,score:Number(continuation)*2+affinity+rate}]
  }).sort((a,b)=>b.score-a.score || b.work.changed-a.work.changed)
}
