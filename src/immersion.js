// Text and timings stay in the current work. Never use a title to join editions.
const normalize = text => (text || '').normalize('NFKC').toLowerCase()
  .replace(/[\p{Z}\p{P}\s♪♫]/gu,'')
const pairs = text => {
  const letters = Array.from(text), result = new Set()
  for (let i=1;i<letters.length;i++) result.add(letters[i-1]+letters[i])
  return result
}

// Compare the original spellings as well as the search key. Normalization
// can erase a decimal point, a sign or a pause that changes the meaning.
function difference(a,b){
  const left=Array.from(a),right=Array.from(b)
  let i=0,j=0
  while(i<left.length && i<right.length && left[i]===right[i]) i++
  while(j<left.length-i && j<right.length-i && left[left.length-1-j]===right[right.length-1-j]) j++
  return [left.slice(i,left.length-j).join(''),right.slice(i,right.length-j).join('')]
}
function compareSentence(a,b,equal){
  const clean=s=>s.normalize('NFKC').trim()
  const extract=(s,re)=>(clean(s).match(re)||[]).join('|')
  const notes=[]
  for(const [pattern,label] of [
    [/[+−-]?\d+(?:[.,:]\d+)*|[〇一二三四五六七八九十百千万億兆]+/gu,'número ou valor'],
    [/ない|なかった|なくて|なくなる|ません|なければ|ぬ(?![ぁ-ん])|ずに|じゃなく|禁止|だめ|ダメ/gu,'negação'],
    [/[\p{Script=Katakana}ー]{2,}|[\p{Script=Han}々]{1,6}(?=さん|君|ちゃん|様|先生|くん)/gu,'possível nome']
  ]) if(extract(a,pattern)!==extract(b,pattern)) notes.push(label)
  const type=notes.length || !equal ? 'different' : clean(a)===clean(b) ? 'exact' : 'equivalent'
  return {type,warning:notes.length?'Confira '+notes.join(' e '):'',
    diff:type==='different'?difference(a,b):[],
    label:type==='exact'?'Texto correspondente':type==='equivalent'?'Grafia ou pontuação equivalente':'Texto divergente'}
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
        if (target.size<3) continue
        const other=pairs(joined)
        let shared=0
        for (const pair of other) if (target.has(pair)) shared++
        score=2*shared/(target.size+other.size)
        if (score<.40) continue
      }
      const distance=Math.abs((timed?start:first)-(example.pos||0))
      const comparison=compareSentence(example.sentence,body,exact)
      // Short negatives can share very few pairs with the affirmative.
      if (!exact && (score<.72 || target.size<5) &&
          (!comparison.warning || !joined.startsWith(key.slice(0,1)) ||
            !joined.endsWith(key.slice(-4)))) continue
      hits.push({first,last,body,start,end,score,exact:exact && comparison.type!=='different',distance,...comparison,
        before:rows[first-1]?.body||'',after:rows[last+1]?.body||''})
      if (exact && comparison.type!=='different') break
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

// Stratify by character position, not by line count. Use the same sequence
// in the SQLite reader for works too large to send across the desktop bridge.
const windows=300, width=240, budget=windows*width
export const lengthOf=s=>{let n=0; for(const _ of s) n++; return n}
export function* passages(lines,total) {
  let base=0, slot=0
  for (const line of lines) {
    if (!line) continue
    const size=lengthOf(line)
    if (total<=budget) {
      if(size<1500) yield line
      else {
        const chars=Array.from(line)
        for(let i=0;i<size;i+=1500) yield chars.slice(i,i+1500).join('')
      }
    } else {
      let chars
      while(slot<windows){
        const a=Math.floor(slot*total/windows), b=Math.floor((slot+1)*total/windows)
        const start=a+Math.floor((b-a-width)*((slot*137+37)%300)/299)
        if(start>=base+size) break
        const from=Math.max(0,start-base), to=Math.min(size,start+width-base)
        if(from<to) {
          if (from===0 && to===size) yield line
          else {
            chars??=Array.from(line)
            yield chars.slice(from,to).join('')
          }
        }
        if(start+width>base+size) break
        slot++
      }
    }
    base+=size
  }
}

// Cache token boundaries, never a user's mastery. Invalidation is exact:
// a new lexicon or a corrected line gets its own segmentation.
const tokenCache=new Map()
let cachedLexicon='', cachedSize=0
function* measure(lines, stats, index) {
  const counts = new Map(), distinct=new Set(), possible=new Map(), snippets=new Map()
  let difficult=0,blocks=0,newTerms=0
  function closeBlock(n){
    if(n){
      blocks++
      if(newTerms/n>=.3)difficult++
    }
    newTerms=0
  }
  let familiar=0, occurrences=0, characters=0
  const signature=index.signature
  if(signature!==cachedLexicon) {
    tokenCache.clear()
    cachedLexicon=signature
    cachedSize=0
  }
  const total=stats.sampled ? 0 : stats.characters || lines.reduce((n,l)=>n+lengthOf(l||''),0)
  let batch=0
  for(const part of passages(lines,total)){
    const n=lengthOf(part)
    characters+=n
    let words=signature===cachedLexicon && tokenCache.get(part)
    if(!words){
      words=[]
      index.scan(part,({term,ambiguous})=>{
        if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(term))
          words.push([term,ambiguous])
      })
      if(signature===cachedLexicon){
        if(cachedSize+part.length>180000){tokenCache.clear();cachedSize=0}
        tokenCache.set(part,words)
        cachedSize+=part.length
      }
    }
    for(const [term,ambiguous] of words){
      occurrences++
      distinct.add(term)
      if (!ambiguous && index.state(term)==='known') familiar++
      else {
        newTerms++
        counts.set(term,(counts.get(term)||0)+1)
        // The scanner consumes a whole match once, even for overlapping spellings.
        if(!ambiguous&&index.state(term)!=='uncertain'){
          possible.set(term,(possible.get(term)||0)+1)
          if(!snippets.has(term))snippets.set(term,part.slice(0,260))
        }
      }
      if(occurrences%20===0)closeBlock(20)
    }
    batch+=n
    if(batch>=1200){batch=0;yield}
  }
  if (!occurrences) return null
  closeBlock(occurrences%20)
  const candidates=[...possible].sort((a,b)=>b[1]-a[1])
  const rate=familiar/occurrences
  const density=stats.timed && stats.span>=15 && stats.readable>=3 ?
    Math.round(stats.characters*60/stats.span) : 0
  const fraction=Math.min(1,characters/Math.max(1,stats.characters||characters))
  const sparse=occurrences<25 || distinct.size<3 ||
    (stats.total>0 && stats.readable/stats.total<.25) || (fraction<.1 && characters<1000)
  const confidence=sparse?'Evidência limitada':fraction<1?'Amostra distribuída':'Texto integral'
  const effort=sparse?Infinity:1-rate+Math.min(.2,density/2400)
  const missing=[...counts].sort((a,b)=>b[1]-a[1])
  return {...stats,analyzed:characters,missing,candidates,snippets,difficult,blocks,rate,familiar,occurrences,density,effort,fraction,confidence,sparse}
}

export function profile(lines,stats,index){
  const it=measure(lines,stats,index)
  for(;;){const step=it.next();if(step.done)return step.value}
}
export async function profileAsync(lines,stats,index,active=()=>true){
  const it=measure(lines,stats,index)
  while(active()){
    const step=it.next()
    if(step.done)return step.value
    await new Promise(resolve=>setTimeout(resolve,0))
  }
  return null
}

export function recommend(items) {
  const sorted=items.filter(x=>x.profile && !x.profile.sparse && x.profile.occurrences>=25)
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
  p.confidence+' · '+percent(p.fraction)+' do texto disponível',
  p.readable+' de '+p.total+(p.comic?' páginas com texto':' trechos com texto'),
  p.analyzed.toLocaleString('pt-BR')+' de '+p.characters.toLocaleString('pt-BR')+' caracteres analisados'
].join(' · ')
export const paceLabel = p => p.density ? p.density+' caracteres/min · densidade de legenda' : ''
