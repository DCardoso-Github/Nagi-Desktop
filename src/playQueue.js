import { episode, family } from './episodes.js'
import { uuid } from './collectionV2.js'

export const playable=w=>w && !w.archived && ['Vídeo','Escuta'].includes(w.kind)
export const here=w=>playable(w) && !!w.path && !w.remote && w.fileOnline!==0
const idOk=x=>typeof x==='string' && /^[\w-]{1,150}$/.test(x)
export function seriesRows(w,works){
  const current=episode(w)
  const rows=works.filter(x=>playable(x)&&family(w,x)).map(work=>({work,id:work.id,...episode(work)}))
   .filter(x=>x.season===current.season).sort((a,b)=>(a.part||Infinity)-(b.part||Infinity)||a.id.localeCompare(b.id))
  const counts=new Map()
  for(const x of rows) counts.set(x.part,(counts.get(x.part)||0)+1)
  const keys=new Set(rows.map(x=>x.key).filter(Boolean))
  for(const row of rows){
    row.ambiguous=counts.get(row.part)>1 || keys.size>1 ||
      !!(current.edition && row.edition && current.edition!==row.edition)
  }
  return rows
}
// Each edit is a small, portable collection operation. No file paths, artwork or copied work metadata.
export function listsFrom(ops){
  const all=new Map()
  const sorted=Object.values(ops||{}).filter(x=>x?.v===2 && x.kind==='personal' && idOk(x.queue?.list))
    .sort((a,b)=>a.at-b.at || (a.id>b.id?1:-1))
  for(const op of sorted){
    const q=op.queue
    if(q.type==='create' && typeof q.name==='string'&&!all.has(q.list))
      all.set(q.list,{id:q.list,name:q.name.slice(0,80),rows:[],cursor:'',auto:false})
    const list=all.get(q.list)
    if(!list) continue
    const rows=list.rows, i=rows.findIndex(x=>x.id===q.item)
    switch(q.type){
      case 'rename': if(typeof q.name==='string'&&q.name.trim())list.name=q.name.slice(0,80);break
      case 'auto': list.auto=q.value===true;break
      case 'delete': all.delete(q.list);break
      case 'select': if(i>=0)list.cursor=q.item;break
      case 'remove':
        if(i>=0){
          rows.splice(i,1)
          if(list.cursor===q.item)list.cursor=(rows[i]||rows[i-1])?.id||''
        }
        break
      case 'add':
      case 'move': {
        if(!idOk(q.item) || (q.type==='move'?i<0:i>=0))break
        const item=q.type==='move'?rows.splice(i,1)[0]:{id:q.item,ref:op.work}
        const anchor=rows.findIndex(x=>x.id===q.before)
        rows.splice(anchor<0?rows.length:anchor,0,item)
        if(!list.cursor)list.cursor=item.id
        break
      }
    }
  }
  return [...all.values()]
}
export function operation(w,q,at=Date.now()){
  return {id:uuid(),v:2,kind:'personal',work:w.id,gen:w.generation||'',at,data:{},queue:q}
}
export function order(w,works,list,entry){
  if(!list){
    const rows=w?seriesRows(works.find(item=>item.id===w.id)||w,works):[]
    return {rows,idx:rows.findIndex(x=>x.id===w?.id),personal:false}
  }
  const index=new Map(works.filter(playable).map(x=>[x.id,x]))
  const rows=list.rows.map(x=>({...x,work:index.get(x.ref)}))
  return {rows,idx:rows.findIndex(x=>x.id===(entry||list.cursor)),personal:true}
}
export function adjacent({rows,idx,personal},dir){
  const now=rows[idx], row=rows[idx+dir]
  if(!now)return {reason:'Escolha a parte atual na playlist.'}
  if(!row)return {reason:dir<0?'Início da fila.':'Fim da fila.',end:true}
  if(!personal){
    if(now.ambiguous||row.ambiguous)return {reason:'Há edições ou identificações diferentes. Escolha a parte.'}
    if(!row.part||!now.part||row.extra||now.extra)return {reason:'Ordem indefinida ou especial. Escolha a parte.'}
    if(row.part!==now.part+dir)return {reason:'Falta a parte '+(now.part+dir)+'. Escolha como continuar.'}
  }
  if(!row.work)return {reason:'A parte não está mais na biblioteca.'}
  if(!here(row.work))return {reason:'Esta parte precisa de uma cópia local.',remote:true}
  return {row}
}
export function checkpoint(media,selection){
  const speed=Number(media?.playbackRate)
  const duration=Number(media?.duration)
  return {speed:speed>=.5&&speed<=2?speed:1,duration:duration>0&&Number.isFinite(duration)?duration:undefined,
    selection:selection?.length===2 && selection.every(x=>Number.isFinite(x)&&x>=0)?selection:undefined}
}
// Match only exact cue timestamps; never attach a selection to a different subtitle cut.
export function restoreRange(cues,selection){
  if(!Array.isArray(selection)||selection.length!==2)return
  const times=cues.map(c=>c.s??c.position)
  const [anchor,edge]=selection.map(s=>times.findIndex(t=>Math.abs(t-s)<.002))
  if(anchor>=0&&edge>=anchor)return {anchor,edge}
}
export function advanceClock({enabled,blocked,tick,play,seconds=8}){
  let timer,closed=false
  function cancel(){closed=true;clearTimeout(timer)}
  function run(){
    if(closed || blocked()){cancel();return}
    if(!enabled){tick(null);return}
    if(seconds===0){cancel();play();return}
    tick(seconds--)
    timer=setTimeout(run,1000)
  }
  run()
  return cancel
}
