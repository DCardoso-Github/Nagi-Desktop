import {call} from './core'
import {mergeStudy,normalizeStudy,decodeStudy,scheduleDefaults,type Study} from './studySync.js'

const prefix='nagi.15.personal.deck-options.'
const cache='nagi.15.personal.review-sync'
export async function reconcileStudy(remote:unknown[]){
  const previous=mergeStudy(decodeStudy(localStorage.getItem(cache)))
  const raw=await call<string>('cloud',{op:'drive',cmd:'review'})
  const config=normalizeStudy('schedule',decodeStudy(raw))||scheduleDefaults
  const local:Study={}
  function check(key:string,value:unknown){
    const old=previous[key]
    const normalized=normalizeStudy(key,value)
    if(normalized===undefined)return
    local[key]={value:normalized,updated:old&&JSON.stringify(old.value)===JSON.stringify(normalized)
      ?old.updated:old?Math.max(old.updated+1,Date.now()):key==='schedule'&&!raw?1:2}
  }
  check('schedule',config)
  for(const k of Object.keys(localStorage)){
    if(k.startsWith(prefix))check('deck/'+k.slice(prefix.length),decodeStudy(localStorage.getItem(k)))
  }
  for(const key of Object.keys(previous))if(!(key in local))check(key,null)
  const merged=mergeStudy(local,...remote)
  if(JSON.stringify(config)!==JSON.stringify(merged.schedule.value)){
    await call('setting',{key:'review.schedule',value:JSON.stringify(merged.schedule.value)})
  }
  for(const [key,{value}] of Object.entries(merged)){
    if(!key.startsWith('deck/'))continue
    const name=prefix+key.slice(5)
    if(value===null)localStorage.removeItem(name)
    else localStorage.setItem(name,JSON.stringify(value))
  }
  localStorage.setItem(cache,JSON.stringify(merged))
  return merged
}
export async function driveIO(cmd:string,data:object={}):Promise<unknown>{
  if(cmd!=='exchange')return call('cloud',{op:'drive',cmd,...data})
  const {peers,previous}=data as {peers:{study?:Study}[],previous?:{study?:Study}}
  const study=await reconcileStudy([previous?.study,...peers.map(p=>p.study)])
  const manifest=await call<object>('cloud',{op:'drive',cmd,...data})
  return {...manifest,study}
}
