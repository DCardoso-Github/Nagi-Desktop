// Shared by the desktop shell and the Android WebView. Only the host opens a
// route or commits progress. Selecting a cover is a read-only operation.
import { storyIndex } from './franchises.js'

const clock = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')

export function homeRows(works, sessions, settings) {
  const stamps = new Map()
  for (const s of sessions) {
    if (s.manual && !(s.seconds > 0)) continue
    stamps.set(s.work, Math.max(stamps.get(s.work) || 0, Number(s.stamp) || 0))
  }
  const media = works.filter(w => !w.archived && w.kind !== 'Estudo' &&
    (w.path || (w.remote && stamps.has(w.id) && !w.personal?.registered)))
  const stories = storyIndex(media, settings)
  const rows = []
  for (const story of new Set(stories.values())) {
    // A later import, tag edit or cover refresh must never displace a session.
    const recent = story.parts.reduce((a,b) => (stamps.get(b.work.id) || 0) > (stamps.get(a.work.id) || 0) ? b : a)
    const stamp = stamps.get(recent.work.id) || 0
    const part = stamp ? recent : story.parts.find(p => p.work.status !== 'Concluída' && p.work.fileOnline !== 0) || recent
    const {work, number, season} = part
    const film = story.format === 'Filmes'
    const unit = story.axis === 'episode' ? 'Episódio' : story.axis === 'volume' ? 'Volume' : 'Capítulo'
    const title = film ? work.title : story.title || work.title
    const duration = Number(work.playback?.duration)
    const timed = ['Vídeo','Escuta'].includes(work.kind)
    const total = timed ? duration : Number(work.units)
    const position = Math.max(0,Number(work.position)||0)
    const at = timed ? position : position + 1
    const complete = work.status === 'Concluída'
    const progress = timed && duration > 0 ? clock(position) + ' de ' + clock(duration) :
      work.progress || (position ? timed ? clock(position) : (work.kind === 'Mangá' ? 'Página ' : 'Trecho ') + at : '')
    const missing = work.remote || work.fileOnline === 0
    const caption = !film && number ? unit + ' ' + number : ''
    const detail = story.axis==='volume' && part.title && part.title !== title && !part.title.startsWith(title) ? part.title : ''
    rows.push({
      work, title, stamp, added: Math.max(...story.items.map(w=>Number(w.added)||0)),
      kind: [film ? 'Filme' : story.format, season && !film ? season + 'ª temporada' : ''].filter(Boolean).join(' · '),
      part: [caption,detail].filter(Boolean).join(' · '),
      position: missing ? 'Arquivo indisponível neste dispositivo' : complete ? 'Concluída' : progress || (stamp ? work.status : 'Ainda não iniciada'),
      percent: complete ? 100 : total>0 ? Math.min(100,100*at/total) : 0,
      action: missing ? work.remote ? 'Transferir' : 'Reconectar' : complete ? 'Rever' : stamp || position ? 'Continuar' : 'Abrir',
    })
  }
  return rows.sort((a,b)=>b.stamp-a.stamp || b.added-a.added)
}

function element(tag, cls, label) {
  const el = document.createElement(tag)
  el.className=cls
  if (label != null) el.textContent=label
  return el
}
function button(label,run,cls='') {
  const b=element('button','ng-button '+cls,label)
  b.type='button'
  b.onclick=run
  return b
}
function image(src, target, cls) {
  if (!src) return
  const img=element('img',cls)
  img.alt=''
  img.decoding='async'
  img.onerror=()=>img.remove()
  img.src=src
  target.append(img)
}

// The stage owns only its elements. Native title bars, review actions, overlays
// and history stay in the host so they can refresh independently.
export function mountStage(root, rows, host) {
  const canvas=element('div','ng-canvas')
  const rail=element('div','ng-rail')
  rail.setAttribute('role','group')
  rail.setAttribute('aria-label','Obras em destaque')
  const copy=element('div','ng-copy')
  copy.setAttribute('aria-live','polite')
  const actions=element('div','ng-actions')
  const details=button('Detalhes',()=>host.details(rows[index].work))
  const play=button('',()=>host.open(rows[index].work),'ng-primary')
  play.dataset.ngDefault=''
  play.dataset.origin='home-play'
  details.dataset.origin='home-details'
  const more=button('Biblioteca',host.library,'ng-more')
  more.dataset.origin='home-library'
  actions.append(play,details)
  const feature=element('article','ng-spotlight')
  feature.append(canvas,copy,actions)
  const recent=element('section','ng-recent')
  const heading=element('div','ng-recent-head')
  const controls=element('div','ng-pages')
  heading.append(element('h2','',rows.some(row=>row.stamp)?'Recentes':'Na biblioteca'),controls,more)
  recent.hidden=!rows.length
  recent.append(heading,rail)
  root.replaceChildren(feature,recent)
  let index=Math.max(0,rows.findIndex(r=>r.work.id===host.selected))
  let page=-1, timer, revision=0
  const size=4
  const drawRail=()=>{
    page=Math.floor(index/size)
    rail.replaceChildren()
    controls.replaceChildren()
    rows.slice(page*size,page*size+size).forEach(({work,title},slot)=>{
      const n=page*size+slot
      const b=button('',()=>select(n),'ng-poster')
      b.onfocus=()=>select(n)
      b.dataset.origin='poster-'+work.id
      b.setAttribute('aria-label',[title,rows[n].kind,rows[n].part].filter(Boolean).join(' · '))
      b.title=title
      const art=element('span','ng-thumb')
      const initial=element('span','',Array.from(title)[0]||'凪')
      initial.lang='ja'
      art.append(initial)
      image(host.cover(work),art,'')
      const meta=element('span','ng-work-info')
      const label=element('b','',title)
      label.lang='ja'
      meta.append(label,element('small','',rows[n].part||rows[n].kind))
      if(rows[n].percent>0){
        const track=element('span','ng-track')
        const bar=element('i','')
        bar.style.width=rows[n].percent+'%'
        track.append(bar)
        meta.append(track)
      }
      b.append(art,meta)
      rail.append(b)
    })
    if(rows.length>size) {
      const pages=Math.ceil(rows.length/size)
      const switchPage=direction=>{
        const dest=((page+direction+pages)%pages)*size
        select(dest)
        rail.children[0].focus({preventScroll:true})
      }
      for(const d of [-1,1]){
        const b=button(d<0?'‹':'›',()=>switchPage(d))
        b.setAttribute('aria-label',d<0?'Obras anteriores':'Próximas obras')
        controls.append(b)
      }
    }
  }
  function select(n,initial=false) {
    if(!initial && n===index)return
    index=n
    const r=rows[n]
    if(!initial)host.select(r.work.id)
    if(page!==Math.floor(index/size))drawRail()
    rail.querySelectorAll('.ng-poster').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index%size)))
    const name=element('h1','ng-title',r.title)
    name.lang='ja'
    name.title=r.title
    copy.replaceChildren(element('div','ng-label',r.kind),name)
    if(r.part) {
      const part=element('div','ng-chapter',r.part)
      part.title=r.part
      copy.append(part)
    }
    const position=element('div','ng-point')
    if(r.percent>0){
      const track=element('span','ng-track')
      const bar=element('i','')
      bar.style.width=r.percent+'%'
      track.append(bar)
      position.append(track)
    }
    position.append(document.createTextNode(r.position))
    copy.append(position)
    play.textContent=r.action
    clearTimeout(timer)
    const ticket=++revision
    canvas.replaceChildren()
    const cover=host.cover(r.work)
    const showJacket=src=>{
      image(src,canvas,'ng-jacket')
      image(src,canvas,'ng-book')
    }
    showJacket(cover)
    if (r.work.path && r.work.fileOnline!==0 && (r.work.kind==='Vídeo'||!cover)) {
      timer=setTimeout(async()=>{
        try {
          const src=await host.artwork(r.work)
          if(ticket!==revision || !src || !root.isConnected)return
          if(r.work.kind==='Vídeo')image(src,canvas,'ng-scene')
          else showJacket(src)
        } catch { /* Keep the jacket or the built-in background when offline. */ }
      },140)
    }
  }
  if(rows.length) select(index,true)
  else {
    const name=element('h1','ng-title','Estude japonês no seu ritmo')
    copy.append(element('div','ng-label','Bem-vindo ao Nagi'),name,
      element('div','ng-chapter','Escolha uma obra ou recupere a sua coleção.'))
    const add=button('Adicionar obra',host.add,'ng-primary')
    add.dataset.ngDefault=''
    actions.replaceChildren(add,button('Recuperar dados',host.restore))
  }
  return ()=>{clearTimeout(timer); revision++}
}

// Same direct destinations as the desktop rail. Native readers stay mounted underneath.
const groups=[
  [['home','Início'],['library','Biblioteca'],['immersion','Imersão'],['discover','Descobrir']],
  [['review','Revisar'],['train','Treinar'],['cards','Cartões'],['progress','Progresso']],
  [['dict','Dicionário'],['tasks','Tarefas'],['settings','Configurações']],
]
const paths={
  home:'M3 10 12 3 21 10V21H15V14H9V21H3Z',
  library:'M3 4V20M8 4V20M13 4V20M17 4L21 20',
  immersion:'M4 20V14M10 20V8M16 20V11M21 20V4',
  discover:'M22 12A10 10 0 1 1 2 12A10 10 0 0 1 22 12M16 8 13.5 13.5 8 16 10.5 10.5Z',
  review:'M5 20H19V3H6Q3 3 3 6V18Q3 16 6 16H19M10 3V11L13 9L16 11V3',
  train:'M3 16V12A9 9 0 0 1 21 12V16M3 14H7V21H4L3 20ZM21 14H17V21H20L21 20Z',
  cards:'M2 7L12 2L22 7L12 12ZM2 12L12 17L22 12M2 17L12 22L22 17',
  progress:'M2 18L9 11L13 15L22 5M15 5H22V12',
  dict:'M12 6Q8 3 2 5V20Q8 18 12 21Q16 18 22 20V5Q16 3 12 6V21',
  tasks:'M2 6L4 8L7 4M2 12L4 14L7 10M2 18L4 20L7 16M11 6H21M11 12H21M11 18H21',
  settings:'M3 6H8M12 6H21M3 12H14M18 12H21M3 18H6M10 18H21M8 4H12V8H8ZM14 10H18V14H14ZM6 16H10V20H6Z',
  search:'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L21 21',
}
function navIcon(key){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path=document.createElementNS(svg.namespaceURI,'path')
  svg.setAttribute('aria-hidden','true')
  svg.setAttribute('viewBox','0 0 24 24')
  path.setAttribute('d',paths[key]||'M5 12H19M13 6L19 12L13 18')
  svg.append(path)
  return svg
}
export function openHub({area,dispatch,extras=[],resume='',review='',onClose}) {
  if(document.querySelector('dialog.ng-hub[open]'))return
  const origin=document.activeElement
  const panel=element('dialog','ng-hub')
  panel.setAttribute('role','dialog')
  panel.setAttribute('aria-label','Menu lateral')
  const body=element('nav','ng-inner')
  panel.append(body)
  const close=()=>{
    if(!panel.open)return
    panel.close()
    panel.remove()
    if(origin?.isConnected)origin.focus({preventScroll:true})
    onClose?.()
  }
  const actions=[['search','Buscar']]
  if(review)actions.push(['quick',review])
  if(resume)actions.push(['resume',resume])
  const heading=element('div','ng-line')
  const dismiss=button('×',close)
  dismiss.setAttribute('aria-label','Fechar menu')
  heading.append(element('strong','','Nagi'),dismiss)
  body.append(heading)
  for(const entries of [...groups,actions,extras]){
    if(!entries.length)continue
    const list=element('div','ng-tiles')
    for(const [key,label] of entries){
      const b=button(label,()=>{close();dispatch(key)})
      b.dataset.dest=key
      b.prepend(navIcon(key))
      if(area===key)b.setAttribute('aria-current','page')
      list.append(b)
    }
    body.append(list)
  }
  const active=body.querySelector('[aria-current]')||body.querySelector('[data-dest]')
  active.autofocus=true
  panel.oncancel=e=>{e.preventDefault();close()}
  panel.onclick=e=>{if(e.target===panel)close()}
  document.body.append(panel)
  panel.showModal()
  return close
}
