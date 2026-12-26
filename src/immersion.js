// Text and timings stay in the current work. Never use a title to join editions.
const normalize = text => (text || '').normalize('NFKC').toLowerCase()
  .replace(/[\p{Z}\p{P}\s♪♫]/gu,'')
const pairs = text => {
  const letters = Array.from(text), result = new Set()
  for (let i=1;i<letters.length;i++) result.add(letters[i-1]+letters[i])
  return result
}

export function originalMatches(rows, example, timed) {
  const key = normalize(example.sentence)
  if (!key || key.length>2000) return []
  const hits = [], target = pairs(key)
  const text = rows.map(r=>normalize(r?.body))
  for (let first=0;first<rows.length;first++) {
    let body='', joined='', end=0
    const start=rows[first]?.s
    for (let last=first;last<Math.min(rows.length,first+5);last++) {
      const r=rows[last]
      if (!r || !text[last] || r.skip || !Number.isFinite(r.s) || !Number.isFinite(r.e) ||
        r.s<0 || r.e<=r.s || (last>first && (r.s-end>2 || r.s<rows[last-1].s))) break
      end=Math.max(end,r.e)
      if (end-start>90) break
      body+=r.body
      joined+=text[last]
      if (joined.length>key.length*1.35) break
      if (joined.length<key.length*.7) continue
      const exact=joined===key
      let score=1
      if (!exact) {
        if (target.size<5) continue
        const other=pairs(joined)
        let shared=0
        for (const pair of other) if (target.has(pair)) shared++
        score=2*shared/(target.size+other.size)
        if (score<.72) continue
      }
      const distance=Math.abs((timed?start:first)-(example.pos||0))
      hits.push({first,last,body,start,end,score,exact,distance,
        before:rows[first-1]?.body||'',after:rows[last+1]?.body||''})
      if (exact) break
    }
  }
  const chosen=[]
  for (const row of hits.sort((a,b)=>Number(b.exact)-Number(a.exact)||b.score-a.score||a.distance-b.distance)) {
    if (chosen.some(x=>x.first<=row.last && x.last>=row.first)) continue
    chosen.push(row)
    if (chosen.length===5) break
  }
  return chosen
}

// Keep a bounded, evenly distributed sample for long books. Count every
// recognized occurrence; a repeated unfamiliar spelling is one missing term.
export function profile(lines, stats, index) {
  const unknown = new Set(), known = new Set(), counts = new Map()
  let familiar=0, occurrences=0, characters=0
  const visit=(term, mastered)=>{
    if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(term)) return
    occurrences++
    if (mastered) familiar++
    else counts.set(term,(counts.get(term)||0)+1)
  }
  const step=Math.max(1,Math.ceil(lines.length/600))
  const selected=[]
  for(let i=0;i<lines.length;i+=step) if(lines[i]?.trim())selected.push(lines[i])
  const cap=Math.max(1,Math.floor(18000/(selected.length||1)))
  for (const line of selected) {
    const part=Array.from(line.slice(0,1600)).slice(0,Math.min(cap,800)).join('')
    characters+=Array.from(part).length
    index.analyze(part,unknown,known,visit)
  }
  if (!occurrences) return null
  const rate=familiar/occurrences
  const density=stats.timed && stats.span>=15 && stats.readable>=3 ?
    Math.round(stats.characters*60/stats.span) : 0
  // Relative fit, not an exam level. A high subtitle density reduces
  // accessibility even when two episodes have identical vocabulary.
  const effort=1-rate+Math.min(.2,density/2400)
  const missing=[...counts].sort((a,b)=>b[1]-a[1])
  return {...stats,analyzed:characters,missing,rate,familiar,occurrences,density,effort}
}

export function recommend(items) {
  const sorted=items.filter(x=>x.profile && x.profile.occurrences>=5)
    .sort((a,b)=>a.profile.effort-b.profile.effort)
  const now=sorted[0]
  if (!now) return {}
  // Aim for a modest step up from the most accessible option. Never pad
  // the second list with a tie or with a work that contains nothing new.
  const next=sorted.filter(x=>x.profile.effort>now.profile.effort && x.profile.missing.length)
    .sort((a,b)=>Math.abs(a.profile.effort-now.profile.effort-.10)-
      Math.abs(b.profile.effort-now.profile.effort-.10))[0]
  return {now,next}
}

export const percent = rate => (rate*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%'
export const scopeLabel = p => [
  p.readable+' de '+p.total+(p.comic?' páginas com texto':' trechos com texto'),
  p.analyzed.toLocaleString('pt-BR')+' de '+p.characters.toLocaleString('pt-BR')+' caracteres analisados'
].join(' · ')
export const paceLabel = p => p.density ? p.density+' caracteres/min · estimativa pelas legendas' : ''
