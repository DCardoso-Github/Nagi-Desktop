// Only a unique occurrence can be repaired without guessing the intended sense.
const norm = value => String(value??'').normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase()
export const checks = {
  media: ['Mídia ausente','Confira a pronúncia, o áudio da frase e a imagem da cena.'],
  empty: ['Recorte vazio','Escolha outro exemplo ou recorte novamente a partir da obra.'],
  lapses: ['Erros seguidos','Reveja a definição ou experimente uma frase mais curta.'],
  spelling: ['Destaque incompatível','Confira a grafia e a posição do destaque na frase.'],
  duplicate: ['Possível duplicata','Compare as definições antes de decidir qual manter.']
}
export function arrange(items,order){
  if(!order)return items
  try{
    const ids=JSON.parse(order)
    if(!Array.isArray(ids))return items
    const rank=new Map(ids.map((id,i)=>[id,i]))
    return [...items].sort((a,b)=>(rank.get(a.id)??ids.length)-(rank.get(b.id)??ids.length))
  }catch{return items}
}
export function reorder(items,from,to){
  const ids=items.map(x=>x.id)
  if(!ids[from]||!ids[to])throw Error('Escolha um exemplo disponível.')
  ids.splice(to,0,ids.splice(from,1)[0])
  return JSON.stringify(ids)
}
export function diagnose(cards,examples,reviews,works,broken=[]){
  const kind=new Map(works.map(w=>[w.id,w.kind]))
  const counts=new Map(),events=new Map(),samples=new Map(),bad=new Set(broken)
  const key=c=>JSON.stringify([norm(c.term),norm(c.reading),c.kind,norm(c.definition)])
  for(const c of cards)counts.set(key(c),(counts.get(key(c))||0)+1)
  for(const e of examples){
    if(!samples.has(e.card))samples.set(e.card,[])
    samples.get(e.card).push(e)
  }
  for(const r of reviews){
    if(!events.has(r.card))events.set(r.card,[])
    events.get(r.card).push(r)
  }
  const result=[]
  for(const c of cards){
    const issues=new Set(),fixes=[],parts=samples.get(c.id)||[]
    if(!c.word_audio||bad.has('word:'+c.id))issues.add('media')
    if(!parts.length)issues.add('empty')
    if(c.reading&&c.term&&counts.get(key(c))>1)issues.add('duplicate')
    const recent=(events.get(c.id)||[]).sort((a,b)=>b.stamp-a.stamp).slice(0,3)
    if(recent.length===3&&recent.every(r=>r.grade===1))issues.add('lapses')
    for(const e of parts){
      const k=kind.get(e.work),s=e.sentence||'',t=e.target||''
      if(!e.voice||bad.has('voice:'+e.id)||(!e.image&&['Vídeo','Mangá'].includes(k))||bad.has('image:'+e.id))issues.add('media')
      if(!s.trim()||bad.has('empty:'+e.id))issues.add('empty')
      if(!t.trim()||!Number.isInteger(e.offset16)||e.offset16<0||!s.startsWith(t,e.offset16)){
        issues.add('spelling')
        const next=s.indexOf(t)
        if(t.trim()&&next>=0&&next===s.lastIndexOf(t)&&Number.isInteger(e.offset16))
          fixes.push({id:e.id,card:c.id,sentence:s,target:t,from:e.offset16,to:next})
      }
    }
    if(issues.size)result.push({card:c,issues:[...issues],fixes})
  }
  return result
}
