import { recommend, currentPage, itemId, shelfWidth } from './catalogWindow.js'
import { visualFacts, genreName, glyph } from './dossierView.js'
import { offline, identify } from './dossier.js'

const feedKey = 'nagi-discover-v1',
  listKey = 'nagi-watchlist-v1'
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  )
const video = (w) => ['Vídeo', 'Anime', 'Filme', 'Série'].includes(w.kind)
// Japanese and Latin filename conventions. A volume range never matches a chapter.
const comic = item => item.kind === 'Mangá' || item.format === 'MANGA'
const partName = unit => unit === 'chapter' ? 'Capítulo' : 'Volume'
const comicUnit = item => item.mangaUnit === 'chapter' ? 'chapter' : 'volume'
const transferLabel = (item,n,season) => comic(item)
  ? n ? partName(comicUnit(item))+' '+n : 'Coleção'
  : [season ? 'T'+season : '', n?'Ep. '+n:'Temporada completa'].filter(Boolean).join(' · ')
export function mangaNumbers(name) {
  const text=String(name).normalize('NFKC').replace(/_/g,' ')
  const numbers={}
  for (const [unit,pattern] of [
    ['volume',/(?:第\s*)?(\d{1,5})\s*巻?\s*(?:[-~〜–—至]\s*(?:第\s*)?(\d{1,5})\s*)?巻|(?:^|[^a-z])v(?:ol(?:ume)?s?)?\.?\s*(\d{1,5})(?:\s*[-~〜–—]\s*v?(\d{1,5}))?(?!\d)/i],
    ['chapter',/(?:第\s*)?(\d{1,5})\s*[話章]?\s*(?:[-~〜–—至]\s*(?:第\s*)?(\d{1,5})\s*)?[話章]|(?:^|[^a-z])(?:ch(?:apter)?s?|cap(?:ítulo)?s?|c)\.?\s*(\d{1,5})(?:\s*[-~〜–—]\s*c?(\d{1,5}))?(?!\d)/i]
  ]) {
    const m=text.match(pattern)
    if(!m)continue
    const first=Number(m[1]||m[3]), last=Number(m[2]||m[4]||first)
    if(first && last>=first)numbers[unit]=[first,last]
  }
  return numbers
}
export function mangaFile(name, unit, selected) {
  const ranges=mangaNumbers(name)
  const found=ranges.chapter?'chapter':ranges.volume?'volume':unit
  const [start,end]=ranges[found]||[]
  // An archive containing several parts must not be relabelled as one part.
  if(start!==end || (selected && (found!==unit || (start && start!==selected))))return null
  const number=start||selected
  return number ? {unit:found,number} : null
}
function mangaRank(title, unit, n) {
  const ranges=mangaNumbers(title)
  const [first,last]=ranges[unit]||[]
  const batch=Object.values(ranges).some(([a,b])=>a!==b) || /\b(?:batch|complete)\b|全\s*\d*\s*[巻話章]/i.test(title)
  const rank=!n ? batch?2:0 : first<=n && last>=n ? batch?1:2 : 0
  return {rank,batch}
}
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
// Older releases handed downloads to another app. Keep those pending imports accessible.
const queueKey = 'nagi-pending-video-v1'
const transferId = (item, ep, season) => JSON.stringify([item.key || item.title, comic(item)?comicUnit(item):season || 0, ep || 0])
function pending() {
  const list = read(queueKey, [])
  return Array.isArray(list) ? list.filter((row) => row?.item?.title && row.id) : []
}
function remember(item, ep, season, release) {
  const id = transferId(item, ep, season)
  const list = pending().filter((row) => row.id !== id)
  if (release) list.unshift({ id, item, ep, season, release })
  try {
    localStorage.setItem(queueKey, JSON.stringify(list.slice(0, 64)))
  } catch {
    return false
  }
  window.dispatchEvent(new Event('nagi-list'))
  return true
}
export function finishTransfer(item, ep, season) {
  return remember(item, ep, season, null)
}
function shortcuts(root, api) {
  const list = pending()
  const panel = root.querySelector('.hub-pending')
  if (!list.length) return
  panel.innerHTML =
    '<details><summary>Importar downloads · ' +
    list.length +
    '</summary>' +
    list
      .map(
        ({ item, ep, season, release }, i) =>
          '<div class="hub-waiting">' +
          '<button type="button" data-resume="' +
          i +
          '"><b>' +
          esc(
            [item.title,transferLabel(item,ep,season)]
              .filter(Boolean)
              .join(' · '),
          ) +
          '</b>' +
          '<small>' +
          esc(release) +
          '</small></button><button type="button" data-forget="' +
          i +
          '" aria-label="Remover atalho de ' +
          esc(item.title) +
          '">×</button></div>',
      )
      .join('') +
    '</details>'
  panel.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    const row = list[b.dataset.resume ?? b.dataset.forget]
    if (!row) return
    if (b.hasAttribute('data-forget')) finishTransfer(row.item, row.ep, row.season)
    else downloads(row.item, api, row.ep, row.season, row.release)
  }
}
export function savedWorks() {
  const list = read(listKey, [])
  return Array.isArray(list) ? list.filter((x) => x?.key && x.title) : []
}
const clock = (stamp) =>
  new Date(stamp * 1000).toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
export function seasonAt(ms) {
  const d = new Date(ms + 9 * 3600000)
  return (
    ['Inverno', 'Primavera', 'Verão', 'Outono'][Math.floor(d.getUTCMonth() / 3)] +
    ' ' +
    d.getUTCFullYear()
  )
}
function normalize(m) {
  if (!m || m.isAdult !== false || !m.id || !(m.title?.native || m.title?.romaji)) return null
  const start = m.startDate || {}
  return {
    provider: 'AniList',
    key: 'anilist:' + m.id,
    mal: m.idMal,
    kind: m.type === 'MANGA' ? 'Mangá' : 'Anime',
    title: m.title.native || m.title.romaji,
    alt: m.title.romaji,
    english: m.title.english,
    banner: m.bannerImage,
    cover: m.coverImage?.large,
    genres: m.genres,
    themes: (m.tags || []).filter(t => t.rank >= 75 && !t.isMediaSpoiler && !t.isGeneralSpoiler)
      .slice(0, 4).map(t => t.name).join(' · '),
    studios: m.studios?.nodes,
    format: m.format,
    status: m.status,
    year: start.year,
    start: start.year
      ? [start.year, ...(start.month ? [start.month, start.day].filter(Boolean) : [])]
          .map((n) => String(n).padStart(2, '0'))
          .join('-')
      : '',
    duration: m.duration,
    total: m.episodes || m.volumes,
    chapters: m.chapters,
    score: m.averageScore ? m.averageScore / 10 : undefined,
    synopsis: m.description
      ?.replace(/<[^>]+>/g, '')
      .trim()
      .slice(0, 3600),
  }
}
export function sections(data, ms = Date.now()) {
  const recent = [],
    seen = new Set()
  for (const r of data?.releases?.airingSchedules || []) {
    if (!r?.episode || !r.airingAt || r.airingAt > ms / 1000 || r.media?.countryOfOrigin !== 'JP')
      continue
    const item = normalize(r.media)
    if (!item || seen.has(item.key + ':' + r.episode)) continue
    seen.add(item.key + ':' + r.episode)
    recent.push({ ...item, episode: r.episode, airingAt: r.airingAt })
  }
  return {
    season: (data?.season?.media || []).map(normalize).filter(Boolean),
    manga: (data?.manga?.media || []).map(normalize).filter(Boolean),
    recent: recent.sort((a, b) => b.airingAt - a.airingAt).slice(0, 20),
  }
}
const art = (api, src, cls = '', eager = false) => {
  const url = src && api.cover(src)
  return url
    ? '<img class="' +
        cls +
        '" loading="' +
        (eager ? 'eager' : 'lazy') +
        '" referrerpolicy="no-referrer" alt="" src="' +
        esc(url) +
        '">'
    : ''
}
const facts = (w) =>
  visualFacts(offline({ kind: w.kind, title: w.title, metadata: JSON.stringify(w) }), video(w))
const more = (id, label, cls = '') =>
  '<button type="button" data-hub="' + id + '" class="' + cls + '">' + label + '</button>'
function backdrop(w, api, buttons) {
  const sub = w.alt !== w.title ? w.alt : w.english
  return (
    '<div class="hub-feature">' +
    art(api, w.banner || w.cover, 'hub-bg', true) +
    '<div class="hub-poster">' +
    (art(api, w.cover, '', true) || esc(w.kind)) +
    '</div><div class="hub-copy">' +
    '<small>' +
    esc([w.kind, w.format, w.episode ? 'Episódio ' + w.episode : ''].filter(Boolean).join(' · ')) +
    '</small>' +
    '<h2 lang="ja">' +
    esc(w.title) +
    '</h2>' +
    (sub && sub !== w.title ? '<p>' + esc(sub) + '</p>' : '') +
    '<div class="stream-meta">' +
    facts(w) +
    '</div><div class="hub-actions">' +
    buttons +
    '</div></div></div>'
  )
}
function row(title, items, api, itemsById, landscape = false, category='', offset=0) {
  if (!items.length) return ''
  return (
    '<section class="hub-band" data-band="'+category+'"><div class="hub-row-title"><h2>' +
    glyph(({saved:'bookmark',season:'date',recent:'clock',manga:'trend',recommended:'star'})[category])+
    esc(title) +
    '</h2><div>' +
    more('prev', glyph('left'), 'hub-skip') +
    more('next', glyph('right'), 'hub-skip') +
    '</div></div>' +
    '<div class="hub-strip' +
    (landscape ? ' wide' : '') +
    '">' +
    items
      .map((item, rank) => {
        const i = itemsById.push(item) - 1
        const subtitle = item.episode
          ? 'Ep. ' + item.episode + (item.airingAt ? ' · ' + clock(item.airingAt) : '')
          : [item.year, genreName(item.genres?.[0]) || item.kind].filter(Boolean).join(' · ')
        return (
          '<div class="hub-slot"><button type="button" class="hub-tile" data-card="' +
          i +
          '" title="' +
          esc(item.title) +
          '"><span data-monogram="'+esc(Array.from(item.title||'')[0])+'">' +
          art(api, landscape ? item.banner || item.cover : item.cover) +
          (category==='manga' && rank+offset<3 ? '<i class="hub-rank">#'+(rank+1)+'</i>':'')+
          (item.episode
            ? '<em>EP ' + esc(item.episode) + '</em>'
            : item.score
              ? '<em>★ ' + esc(item.score) + '</em>'
              : '') +
          '</span><b lang="ja">' +
          esc(item.title) +
          '</b><small>' +
          esc(subtitle) +
          '</small></button><button type="button" data-quick="'+i+'" class="hub-quick" aria-label="Ver depois · '+esc(item.title)+'">'+glyph('bookmark')+'</button></div>'
        )
      })
      .join('') +
    '</div></section>'
  )
}
const quarters=['WINTER','SPRING','SUMMER','FALL']
const months=['Inverno','Primavera','Verão','Outono']
export function periodAt(ms=Date.now()){
  const d=new Date(ms+9*3600000)
  return d.getUTCFullYear()*4+Math.floor(d.getUTCMonth()/3)
}
export function seasonQuery(period,page=1){
  return {year:Math.floor(period/4),season:quarters[period%4],page}
}
export function taste(works,sessions){
  const seen=new Set(sessions.filter(x=>!x.manual||x.seconds>0).map(x=>x.work))
  const weights=new Map(), keys=new Set()
  for(const w of works){
    if(!seen.has(w.id))continue
    const {key,base}=identify(w)
    if(key&&keys.has(key))continue
    if(key)keys.add(key)
    const tags=Array.isArray(base.genres)?base.genres:String(base.genres||'').split(/[,·|]/)
    for(const g of tags.map(s=>String(s?.name||s).trim()).filter(Boolean))weights.set(g,(weights.get(g)||0)+1)
  }
  return {weights,keys}
}
function seasonControls(period,today){
  const {year}=seasonQuery(period),last=Math.floor(today/4)+2
  return '<div class="hub-period"><button type="button" data-hub="prevSeason" aria-label="Estação anterior" '+(period===1917*4?'disabled':'')+'>'+glyph('left')+'</button>'+
    '<div class="hub-quarters" role="group" aria-label="Temporadas do ano">'+months.map((m,i)=>'<button type="button" data-quarter="'+i+'" aria-pressed="'+(i===period%4)+'">'+m+'</button>').join('')+'</div>'+
    '<select aria-label="Estação do anime">'+months.map((m,i)=>'<option value="'+i+'" '+(i===period%4?'selected':'')+'>'+m+'</option>').join('')+'</select>'+
    '<select aria-label="Ano do anime">'+Array.from({length:last-1916},(_,i)=>'<option '+(last-i===year?'selected':'')+'>'+(last-i)+'</option>').join('')+'</select>'+
    '<button type="button" data-hub="nextSeason" aria-label="Próxima estação" '+(period===last*4+3?'disabled':'')+'>'+glyph('right')+'</button>'+
    (period!==today?more('today','Atual'):'')+'</div>'
}
export function mountDiscover(root, api) {
  const today=periodAt(), profile=api.profile?.() || taste([],[])
  let period=today, serial=0
  try {
    const last=Number(sessionStorage.getItem(feedKey+'-period'))
    if(Number.isInteger(last)&&last>=1917*4&&last<=Math.floor(today/4)*4+11)period=last
  }catch{}
  const keyFor=()=>period===today?feedKey:feedKey+':'+period
  function stored(){
    const c=read(keyFor(),null)
    return Array.isArray(c?.rows?.season)&&(c.period??periodAt(c.at))===period?c:null
  }
  const cursorKey=feedKey+'-selection'
  const labels={season:'Temporadas',recent:'Episódios',manga:'Mangás',recommended:'Para você',saved:'Ver depois'}
  const icons={season:'film',recent:'clock',manga:'book',recommended:'star',saved:'bookmark'}
  const cursors=new Map()
  let category='season'
  try{
    const saved=JSON.parse(sessionStorage.getItem(cursorKey))
    if (saved && Object.prototype.hasOwnProperty.call(labels,saved.category) && saved.period===period) {
      category=saved.category
      if(typeof saved.genre==='string' && typeof saved.id==='string') {
        cursors.set(category,{genre:saved.genre,id:saved.id,at:0})
      }
    }
  }catch{}
  let alive=true, loading=false, error=false, cache=stored()
  let width=root.clientWidth||window.innerWidth
  const size=()=>shelfWidth(width,category==='recent')
  function remember(cursor){
    cursors.set(category,cursor)
    try{
      sessionStorage.setItem(cursorKey,JSON.stringify({
        period,category,genre:cursor.genre,id:cursor.id
      }))
    }catch{}
  }
  function draw(destination){
    if(!alive)return
    const saved=savedWorks()
    const rows={season:[],recent:[],manga:[],...cache?.rows}
    const recommended=recommend(rows,saved,profile)
    const pool={season:rows.season,recent:rows.recent,manga:rows.manga,recommended,saved}[category]
    const genres=[...new Set(pool.flatMap(w=>w.genres||[]))].sort((x,y)=>
      String(genreName(x)).localeCompare(String(genreName(y)),'pt-BR'))
    const cursor=cursors.get(category)||{id:'',at:0,genre:''}
    if((cache||category==='saved')&&!genres.includes(cursor.genre))cursor.genre=''
    const picks=cursor.genre?pool.filter(w=>w.genres?.includes(cursor.genre)):pool
    const view=currentPage(picks,cursor,size())
    const items=[]
    const current=picks[view.at]
    if(current || cache || category==='saved') {
      cursor.at=view.at
      cursor.id=itemId(current)
      remember(cursor)
    }
    const title={
      season:months[period%4]+' '+Math.floor(period/4),
      recent:'Últimos episódios exibidos',
      manga:'Mangás em alta',
      recommended:profile.weights.size?'Pelos gêneros do seu histórico':'Pela sua lista Ver depois',
      saved:'Ver depois',
    }[category]
    const previous=root.contains(document.activeElement)?document.activeElement:null
    const previousKey=previous?.dataset
    const pendingOpen=root.querySelector('.hub-pending details')?.open
    const nav=Object.keys(labels).map(k=>
      '<button type="button" data-filter="'+k+'" aria-pressed="'+(category===k)+'">'+glyph(icons[k])+labels[k]+
        (k==='saved'&&saved.length?' <small>'+saved.length+'</small>':'')+'</button>').join('')
    const filter=genres.length?'<select aria-label="Filtrar por gênero"><option value="">Todos os gêneros</option>'+
      genres.map(g=>'<option value="'+esc(g)+'" '+(cursor.genre===g?'selected':'')+'>'+esc(genreName(g))+'</option>').join('')+'</select>':''
    const note=error ? cache?'Sem conexão · Dados de '+clock(cache.at/1000):'O AniList não respondeu. Tente novamente ou use a pesquisa.'
      : loading?'Consultando AniList…':cache?'AniList · '+clock(cache.at/1000):''
    const empty=category==='saved'?'Marque uma capa para guardar a obra aqui.':
      category==='recommended'&&(profile.weights.size||saved.length)?'Nenhuma sugestão nova entre estas obras. Experimente outra temporada.':
      category==='recommended'?'Assista a uma obra ou marque títulos em Ver depois para receber sugestões.':
      'Nenhum título para este filtro.'
    const canLoad=category==='season'&&cache?.more&&!loading
    const stamp='<div class="hub-stamp" role="status"><span>'+esc(category==='saved'?'Salvo neste aparelho':note)+'</span>'+
      (loading||category==='saved'?'':more('refresh',glyph('refresh')+'Atualizar'))+'</div>'
    root.innerHTML='<div class="hub-filters"><nav aria-label="Seções de descoberta">'+nav+'</nav></div>'+
      (category==='season'||filter?'<div class="hub-facets">'+(category==='season'?seasonControls(period,today):'')+
        (filter?'<div class="hub-genre">'+filter+(cursor.genre?more('clearGenre','Limpar'):'')+'</div>':'')+'</div>':'')+
      (current ? '<div class="hub-focus"></div>'+
        row(title,view.items,api,items,category==='recent',category,view.start) :
        loading && category!=='saved' ? '<div class="hub-skeleton" aria-hidden="true"></div>' :
        '<div class="hub-empty">'+glyph(icons[category])+empty+'</div>')+
      (canLoad ? more('more','Mais animes','hub-load') : '')+
      '<div class="hub-pending"></div>'+stamp
    shortcuts(root, api)
    if(pendingOpen && root.querySelector('.hub-pending details'))root.querySelector('.hub-pending details').open=true
    const find=sel=>root.querySelector(sel)
    const tiles=[...root.querySelectorAll('.hub-tile')]
    const activeTile=()=>tiles[cursor.at-view.start]
    const show=item=>{
      const trigger=document.activeElement
      showTitle(item,api)
      const modal=document.querySelector('dialog.stream-dialog[open]')
      modal?.addEventListener('close',()=>{
        if(alive&&!trigger?.isConnected&&!document.querySelector('dialog[open]')) {
          (root.querySelector('.hub-tile[aria-current=true]')||root.querySelector('[data-filter][aria-pressed=true]'))?.focus({preventScroll:true})
        }
      },{once:true})
    }
    function pick(n){
      const item=picks[n]
      if(!item)return
      cursor.at=n
      cursor.id=itemId(item)
      remember(cursor)
      for(const tile of tiles)tile.setAttribute('aria-current',String(tile===activeTile()))
      const local=(item.episode && api.match?.(item,item.episode,item.seasonNumber)) || api.match?.(item)
      find('.hub-focus').innerHTML=backdrop(item,api,
        (local ? more('library','Abrir na biblioteca','main'):'')+
        more('open','Ver obra'+glyph('right'),local?'':'main')+
        more('watch',saved.some(w=>w.key===item.key) ? glyph('check')+' Na lista' : glyph('plus')+' Ver depois'))
      const main=find('.hub-actions .main')
      main.setAttribute('data-ng-default','')
      main.dataset.origin='discover-main'
      if(local)find('[data-hub=open]').dataset.origin='discover-info'
      find('[data-hub=open]').onclick=()=>show(item)
      if(local)find('[data-hub=library]').onclick=()=>api.open(local)
      find('[data-hub=watch]').onclick=()=>toggle(item,null,find('.hub-stamp span'))
      find('.hub-focus').onkeydown=e=>{
        if(e.key==='ArrowDown'&&!e.altKey&&!e.ctrlKey){
          e.preventDefault()
          activeTile()?.focus()
        }
      }
    }
    function jump(n){
      if(n<0||n>=picks.length)return
      if(n>=view.start && n<view.end){
        pick(n)
        activeTile()?.focus()
      }else{
        remember({...cursor,id:itemId(picks[n]),at:n})
        draw('tile')
      }
    }
    if(current){
      pick(view.at)
      const strip=find('.hub-strip')
      strip.style.setProperty('--shelf-count',String(size()))
      const prev=find('[data-hub=prev]'), next=find('[data-hub=next]')
      prev.setAttribute('aria-label','Página anterior')
      next.setAttribute('aria-label','Próxima página')
      prev.disabled=!view.start
      next.disabled=view.end===picks.length
      prev.onclick=()=>jump(view.start-size())
      next.onclick=()=>jump(view.end)
      const counter=document.createElement('span')
      counter.className='hub-count'
      counter.textContent=picks.length===1?'1 obra':(view.start+1)+'–'+view.end+' de '+picks.length
      if(view.pages===1){prev.hidden=true;next.hidden=true}
      next.before(counter)
      tiles.forEach((b,i)=>{
        const n=view.start+i
        const item=items[i]
        b.dataset.origin='discover-'+itemId(item)
        const select=()=>{if(n!==cursor.at)pick(n)}
        b.onfocus=select
        b.onpointerenter=e=>{if(e.pointerType==='mouse'&&!find('.hub-focus').contains(document.activeElement)&&!root.querySelector('.hub-tile:focus-visible'))select()}
        b.onclick=()=>{select();show(item)}
        b.onkeydown=e=>{
          if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return
          const moves={ArrowLeft:n-1,ArrowRight:n+1,Home:0,End:picks.length-1,PageDown:view.end,PageUp:Math.max(0,view.start-size())}
          if(e.key==='ArrowUp'){
            e.preventDefault()
            find('.hub-actions .main')?.focus()
          }else if(Object.prototype.hasOwnProperty.call(moves,e.key)){
            e.preventDefault()
            jump(moves[e.key])
          }
        }
        const mark=b.nextElementSibling
        const checked=saved.some(w=>w.key===item.key)
        mark.setAttribute('aria-pressed',String(checked))
        mark.title=checked?'Remover de Ver depois':'Ver depois'
        mark.onclick=()=>{
          if(category!=='saved')select()
          toggle(item,null,find('.hub-stamp span'))
        }
      })
    }
    for(const button of root.querySelectorAll('[data-filter]'))button.onclick=()=>{
      category=button.dataset.filter
      draw('category')
    }
    const select=find('.hub-genre select')
    const clearGenre=find('[data-hub=clearGenre]')
    if(clearGenre)clearGenre.onclick=()=>{remember({at:0,id:'',genre:''});draw('genre')}
    if(select)select.onchange=()=>{
      remember({at:0,id:'',genre:select.value})
      draw('genre')
    }
    for(const button of root.querySelectorAll('[data-quarter]'))button.onclick=()=>navigate(period-period%4+Number(button.dataset.quarter))
    for(const field of root.querySelectorAll('.hub-period select'))field.onchange=()=>{
      const [quarter,year]=root.querySelectorAll('.hub-period select')
      navigate(+year.value*4+Number(quarter.value))
    }
    const controls={prevSeason:()=>navigate(period-1),nextSeason:()=>navigate(period+1),today:()=>navigate(today),
      more:()=>refresh(true),refresh:()=>refresh()}
    for(const [key, fn] of Object.entries(controls)){
      const button=find('[data-hub="'+key+'"]')
      if(button)button.onclick=fn
    }
    let target
    if(destination==='tile')target=activeTile()
    else if(destination==='genre')target=select
    else if(destination==='category'||previousKey?.filter)target=find('[data-filter][aria-pressed=true]')
    else if(previousKey?.card!==undefined)target=activeTile()
    else if(previousKey?.quick!==undefined)target=activeTile()?.nextElementSibling
    else if(previousKey?.hub)target=[...root.querySelectorAll('[data-hub]')].find(el=>el.dataset.hub===previousKey.hub)
    else if(previousKey?.quarter!==undefined)target=find('[data-quarter][aria-pressed=true]')
    else if(previous?.tagName==='SELECT')target=[...root.querySelectorAll('select')].find(el=>el.getAttribute('aria-label')===previous.getAttribute('aria-label'))
    if(destination==='tile'||previous||destination==='genre'||destination==='category')(target||find('[data-filter][aria-pressed=true]'))?.focus({preventScroll:destination!=='tile'})
  }

  function navigate(to){
    if(to===period)return
    serial++
    period=to
    try{sessionStorage.setItem(feedKey+'-period',String(period))}catch{}
    cursors.delete('season')
    loading=error=false
    cache=stored()
    loadPeriod()
  }
  async function refresh(append=false) {
    if(loading)return
    const ticket=++serial,page=append?(cache?.page||1)+1:1
    loading=true
    error=false
    draw()
    try{
      if(!api.online())throw Error()
      const data=await api.request('feed',seasonQuery(period,page))
      if(!alive||ticket!==serial)return
      if(!Array.isArray(data?.season?.media))throw Error()
      const at=Date.now(),rows=sections(data,at)
      if(append){
        const found=new Set(cache.rows.season.map(w=>w.key))
        const added=rows.season.filter(w=>{
          if(found.has(w.key))return false
          found.add(w.key)
          return true
        })
        rows.season=[...cache.rows.season,...added]
        if(!data.manga)rows.manga=cache.rows.manga||[]
        if(!data.releases)rows.recent=cache.rows.recent||[]
        const cursor=cursors.get('season')
        const first=added.find(w=>!cursor?.genre || w.genres?.includes(cursor.genre))
        if(first && category==='season')remember({...cursor,id:itemId(first)})
      }
      cache={period,page,at,rows,more:page<200&&!!data.season.pageInfo?.hasNextPage}
      try{
        const key=keyFor()
        if(key!==feedKey){
          const recent=[key,...read(feedKey+'-keys',[]).filter(k=>k!==key&&/^nagi-discover-v1:\d+$/.test(k))]
          recent.slice(6).forEach(k=>localStorage.removeItem(k))
          localStorage.setItem(feedKey+'-keys',JSON.stringify(recent.slice(0,6)))
        }
        localStorage.setItem(key,JSON.stringify(cache))
      }catch{}
    }catch{
      if(ticket===serial)error=true
    }finally{
      if(ticket===serial){
        loading=false
        draw()
      }
    }
  }
  function loadPeriod(){
    if(!cache||Date.now()-cache.at>30*60000)void refresh()
    else draw()
  }
  loadPeriod()
  const observer = typeof ResizeObserver==='function' ? new ResizeObserver(()=>{
    if(!alive || !root.clientWidth)return
    const old=size()
    width=root.clientWidth
    if(old!==size())draw()
  }) : null
  observer?.observe(root)
  const changed = () => draw()
  window.addEventListener('nagi-list', changed)
  return () => {
    alive = false
    observer?.disconnect()
    window.removeEventListener('nagi-list', changed)
  }
}
function toggle(item, changed, note) {
  const list = savedWorks()
  const next = list.some((w) => w.key === item.key)
    ? list.filter((w) => w.key !== item.key)
    : [item, ...list]
  try {
    localStorage.setItem(listKey, JSON.stringify(next))
  } catch {
    note.textContent = 'Não foi possível salvar a lista neste aparelho.'
    return
  }
  window.dispatchEvent(new Event('nagi-list'))
  changed?.()
}
function dialog(label) {
  const d = document.createElement('dialog')
  d.className = 'stream-dialog'
  d.setAttribute('role', 'dialog')
  d.setAttribute('aria-label', label)
  document.body.append(d)
  d.onclose = () => d.remove()
  d.showModal()
  return d
}
export function showTitle(item, api, changed) {
  const d = dialog(item.title)
  const total = Math.min(99999, Math.max(0, Math.floor(Number(item.total || item.episodes) || 0)))
  const pageSize = 12
  let offset = Math.floor((Math.min(total, item.episode || 1) - 1) / pageSize) * pageSize
  function episodePicker() {
    if (!video(item) || total < 2) return ''
    const controls =
      total <= pageSize
        ? ''
        : '<span class="hub-range">' +
          '<button aria-label="Episódios anteriores" data-hub="earlier"' +
          (offset === 0 ? ' disabled' : '') +
          '>‹</button>' +
          '<label><input aria-label="Ir ao episódio" type="number" min="1" max="' +
          total +
          '" value="' +
          (offset + 1) +
          '"> de ' +
          total +
          '</label>' +
          '<button aria-label="Próximos episódios" data-hub="later"' +
          (offset + pageSize >= total ? ' disabled' : '') +
          '>›</button></span>'
    return (
      '<section class="hub-numbers"><h3>Buscar por episódio</h3>' +
      controls +
      '<div>' +
      Array.from({ length: Math.min(pageSize, total - offset) }, (_, i) => {
        const n = offset + i + 1
        return '<button data-ep="' + n + '" aria-label="Buscar episódio ' + n + '">' + n + '</button>'
      }).join('') +
      '</div></section>'
    )
  }
  const draw = () => {
    const saved = savedWorks().some((w) => w.key === item.key)
    const local = (item.episode && api.match?.(item,item.episode,item.seasonNumber)) || api.match?.(item)
    const ep = item.episode || 1
    d.innerHTML =
      '<div class="hub-detail">' +
      more('close', '×', 'hub-close') +
      backdrop(
        item,
        api,
        (local ? more('library', 'Abrir na biblioteca', 'main') : '') +
          (video(item)
            ? more('one', '↓ Episódio ' + esc(ep), local ? '' : 'main') +
              more('all', 'Temporada completa')
            : comic(item) ? more('manga',glyph('down')+' Baixar mangá', local ? '' : 'main') : '') +
          more('save', saved ? '✓ Na lista' : '＋ Ver depois'),
      ) +
      '<div class="hub-inset"><div class="hub-stamp"><span>' +
      esc(
        [
          item.provider,
          item.chapters ? item.chapters + ' capítulos' : '',
          item.airingAt ? 'Exibição · ' + clock(item.airingAt) : '',
          item.difficulty ? 'Nível ' + item.difficulty : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ) +
      '</span></div>' +
      (item.synopsis
        ? item.synopsis.length<=180 ? '<p class="hub-intro">'+esc(item.synopsis)+'</p>'
          : '<details class="hub-synopsis"><summary><span>'+esc(item.synopsis.slice(0,176))+'…</span>Sinopse</summary><p>' + esc(item.synopsis) + '</p></details>'
        : '') +
      episodePicker() +
      '</div></div>'
    d.querySelector('.hub-close').setAttribute('aria-label', 'Fechar')
    const jump = d.querySelector('.hub-range input')
    if (jump)
      jump.onchange = () => {
        if (!jump.value || !jump.checkValidity()) return
        const n = Number(jump.value)
        offset = Math.floor((n - 1) / pageSize) * pageSize
        draw()
        d.querySelector('[data-ep="' + n + '"]')?.focus()
      }
    d.onclick = (e) => {
      const b = e.target.closest('button')
      if (!b) return
      const k = b.dataset.hub
      if (k === 'earlier' || k === 'later') {
        offset += k === 'later' ? pageSize : -pageSize
        draw()
        d.querySelector('[data-ep]')?.focus()
        return
      }
      if (k === 'close') d.close()
      if (k === 'library') {
        d.close()
        api.open(local)
      }
      if (k === 'save')
        toggle(
          item,
          () => {
            draw()
            d.querySelector('[data-hub=save]').focus({preventScroll:true})
            changed?.()
          },
          d.querySelector('.hub-stamp span'),
        )
      if (k === 'manga') downloads(item,api,1)
      if (k === 'one' || k === 'all' || b.dataset.ep) {
        const n = k === 'all' ? 0 : Number(b.dataset.ep) || ep
        downloads(item, api, n, item.seasonNumber || 0)
      }
    }
  }
  draw()
}

export function releases(xml, n, season, unit = '') {
  if (/<!DOCTYPE/i.test(xml)) throw Error()
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (!doc.querySelector('rss channel') || doc.querySelector('parsererror')) throw Error()
  return [...doc.querySelectorAll('item')]
    .map((item) => {
      const get = (k) => item.getElementsByTagNameNS('*', k)[0]?.textContent?.trim() || ''
      const hash = get('infoHash'),
        title = get('title')
      const group = title.replace(/\[(?:[^\]]*?(?:p|bit|aac|hevc|x26[45])\b[^\]]*|[a-f0-9]{8})\]/gi, '')
      const match = group.match(/\bS(\d+)E(\d+)\b/i)
      const no = Number(
        match?.[2] || group.match(/(?:\s-\s|第|\bep?\.?\s*)(\d{1,4})(?=話|\b|v\d)/i)?.[1],
      )
      const batch =
        /(?:\bbatch\b|\bcomplete\b|全\s*\d+\s*話|\b\d{1,4}[-~]\d{1,4}\b|\b01\s+-\s+\d{2,4}\b)/i.test(
          group,
        )
      const rank = n
        ? no === n && !batch && (!season || !match || +match[1] === season)
          ? 2
          : batch
            ? 1
            : 0
        : batch
          ? 2
          : 0
      return { title, hash, ...(unit?mangaRank(title,unit,n):{rank,batch}), size: get('size'), seeds: Number(get('seeders')) || 0 }
    })
    .filter((x) => x.title && /^[0-9a-f]{40}$/i.test(x.hash))
    .sort((a, b) => b.rank - a.rank || b.seeds - a.seeds)
}
export function downloads(item, api, n = 0, season = 0, resuming = '') {
  const d = dialog('Downloads · ' + item.title)
  d.classList.add('transfer-box')
  const find = (s) => d.querySelector(s)
  const manga = comic(item)
  let unit = comicUnit(item)
  const original = String(manga ? item.title : item.alt || item.title).trim()
  const options = Array.from(new Set([original, item.title, item.alt, item.english].filter(Boolean)))
  d.innerHTML =
    '<div class="hub-detail">' +
    more('close', '×', 'hub-close') +
    '<div class="hub-download">' +
    art(api, item.cover, '', true) +
    '<div><small>DOWNLOADS</small><h2 lang="ja">' +
    esc(item.title) +
    '</h2></div></div>' +
    '<div class="hub-inset"><div class="hub-actions transfer-modes">' +
    (manga?more('chapter','Capítulo'):'') +
    more('single', manga?'Volume':'Episódio') +
    more('batch', manga?'Coleção':'Temporada completa') +
    (manga?'':more('captions','Legendas'))+
    '</div><form class="hub-search">' +
    '<label>Título<input type="search" required maxlength="175" list="release-titles" value="' +
    esc(original) +
    '"><datalist id="release-titles">' +
    options.map((v) => '<option value="' + esc(v) + '"></option>').join('') +
    '</datalist></label>' +
    '<label '+(manga?'hidden':'')+'>Temporada<input aria-label="Temporada" type="number" min="1" max="500" placeholder="—" value="' +
    (+season || '') +
    '"></label>' +
    '<label><span data-unit>Episódio</span><input aria-label="Episódio" type="number" min="1" max="99999" required value="' +
    (+n || 1) +
    '"></label>' +
    (manga?'<label>Idioma<select><option value="raw">Japonês</option><option value="">Todos</option>':'<label>Áudio<select><option value="">Todos</option><option value="raw">Raws</option>')+
    '</select></label><button type="submit" class="main">Buscar no Nyaa</button></form>' +
    '<section class="transfer-results"><div class="hub-notice">BitTorrent integrado · Use apenas arquivos autorizados. Seu IP fica visível aos pares.</div>' +
    '<div class="hub-jobs" role="status"></div><div class="hub-result"></div></section>' +
    (manga?'':'<section class="hub-sub" hidden><div class="hub-actions"><h3>Legendas japonesas · Jimaku</h3>' +
    more('subs', 'Buscar legendas') +
    '</div><details open><summary>Chave do Jimaku</summary><input type="password" maxlength="511" autocomplete="off" aria-label="Chave do Jimaku" placeholder="Chave pessoal do Jimaku">' +
    '<div class="hub-actions hub-key"><small role="status"></small>'+more('saveKey','Salvar neste aparelho')+more('forgetKey','Apagar chave')+'</div></details><div class="hub-files" aria-live="polite"></div></section>') +
    '<footer class="hub-actions"><span role="status"></span>' +
    more('import', 'Importar na biblioteca')+more('manager',glyph('down')+'Gerenciar downloads','main') +
    '</footer></div></div>'
  const [title, s, num] = d.querySelectorAll('form input'),
    raw = find('select'),
    form = find('form'),
    results = find('.hub-result'),
    jobs = find('.hub-jobs'),
    files = find('.hub-files'),
    notice = find('footer span')
  const control = (k) => find('[data-hub="' + k + '"]')
  control('close').setAttribute('aria-label', 'Fechar downloads')
  control('close').onclick = () => d.close()
  control('manager').onclick=()=>{
    document.querySelectorAll('dialog.stream-dialog[open]').forEach(dialog=>dialog.close())
    window.dispatchEvent(new Event('nagi-downloads'))
  }
  let serial = 0,
    subSerial = 0,
    subtitle = '',
    captions = false,
    batch = !n
  const ep = () => (batch ? 0 : Number(num.value))
  const target = () => manga ? {...item,mangaUnit:unit} : item
  if(manga){s.disabled=true;s.value=''}
  function reset() {
    serial++
    subSerial++
    results.replaceChildren()
    files?.replaceChildren()
    jobs.textContent = ''
    subtitle = ''
    notice.textContent = ''
  }
  function mode(all,sub=false) {
    if(batch!==all)reset()
    captions=sub
    find('.transfer-results').hidden=sub
    if(!manga){
      find('.hub-sub').hidden=!sub
      raw.parentElement.hidden=sub
      find('button[type=submit]').hidden=sub
      control('captions').setAttribute('aria-pressed',String(sub))
    }
    num.parentElement.hidden=all
    batch = all
    num.disabled = batch
    if(manga){
      for(const k of ['batch','chapter','single'])control(k).setAttribute('aria-pressed',String(k===(all?'batch':unit==='chapter'?'chapter':'single')))
      const label=partName(unit)
      num.parentElement.hidden=batch
      num.setAttribute('aria-label',label)
      find('[data-unit]').textContent=label
      control('import').textContent=all?'Importar coleção':'Importar '+label.toLowerCase()
      return
    }
    for (const k of ['batch', 'single'])
      control(k).setAttribute('aria-pressed', String(!sub && batch === (k === 'batch')))
    control('import').textContent = batch ? 'Importar episódios' : 'Importar episódio'
  }
  mode(batch)
  form.oninput = reset
  const allowed = () => api.online()
  const disabled = 'Ative a identificação online em Configurações para pesquisar.'
  async function search() {
    if (!form.reportValidity()) return
    const ticket = ++serial
    results.replaceChildren()
    if (!allowed()) {
      jobs.textContent = disabled
      return
    }
    const query = title.value.trim()
    if (!query) return
    const suffix = batch ? '' : String(ep()).padStart(2, '0')
    jobs.textContent = 'Buscando no Nyaa…'
    try {
      const fetchRows = async (q) =>
        releases(await api.request('nyaa', { query: q, raw: !!raw.value, manga }), ep(), +s.value, manga?unit:'')
      const code = +s.value ? ' S' + s.value.padStart(2, '0') : ''
      const term = manga ? batch ? query : query+' 第'+ep()+(unit==='chapter'?'話':'巻') : batch ? query + code + ' batch' : query + (code ? code + 'E' : ' ') + suffix
      let rows = await fetchRows(term)
      if (ticket !== serial || !d.open) return
      if (term!==query && !rows.some((r) => r.rank === 2)) {
        const other = await fetchRows(query)
        if (ticket !== serial || !d.open) return
        const hashes = new Set(rows.map((x) => x.hash))
        rows.push(...other.filter((x) => !hashes.has(x.hash)))
        rows.sort((a, b) => b.rank - a.rank || b.seeds - a.seeds)
      }
      jobs.textContent = rows.length
        ? rows.length +
          (rows.length === 1 ? ' resultado' : ' resultados') +
          ' · Confira o nome antes de baixar.'
        : 'Nada encontrado. Tente o título japonês ou o nome em romaji.'
      for (const r of rows.slice(0, 40)) {
        const el = document.createElement('article')
        el.innerHTML =
          '<div><details><summary title="'+esc(r.title)+'">'+esc(r.title)+'</summary></details><small>' +
          esc(
            [r.batch ? 'Pacote' : r.rank === 2 ? transferLabel(target(),ep(),+s.value) : manga ? 'Conferir numeração' : '', r.size, r.seeds + ' fontes']
              .filter(Boolean)
              .join(' · '),
          ) +
          '</small></div>' +
          more('get', glyph('down')+'Baixar')
        const button = el.querySelector('button')
        button.onclick = async () => {
          button.disabled = true
          try {
            const requestItem=target(), episode = ep(),
              seasonNumber = +s.value
            if(!allowed())throw Error(disabled)
            const added=api.enqueue({hash:r.hash,item:requestItem,n:episode,season:seasonNumber,title:r.title,subtitle})
            jobs.textContent=added?'Na fila. A biblioteca será atualizada ao concluir.':'Este torrent já está na fila. Confira o gerenciador.'
            button.textContent='Ver fila'
            button.onclick=control('manager').onclick
            el.setAttribute('data-chosen', 'true')
          } catch (e) {
            jobs.textContent = String(e?.message||e).slice(0,160)
          } finally {
            button.disabled = false
          }
        }
        results.append(el)
      }
    } catch {
      if (ticket === serial)
        jobs.textContent = 'Não foi possível consultar o Nyaa. Confira sua conexão e tente novamente.'
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    if(captions)void jimaku()
    else void search()
  }
  if(!manga)control('captions').onclick=()=>mode(false,true)
  control('batch').onclick = () => {
    mode(true)
    void search()
  }
  if(manga)control('chapter').onclick=()=>{if(unit!=='chapter')reset();unit='chapter';mode(false);num.focus();num.select()}
  control('single').onclick = () => {
    if(manga&&unit!=='volume')reset()
    unit='volume'
    mode(false)
    num.focus()
  }
  let savedKey=false,keyEpoch=0
  if(!manga){
    const field=find('input[type=password]'),message=find('.hub-key small'),save=control('saveKey'),forget=control('forgetKey')
    function keyState(){
      message.textContent=savedKey?'Chave salva neste aparelho.':'Sem salvar, a chave vale só nesta janela.'
      field.placeholder=savedKey?'Digite outra chave para substituir':'Chave pessoal do Jimaku'
      save.textContent=savedKey?'Substituir chave':'Salvar neste aparelho'
      forget.hidden=!savedKey
      save.disabled=!field.value.trim()
    }
    async function changeKey(op){
      const id=++keyEpoch
      if(op!=='jimakuStatus'){
        subSerial++
        field.disabled=save.disabled=forget.disabled=true
        files.replaceChildren()
      }
      try{
        const response=await api.request(op,op==='jimakuSave'?{key:field.value.trim()}:{})
        if(id!==keyEpoch)return
        savedKey=response?.saved===true
        if(op==='jimakuStatus'&&!field.value)field.closest('details').open=!savedKey
        if(op!=='jimakuStatus')field.value=''
        keyState()
      }catch{
        if(id===keyEpoch)message.textContent='Não foi possível acessar a chave salva neste aparelho.'
      }finally{
        if(id===keyEpoch){field.disabled=forget.disabled=false;save.disabled=!field.value.trim()}
      }
    }
    field.oninput=()=>{save.disabled=!field.value.trim()}
    save.onclick=()=>changeKey('jimakuSave')
    forget.onclick=()=>changeKey('jimakuClear')
    keyState()
    void changeKey('jimakuStatus')
  }
  async function jimaku(op = 'search', args = {}) {
    if (!allowed()) {
      files.textContent = disabled
      return
    }
    if (!form.reportValidity()) return
    const key = find('input[type=password]').value.trim()
    if (!key&&!savedKey) {
      files.textContent = 'Informe a chave da sua conta Jimaku.'
      return
    }
    const ticket = ++subSerial
    files.textContent = 'Consultando o Jimaku…'
    try {
      const rows = await api.request(op, { ...args, key:op==='preview'?'':key, query: title.value.trim(), episode: ep() })
      if (ticket !== subSerial || !d.open) return
      if (op === 'preview') {
        if (!rows.path) throw Error()
        subtitle = rows.path
        files.textContent = 'Legenda baixada. Será vinculada ao importar este episódio.'
        const w = api.match?.(item, ep(), +s.value)
        if (w) {
          const b = document.createElement('button')
          b.textContent = (w.subtitle ? 'Substituir legenda de ' : 'Vincular a ') + w.title
          b.onclick = async () => {
            b.disabled = true
            try {
              await api.attach(w, subtitle)
              files.textContent = 'Legenda vinculada a ' + w.title
            } catch {
              files.textContent =
                'Não foi possível vincular a legenda. O arquivo anterior foi preservado.'
            }
          }
          files.append(b)
        }
        return
      }
      if (!Array.isArray(rows)) throw Error()
      files.replaceChildren()
      for (const r of rows) {
        if (op === 'files' && !/\.(srt|ass|vtt)$/i.test(r.url || '')) continue
        const b = document.createElement('button')
        b.textContent =
          (op === 'files' ? '↓ ' : '') + (r.name || r.japanese_name || r.english_name || r.url || r.id)
        b.onclick = () =>
          op === 'search' ? jimaku('files', { entry: +r.id }) : jimaku('preview', { url: r.url })
        files.append(b)
      }
      if (!files.children.length)
        files.textContent = 'Nenhum resultado compatível com este título e episódio.'
    } catch {
      if (ticket === subSerial)
        files.textContent = 'Não foi possível obter a legenda. Confira a chave e o limite de consultas.'
    }
  }
  if(!manga)control('subs').onclick = () => {
    if (batch) {
      files.textContent = 'Selecione “Episódio” e informe o número para vincular a legenda certa.'
      return
    }
    void jimaku()
  }
  control('import').onclick = async () => {
    if (!form.reportValidity()) return
    const number = ep(),
      seasonNumber = +s.value
    control('import').disabled = true
    notice.textContent = manga?'Escolha os mangás no aparelho.':'Escolha os vídeos concluídos no aparelho.'
    try {
      const message = await api.importFiles(target(), number, seasonNumber, subtitle)
      if (message) notice.textContent = message
      else notice.textContent = 'Nenhum arquivo selecionado.'
    } catch (e) {
      notice.textContent = String(e?.message || e).slice(0, 230)
    } finally {
      control('import').disabled = false
    }
  }
  if (resuming) jobs.textContent = 'Selecionado no cliente BitTorrent · ' + resuming
  else void search()
}
