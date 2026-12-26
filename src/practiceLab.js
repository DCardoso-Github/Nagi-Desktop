// Shared by practice and the subtitle overlay. An unresolved spelling or
// conflicting reading always leaves the text visible.
export function difficulty(index,text){
  const fresh=new Set(),known=new Set()
  let uncertain=false
  index.analyze(text,fresh,known,(_term,_known,m)=>{
    if(m.ambiguous||!m.reading||!m.items.length)uncertain=true
  })
  return {fresh:fresh.size,hide:known.size>0&&!fresh.size&&!uncertain}
}
export function filterClips(queue,topic,count,later,only,index){
  const q=topic.trim().normalize('NFKC').toLowerCase()
  return queue.filter(({card,ex,title})=>{
    if(only&&!later.has(ex.id))return false
    if(q&&![title,card.labels,card.deck,card.term,ex.sentence].some(x=>x?.normalize('NFKC').toLowerCase().includes(q)))return false
    if(!count)return true
    const n=difficulty(index,ex.sentence).fresh
    return count==='2'?n>=2:n===+count
  })
}
const shelf='nagi.listenLater'
export function marked(storage){
  try{return new Set(JSON.parse(storage.getItem(shelf)||'[]'))}catch{return new Set()}
}
export function toggleMark(storage,id){
  const set=marked(storage)
  if(set.has(id))set.delete(id)
  else set.add(id)
  storage.setItem(shelf,JSON.stringify([...set]))
  return set
}
export function captionAt(mode,lines,index,time,show,lexicon){
  if(!mode||mode==='normal')return index
  if(show===index&&index>=0)return index
  if(mode==='manual'||mode==='novel'&&index>=0&&difficulty(lexicon,lines[index].body).hide)return -1
  if(mode!=='after')return index
  let l=0,r=lines.length
  while(l<r){
    const mid=(l+r)>>1
    if((lines[mid].e??lines[mid].end)<=time)l=mid+1
    else r=mid
  }
  return l>0&&time-(lines[l-1].e??lines[l-1].end)<2.5?l-1:-1
}
