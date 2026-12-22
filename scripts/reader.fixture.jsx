// Component fixture served by Vite only during the Edge integration test.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SessionCorrection } from '../src/SessionCorrection'
import { Reader } from '../src/Reader'
import { initial } from '../src/core'
import { PanelControl } from '../src/PanelAdjust'
import { preparePanel, renderPanel } from '../src/panelCrop'
import { ClipSelection, useClipFrame } from '../src/ClipSelection'
import { clipWindow } from '../src/subtitleRange'
import { QueueList } from '../src/QueueList'
import '../src/style.css'
import '../src/extended.css'
import '../src/studio.css'
import '../src/workspace.css'
import '../src/immersion.css'
import '../src/focus.css'
import '../src/cards.css'
import '../src/cardWeb.css'
import '../src/layout.css'
import '../src/collection.css'
import '../src/edition.css'
import '../src/update.css'
import '../src/desktop22.css'
import '../src/desktop23.css'
import '../src/collectionFlow.css'
import '../src/readerFlow.css'

function createDraft(){
  const source=document.createElement('canvas')
  source.width=400
  source.height=600
  const ctx=source.getContext('2d')
  ctx.fillStyle='white'
  ctx.fillRect(0,0,400,600)
  ctx.fillStyle='#be1e24'
  ctx.fillRect(0,0,400,280)
  ctx.fillStyle='#143cc0'
  ctx.fillRect(0,300,400,300)
  const draft=preparePanel(source,{width:800,height:1200,box:[500,740,540,820]})
  ctx.clearRect(0,0,400,600)
  return draft
}

function Panel(){
  const [draft]=useState(createDraft)
  const [crop,save]=useState(()=>({bounds:draft.suggested,image:renderPanel(draft)}))
  return <PanelControl draft={draft} disabled={false} {...crop} commit={(bounds,image)=>save({bounds,image})}/>
}

function Clip(){
  const [lead,before]=useState(0)
  const [tail,after]=useState(0)
  const clip=clipWindow({s:3,e:7,body:'練習です。'},0,lead,tail)
  const frame=useClipFrame('video',clip,'1-3')
  return <ClipSelection count={3} frame={frame} clip={clip} margins={{lead,tail,before,after}}
    clear={()=>{}} listen={()=>{}} playing={false} create={()=>{window.selected=[clip,frame.image]}}>
    {clip.body}
  </ClipSelection>
}

function Queue(){
  const jobs=['running','error','error','done','error'].map((state,i)=>({
    work:String(i),state,title:i===4?'別の本':'メダリスト '+i,online:i===2?0:1,kind:'Mangá',
    revision:1,detail:'OCR',report:'',done:1,total:6
  }))
  return <div className="studio"><section className="panel queue-panel">
    <QueueList jobs={jobs} known={new Set()} busy={false} change={(op,p)=>{window.changed={op,...p}}}/>
  </section></div>
}

const work={id:'book',kind:'Novel',title:'本',path:'D:/book.txt',position:0,status:'Em andamento'}
const api={db:{...initial,works:[work]},refresh:async()=>{},msg:s=>{window.notice=s}}
const mode=location.search.slice(1)
createRoot(document.getElementById('root')).render(
  mode==='session'?<SessionCorrection w={work} api={api} close={()=>{}}
    old={{id:'session-id',work:'book',stamp:new Date(2026,11,18,11,30).getTime(),note:'a',seconds:61,manual:0}}/>:
  mode==='panel'?<Panel/>:mode==='clip'?<div style={{maxWidth:430}}><Clip/></div>:
    mode==='queue'?<Queue/>:<Reader work={work} api={api} exit={()=>{}}/>
)
