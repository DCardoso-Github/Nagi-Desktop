import { ChapterActions, observeVideos } from '../src/ChapterControls'
import {CloudSync} from '../src/CloudSync'
import {SettingsNav} from '../src/ControlCenter'
import { ClipDetails } from '../src/ClipDetails'
import {saveTracks} from '../src/Tracks'
import '../src/mining.css'
import { ReaderSearch } from '../src/ReaderSearch'
import { LibraryExamples, Reinforce } from '../src/LibraryExamples'
import { AudioBatch } from '../src/AudioBatch'
import { WorkCoverage } from '../src/StudyFit'
import { Training } from '../src/Training'
import { MangaReader } from '../src/MangaReader'
// Component fixture served by Vite only during the Edge integration test.
import { useState,useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { SessionCorrection } from '../src/SessionCorrection'
import { CardExplorer } from '../src/CardExplorer'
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
import '../src/design/collectionTheme.css'
import '../src/design/playerMenus.css'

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

function Panel({source}){
  const [draft]=useState(()=>source || createDraft())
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
    <QueueList origins={new Map()} paused={false} jobs={jobs} known={new Set()} busy={false} change={(op,p)=>{window.changed={op,...p}}}/>
  </section></div>
}

const work={id:'book',kind:'Novel',title:'本',path:'D:/book.txt',position:0,status:'Em andamento'}
const api={db:{...initial,works:[work]},refresh:async()=>{},msg:s=>{window.notice=s}}
function Manga({crop=false}){
  const [src,show]=useState('')
  useEffect(()=>{
    const page=new Image()
    page.onload=()=>{
      // The supplied regression screenshot includes the previous reader controls.
      const draft=preparePanel(page)
      if(crop){
        const clean = document.createElement('canvas')
        clean.width=page.naturalWidth
        clean.height=890
        clean.getContext('2d').drawImage(page,0,-90)
        const box=[777,446,913,704]
        show(preparePanel(clean,{width:clean.width,height:clean.height,box}))
      }else show(renderPanel(draft,[165,121,1716,970]))
    }
    page.src='/page-test.webp'
  },[])
  if(!src)return null
  if(crop)return <Panel source={src}/>
  return <div className="reader manga-room" style={{height:'100dvh'}}><MangaReader id="ocr-test" pages={[{src}]} index={0} total={1} image={{current:null}} canvas={{current:null}} isPdf={false} lookup={()=>{}} move={()=>{}} msg={s=>{window.notice=s}}/></div>
}
function CardSample(){
  const card={id:'term',term:'練習',reading:'れんしゅう',kind:'term',source:'学習辞典',deck:'Imersão',
    labels:'',word_audio:'',word_synth:0,level:'N5',reps:0,created:1,due:1,stability:0,last_review:0,
    definition:'れんしゅう【練習】\n［名］ 技能を身につけるために繰り返して習うこと。\n「毎日ピアノの練習をする」'}
  const book={...work,kind:'Mangá',title:'メダリスト',part:1,path:'D:/book.cbz'}
  const anime={...work,id:'tv',kind:'Vídeo',partPlan:JSON.stringify({axis:'episode',title:'メダリスト',number:7})}
  const examples=[{id:'m',work:book.id,pos:12,sentence:'練習には来るんでもっといてください。'},
    {id:'a',work:anime.id,pos:736,sentence:'練習を続けよう。'}].map(ex=>({...ex,card:card.id,offset16:0,target:'練習',image:'',voice:'',synth:0,created:1}))
  const db={...initial,cards:[card],works:[book,anime],examples}
  return <CardExplorer api={{...api,db}} entry={{card}} grouped={false} close={()=>{}}/>
}
function Practice({db}) {
  const [activity,go]=useState('')
  return <Training api={{...api,db}} mode={activity} go={go}/>
}
function OcrSearch() {
  const [selection,select]=useState({query:'',result:0})
  return <ReaderSearch selection={selection} select={select} title="メダリスト 第1巻" unit="Página" pageCount={292} current={12}
    rows={[{index:0,body:''},{index:12,body:'今日の練習を始めよう。'},{index:17,body:'明日も練習しよう。'}]}
    close={()=>{}} jump={hit=>{window.selectedHit=hit}} replay={()=>{}}/>
}
const mode=location.search.slice(1)
if(mode==='journey'||mode==='card'||mode==='ocr-search')document.documentElement.dataset.theme='light'
if(['manga','interval','narrated','listening','origin','cloud'].includes(mode))document.documentElement.dataset.theme='light'
if(mode==='interval')saveTracks('tv',{delay:0.5})
const video={...work,id:'tv',kind:mode==='interval'?'Vídeo':'Escuta',path:'D:/tv.mkv',title:'氷の上で',position:11,fileRevision:'rev-4',processingRevision:7}
const demoApi={...api,db:{...api.db,readerSession:'e4'}}
if(mode==='interval'){
  observeVideos({...initial,works:[]})
  observeVideos({...initial,works:[video]})
}
const oldVideos=[1,2].map(n=>({...video,kind:'Vídeo',id:'old'+n,part:n,metadata:JSON.stringify({mal:20})}))
createRoot(document.getElementById('root')).render(
  mode==='coverage'?<WorkCoverage db={api.db} w={video}/>:
  mode==='original'?<AudioBatch close={()=>{}} cards={[{id:'keep',term:'食べる'}]} api={{...api,db:{...initial,works:[video],
    examples:[{card:'keep',id:'empty',work:'tv',sentence:'猫が食べた。',voice:'',pos:10},
      {card:'keep',id:'full',work:'tv',sentence:'猫が食べた。',voice:'already.wav',pos:10}]}}}/>:
  mode==='reinforce'?<Reinforce close={()=>{}} api={{...api,db:{...initial,
    cards:[{id:'keep',kind:'term',term:'食べる',reading:'たべる',deck:'日本語',definition:'comer',source:'辞書'}],
    reviews:[{card:'keep',grade:1,stamp:123}]}}}/>:
  mode==='practice'?<Practice db={{...initial,
    cards:[{id:'a',term:'海',reading:'うみ',deck:'日本語'},{id:'b',term:'猫',deck:'日本語'}],
    examples:['猫です。','海です。'].map((sentence,i)=>({id:String(i),card:i?'a':'b',sentence,
      target:sentence[0],offset16:0,voice:'/scripts/fixtures/Umibe.wav'})),
    reviews:[{card:'a',grade:1,stamp:123}]}}/>:
  mode==='examples'?<LibraryExamples entry={{term:'食べる',reading:'たべる',ref:'two',kind:'term'}}
    api={{...api,db:{...api.db,settings:[{key:'study:v猫|ねこ',value:'Dominado'}]}}}/>:
  mode==='chapters'?<ChapterActions work={oldVideos[0]} items={oldVideos} db={initial}/>:
  mode==='cloud'?<div style={{padding:24}} className="n-settings"><div className="n-heading"><h1>Configurações</h1></div><SettingsNav panel={8} choose={()=>{}}/><div className="settings-content stack"><CloudSync api={demoApi}/></div></div>:
  mode==='origin'?<div style={{padding:32,maxWidth:500}}><ClipDetails example="test"/></div>:
  mode==='interval'||mode==='listening'?<Reader work={video} api={demoApi} exit={()=>{}}/>:
  mode==='narrated'?<Reader work={{...work,title:'氷の上で',position:2}} api={demoApi} exit={()=>{}}/>:
  mode==='ocr-search'?<OcrSearch/>:
  mode==='card'?<CardSample/>:
  mode==='journey'?<Reader work={{...work,title:'氷の上で'}} api={{...api,db:{...api.db,readerSession:'e4'}}} exit={()=>{window.exited=true}}/>:
  mode==='manga'?<Manga/>:mode==='crop'?<Manga crop/>:mode==='session'?<SessionCorrection w={work} api={api} close={()=>{}}
    old={{id:'session-id',work:'book',stamp:new Date(2026,11,18,11,30).getTime(),note:'a',seconds:61,manual:0}}/>:
  mode==='panel'?<Panel/>:mode==='clip'?<div style={{maxWidth:430}}><Clip/></div>:
    mode==='queue'?<Queue/>:<Reader work={work} api={api} exit={()=>{}}/>
)
