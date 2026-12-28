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
  actions.append(play,details,more)
  root.replaceChildren(canvas,rail,copy,actions)
  let index=Math.max(0,rows.findIndex(r=>r.work.id===host.selected))
  let page=-1, timer, revision=0
  const size=4
  const drawRail=()=>{
    page=Math.floor(index/size)
    rail.replaceChildren()
    rows.slice(page*size,page*size+size).forEach(({work,title},slot)=>{
      const n=page*size+slot
      const b=button('',()=>select(n),'ng-poster')
      b.onfocus=()=>select(n)
      b.dataset.origin='poster-'+work.id
      b.setAttribute('aria-label',[title,rows[n].kind,rows[n].part].filter(Boolean).join(' · '))
      b.title=title
      const initial=element('span','',Array.from(title)[0]||'凪')
      initial.lang='ja'
      b.append(initial)
      image(host.cover(work),b,'')
      rail.append(b)
    })
    if(rows.length>size) {
      const pages=Math.ceil(rows.length/size)
      const switchPage=direction=>{
        const dest=((page+direction+pages)%pages)*size
        select(dest)
        rail.children[0].focus({preventScroll:true})
      }
      const controls=element('div','ng-pages')
      for(const d of [-1,1]){
        const b=button(d<0?'‹':'›',()=>switchPage(d))
        b.setAttribute('aria-label',d<0?'Obras anteriores':'Próximas obras')
        controls.append(b)
      }
      rail.append(controls)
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
    if(r.part)copy.append(element('div','ng-chapter',r.part))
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
      if(r.work.kind!=='Vídeo')image(src,canvas,'ng-book')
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

const areas=[['home','Início','凪'],['library','Biblioteca','本'],['discover','Descobrir','探'],['immersion','Imersão','旅'],['study','Estudar','学']]
const study=[['review','Revisar','復'],['train','Treinar','聴'],['cards','Cartões','札'],['dict','Dicionários','辞'],['progress','Progresso','進']]

export function openHub({area,dispatch,extras=[],resume='',review='',onClose}) {
  if(document.querySelector('dialog.ng-hub[open]'))return
  const origin=document.activeElement
  const panel=element('dialog','ng-hub')
  panel.setAttribute('role','dialog')
  panel.setAttribute('aria-label','Central Nagi')
  const body=element('div','ng-inner')
  panel.append(body)
  document.body.append(panel)
  let sub=false
  function close(){
    if(!panel.open)return
    panel.close()
    panel.remove()
    if(origin?.isConnected)origin.focus({preventScroll:true})
    onClose?.()
  }
  const choose=key=>{
    if(key==='study')return draw(true)
    close()
    dispatch(key)
  }
  function draw(nested){
    sub=nested
    panel.classList.toggle('ng-study-menu',nested)
    const header=element('div','ng-line')
    header.append(element('h2','',nested?'Estudar':'Central Nagi'),button(nested?'Voltar':'Fechar',back))
    const grid=element('div','ng-tiles')
    const current=!nested && study.some(([id])=>area===id)?'study':area
    for(const [key,label,symbol] of nested?study:areas) {
      const b=button(label,()=>choose(key),'ng-tile')
      const glyph=element('span','ng-symbol',symbol)
      glyph.lang='ja'
      glyph.setAttribute('aria-hidden','true')
      b.prepend(glyph)
      b.dataset.dest=key
      if(current===key)b.setAttribute('aria-current','page')
      grid.append(b)
    }
    const tools=element('div','ng-actions')
    const quick=element('div','ng-actions')
    function action(element,key,label) {
      const b=button(label,()=>choose(key))
      b.dataset.dest=key
      element.append(b)
    }
    if(!nested)for (const [key,label] of [['search','Buscar'],['tasks','Tarefas'],['settings','Ajustes'],...extras]) action(tools,key,label)
    if(resume)action(quick,'resume',resume)
    if(review)action(quick,'quick',review)
    if(nested && quick.childElementCount) {
      quick.classList.add('ng-practice-choices')
      if(review)quick.prepend(quick.querySelector('[data-dest="quick"]'))
      body.replaceChildren(header,quick,grid)
    } else body.replaceChildren(header,grid,tools,quick)
    const target=grid.querySelector('[aria-current]')||(nested && quick.firstElementChild)||grid.firstElementChild
    if(panel.open)target.focus({preventScroll:true})
    else target.autofocus=true
  }
  function back(){ if(sub){draw(false);body.querySelector('[data-dest=study]').focus()}else close() }
  draw(false)
  panel.oncancel=e=>{e.preventDefault();back()}
  panel.onclick=e=>{if(e.target===panel)close()}
  panel.showModal()
  return close
}
