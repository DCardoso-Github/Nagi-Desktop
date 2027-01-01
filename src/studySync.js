// Replicate only study preferences. A clock belongs to one deck or the global schedule.
// An untouched client must never refresh a timestamp just because it came online.
const range=(x,a,b,d)=>Number.isInteger(x)&&x>=a&&x<=b?x:d
export const scheduleDefaults={four:false,retention:90,retry:1,maximum:36500,cooldown:30}
// Only exchange portable scheduling goals. Model weights and memory state stay on the client.
export function deckTiming(value){
  const retention=range(value?.retention,75,98)
  const retry=range(value?.retry,1,1440)
  const maximum=range(value?.maximum,1,36500)
  return retention && retry && maximum ? {retention,retry,maximum} : undefined
}
export function normalizeStudy(key,v){
  if(key!=='schedule'&&(!key.startsWith('deck/')||key.length>512||['__proto__','constructor','prototype'].includes(key.slice(5))))return
  if(key!=='schedule'&&v===null)return null
  if(!v||typeof v!=='object'||Array.isArray(v))return
  if(key==='schedule')return {four:v.four===true,retention:range(v.retention,75,98,90),retry:range(v.retry,1,1440,1),maximum:range(v.maximum,1,36500,36500),cooldown:range(v.cooldown,1,1440,30)}
  const timing=key!=='deck/' && deckTiming(v.timing)
  return {
    ...(timing?{timing}:{}),
    limit:range(v.limit,0,9999,0),newDaily:range(v.newDaily,0,9999,0),reviewDaily:range(v.reviewDaily,0,9999,0),
    order:['new','mix'].includes(v.order)?v.order:'due',
    newOrder:['recent','shuffle','jlpt','frequency'].includes(v.newOrder)?v.newOrder:'old',
    ...(v.newReverse===true?{newReverse:true}:{}),
    ...(['old','recent','shuffle','jlpt','frequency'].includes(v.newTie)&&v.newTie!==v.newOrder ? {newTie:v.newTie,...(v.tieReverse===true?{tieReverse:true}:{})}:{}),
    reviewOrder:['weak','oldest','hard'].includes(v.reviewOrder)?v.reviewOrder:'risk',
    autoplay:v.autoplay!==false,burySiblings:v.burySiblings===true,
    ...(typeof v.writing==='boolean'?{writing:v.writing}:{}),
    ...(['Frase','Palavra','Leitura'].includes(v.front)?{front:v.front}:{})
  }
}
export function mergeStudy(...sets){
  const out={}
  for(const set of sets)for(const [key,row] of Object.entries(set||{})){
    const value=normalizeStudy(key,row?.value)
    if(value===undefined || !Number.isSafeInteger(row.updated)||row.updated<0||row.updated>Date.now()+86400000)continue
    const old=out[key]
    if(!old||row.updated>old.updated||(row.updated===old.updated&&JSON.stringify(value)>JSON.stringify(old.value)))
      out[key]={value,updated:row.updated}
  }
  return out
}
export function decodeStudy(value){
  try{return typeof value==='string'?JSON.parse(value):value}catch{return undefined}
}
