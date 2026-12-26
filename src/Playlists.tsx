import { useEffect, useRef, useState } from 'react'
import { ListMusic } from 'lucide-react'
import { call, type Work } from './core'
import type { Services } from './ui'
import { coverOf } from './Artwork'
import { Exchange } from './Exchange'
import { project, type Op } from './collectionV2.js'
import { playerQueue, type Controller } from './queueView.js'
import './playback-queue.css'

export function desktopQueue(){
  return {
    cover:coverOf,
    async read(){
      const state=await call<{works:Work[];ops:{op:string}[]}>('playQueue')
      const ops:Record<string,Op>=Object.create(null)
      for(const row of state.ops){
        const op=JSON.parse(row.op)
        ops[op.id]=op
      }
      return {works:project(state.works,[],ops).works,ops}
    },
    async write(ops:Op[]){await call('collectionV2',{ops,create:[]})}
  }
}
export function Playlists({api}:{api:Services}){
  const [network,setNetwork]=useState(false)
  const control=useRef<Controller|null>(null)
  useEffect(()=>{
    const instance=playerQueue({...desktopQueue(),message:api.msg,transfer:()=>setNetwork(true),
      play:async w=>{await call('readerWindow',{id:w.id,play:true,position:w.position>=((w.playback?.duration||Infinity)-1)?0:undefined})}})
    control.current=instance
    return ()=>instance.dispose()
  },[])
  return <>
    <button className="secondary" onClick={()=>control.current?.open()}><ListMusic/>Playlists</button>
    {network&&<Exchange api={api} network initial="" close={()=>setNetwork(false)}/>}
  </>
}
