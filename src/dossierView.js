import {episode, family as episodeFamily, paintStills, stillTime, stamp, partLayout, partProgress} from './episodes.js'
import {storyFor} from './franchises.js'
import {
  sources,
  fields,
  clean,
  identify,
  manualUpdate,
  pack,
  sameFamily,
  cached,
  persist,
  query,
  enriched,
  binding,
  changed,
  buildParts,
  episodeKey,
} from './dossier.js'
import { uuid } from './collectionV2.js'
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const time = (t) => (t ? new Date(t).toLocaleDateString('pt-BR') : '')
const list = (v) => (Array.isArray(v) ? v : [])
const sourceName = (k) => sources[k?.split(':')[0]] || k
const originName = (k) => (sources[k?.split(':')[0]] ? sourceName(k) + ' #' + k.split(':')[1] : k)
const btn = (action, text, style = '') =>
  '<button type="button" class="ds-btn ' +
  style +
  '" data-ds="' +
  action +
  '">' +
  esc(text) +
  '</button>'
const heading = (title, detail = '', end = '') =>
  '<header><div><h3>' +
  esc(title) +
  '</h3>' +
  (detail ? '<small>' + esc(detail) + '</small>' : '') +
  '</div>' +
  end +
  '</header>'
const info = (t) => '<p class="ds-hint">' + esc(t) + '</p>'
const token = (w, kind) => 'nagi3:' + kind + ':' + w.id
export const pref = (w, kind, fallback = '') => {
  try {
    return localStorage.getItem(token(w, kind)) || fallback
  } catch {
    return fallback
  }
}
export function remember(w, kind, value) {
  try {
    localStorage.setItem(token(w, kind), String(value))
  } catch {}
}
const labels = {
  FINISHED: 'Concluída',
  RELEASING: 'Em publicação',
  NOT_YET_RELEASED: 'Anunciada',
  PREQUEL: 'Anterior',
  SEQUEL: 'Continuação',
  ADAPTATION: 'Adaptação',
  SIDE_STORY: 'História paralela',
  ALTERNATIVE: 'Alternativa',
  SOURCE: 'Origem',
  TV: 'Série',
  MOVIE: 'Filme',
  MANGA: 'Mangá',
  NOVEL: 'Novel',
  SPECIAL: 'Especial',
}
const readable = (v) => Object.prototype.hasOwnProperty.call(labels,v) ? labels[v] : v
function relatedCards(w,api,d,story){
  const order=[],other=[],seasons=new Map(),keys=new Set()
  function add(list,work,title,caption,image,rank){
    if(!title)return
    const index=work ? api.works.findIndex(x=>x.id===work.id) : -1
    const art=(work&&api.cover(work))||image
    const tag=index>=0 && work.id!==w.id ? 'button' : 'div'
    const attrs=tag==='button'?' type="button" data-ds="choose-'+index+'"':''
    const content='<'+tag+attrs+' class="ds-related-tile'+(work?.id===w.id?' is-here':'')+'">'+
      '<span>'+(art?'<img src="'+esc(art)+'" loading="lazy" alt="">':'<b lang="ja">'+esc(Array.from(title)[0])+'</b>')+'</span>'+
      '<small>'+esc(caption)+'</small><strong lang="ja">'+esc(title)+'</strong></'+tag+'>'
    list.push({rank,content})
  }
  for(const part of story.parts){
    const a=part.work
    const key=identify(a).key
    if(key)keys.add(key)
    if(story.format==='Anime'){
      const n=part.season||1
      if(!seasons.has(n)||a.id===w.id)seasons.set(n,a)
    }
    if(story.format==='Filmes')add(order,a,part.title||a.title,'Filme',null,order.length+1)
  }
  for(const [n,a] of seasons)add(order,a,'Temporada '+n,a.id===w.id?'Atual':'Na coleção',null,n)
  for(const row of story.related){
    const key=identify(row.work).key
    if(key)keys.add(key)
    add(other,row.work,row.title,row.format,null,0)
  }
  for(const row of list(d.relations)){
    if(!row?.key || !row.title || keys.has(row.key))continue
    keys.add(row.key)
    const match=api.works.find(a=>identify(a).key===row.key)
    const img=api.online() && /^https:\/\/s4?\.anilist\.co\//.test(row.cover) ? api.catalogCover?.(row.cover) : ''
    const role=String(row.role||'').toUpperCase(),chronological=['PREQUEL','SEQUEL'].includes(role)
    const caption=[readable(role),readable(row.format),row.start?.slice?.(0,4)].filter(Boolean).join(' · ')
    const rank=role==='PREQUEL'?-1:chronological?10000:1
    add(chronological?order:other,match,row.title,caption,img,rank)
  }
  const rail=(heading,rows)=>rows.length?'<section class="ds-shelf"><h3>'+heading+'</h3><div>'+rows.sort((a,b)=>a.rank-b.rank).map(x=>x.content).join('')+'</div></section>':''
  return rail(story.format==='Filmes'?'Ordem de lançamento':'Ordem da série',order.length>1||!seasons.size?order:[])+rail('Obras relacionadas',other)
}
const editable = [
  'title',
  'alt',
  'year',
  'author',
  'publisher',
  'edition',
  'narrator',
  'pages',
  'duration',
  'total',
  'synopsis',
]
function editForm(m, d) {
  const inp = (id, name, val = '', max = 300) =>
    '<label>' +
    esc(name) +
    '<input name="' +
    id +
    '" value="' +
    esc(val) +
    '" maxlength="' +
    max +
    '"></label>'
  return (
    '<form class="ds-form">' +
    heading('Revisar identificação', 'Esta alteração não renomeia o arquivo nem muda o consumo.') +
    '<label>Vínculo do catálogo<input name="key" placeholder="ISBN, URL ou código do catálogo" value="' +
    esc(m.key) +
    '" maxlength="300"></label>' +
    info(
      'Use um ISBN ou uma referência como anilist:139630, mal:anime:49918, mal:manga:1, tvmaze:1 ou tmdb:movie:1.',
    ) +
    '<div class="ds-grid">' +
    (m.video ? inp('season', 'Temporada', m.season || '', 3) : '') +
    inp('part', m.video ? 'Episódio local' : 'Parte', m.part || '', 5) +
    (m.video ? inp('absolute', 'Nº absoluto', m.absolute || '', 5) : '') +
    '</div>' +
    '<details><summary>Correções pessoais</summary>' +
    info('Preencha apenas o que deseja fixar. Apague a correção para voltar ao catálogo.') +
    '<div class="ds-grid">' +
    editable
      .map((k) => inp(k, fields[k], m.pref.edits?.[k] || '', k === 'synopsis' ? 4000 : 300))
      .join('') +
    '</div></details>' +
    '<div data-confirm></div><div class="ds-line">' +
    btn('cancel', 'Cancelar') +
    '<button class="ds-btn strong" type="submit">Conferir e salvar</button></div></form>'
  )
}
function review(root, w, api, done) {
  const m = identify(w)
  let confirmKey = ''
  root.innerHTML = editForm(m)
  const form = root.querySelector('form'),
    note = form.querySelector('[data-confirm]')
  form.querySelector('[data-ds=cancel]').onclick = done
  form.onsubmit = async (e) => {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(form)),
      key = binding(values.key)
    const switched = key !== m.key
    if (!key && values.key.trim()) {
      note.textContent = 'Confira a fonte e o identificador ou os dígitos do ISBN.'
      return
    }
    if (m.key && !key) {
      note.textContent = 'Informe uma referência válida para substituir o vínculo.'
      return
    }
    if (
      [values.season, values.part, values.absolute].some((n) => n && !/^[1-9]\d{0,4}$/.test(n)) ||
      +values.season > 500
    ) {
      note.textContent = 'Use números inteiros positivos. A temporada deve estar entre 1 e 500.'
      return
    }
    if (
      (m.video && /^(isbn|mal-manga):/.test(key)) ||
      (!m.video && /^(mal-anime|tmdb-|tvmaze)/.test(key))
    ) {
      note.textContent = 'Esta fonte não corresponde ao formato da obra.'
      return
    }
    const submit = form.querySelector('[type=submit]')
    submit.disabled = true
    try {
      if (key && key !== m.key && confirmKey !== key) {
        note.textContent = 'Conferindo a referência…'
        const data = await query(api, key)
        if (
          key.startsWith('anilist:') &&
          m.video === ['MANGA', 'NOVEL', 'ONE_SHOT'].includes(data.format)
        )
          throw Error('O formato do catálogo não corresponde à obra.')
        if (!data.title) throw Error('Este cadastro não tem título.')
        const old = await cached(key)
        await persist([[key, enriched(old, data, key, true)]])
        confirmKey = key
        note.innerHTML =
          '<div class="ds-confirm">' +
          heading(
            data.title,
            [data.alt, data.format, data.start, data.author, data.publisher].filter(Boolean).join(' · '),
          ) +
          info('Confira a edição acima. Confirme para aplicar a esta parte.') +
          '</div>'
        submit.textContent = 'Confirmar identificação'
        return
      }
      const edits = Object.fromEntries(
        editable.filter((k) => values[k]?.trim()).map((k) => [k, values[k].trim()]),
      )
      const at = Date.now()
      const dossier = {
        key,
        season: +values.season || 0,
        part: +values.part || 0,
        absolute:
          switched && +values.absolute === m.absolute && !m.pref.absolute ? 0 : +values.absolute || 0,
        edits,
        at,
      }
      await api.save({
        v: 2,
        id: uuid(),
        work: w.id,
        kind: 'personal',
        at,
        gen: w.generation || '',
        data: { dossier },
      })
    } catch (error) {
      note.textContent = String(error.message || error)
    } finally {
      submit.disabled = false
    }
  }
}
const genreNames = {
  Action: 'Ação', Adventure: 'Aventura', Comedy: 'Comédia', Fantasy: 'Fantasia', Horror: 'Terror',
  Mystery: 'Mistério', Psychological: 'Psicológico', Sports: 'Esportes', Supernatural: 'Sobrenatural',
  'School':'Vida escolar', 'Male Protagonist':'Protagonista masculino', 'Female Protagonist':'Protagonista feminina',
  'Superhero':'Super-heróis', 'Super Power':'Superpoderes', 'Super Power School':'Escola de superpoderes',
  'Coming of Age':'Amadurecimento', 'Team Sports':'Esporte em equipe', 'Martial Arts':'Artes marciais',
  'Historical':'Histórico', 'Shounen':'Shōnen', 'Shoujo':'Shōjo', 'Magic':'Magia', 'Food':'Culinária',
  'Slice of Life': 'Cotidiano', 'Sci-Fi': 'Ficção científica', 'Mahou Shoujo': 'Garota mágica',
  'Science Fiction': 'Ficção científica', Music: 'Música', Thriller: 'Suspense', 'Award Winning': 'Premiado',
}
export const genreName = name => Object.prototype.hasOwnProperty.call(genreNames, name) ? genreNames[name] : name
// Only named icons enter the markup, never paths or attributes from a catalog.
const paths = {
  play:'M6 4l13 8L6 20z', more:'M4 12h.5m7.25 0h.5m7.25 0h.5', minus:'M5 12h14',
  studio:'M3 21V4h12v17M15 10h6v11H3M7 8h4m-4 4h4m-4 4h4',
  date:'M3 6h18v15H3zM7 3v5m10-5v5M3 11h18',
  book:'M12 7Q7 3 2 5v14q5-2 10 2 5-4 10-2V5q-5-2-10 2v14',
  film:'M3 5h18v15H3zM3 10h18M10 5l-3 5m10-5-3 5',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
  trend:'M3 17l7-7 4 4 7-9M15 5h6v6',
  star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  bookmark:'M6 3h12v18l-6-4-6 4z',
  plus:'M4 12h16M12 4v16', check:'M4 12l5 5L20 6', down:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  left:'M15 6l-6 6 6 6',right:'M9 6l6 6-6 6', close:'M6 6l12 12M18 6 6 18',
  spark:'M12 3Q13 11 21 12 13 13 12 21 11 13 3 12 11 11 12 3M19 2v4m-2-2h4',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  refresh:'M21 5v6h-6m-12 8v-6h6M21 11a9 9 0 0 0-16-5m-2 7a9 9 0 0 0 16 5',
}
export const glyph = name => '<svg class="hub-symbol" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
export function visualFacts(d,video=true) {
  const premiere=String(d.start||d.year||'').replace(/^(\d{4})-(\d{2})-(\d{2})$/,(_,y,m,day)=>[day,m,y].join('/'))
  const facts=[
    ['studio',d.studio||d.author||d.publisher,d.studio?'Estúdio':d.author?'Autoria':'Editora'],
    ['date',premiere,video?'Estreia':'Publicação'],
    [video?'film':'book',d.total?d.total+(video?' ep.':' vol.'):'',video?'Episódios':'Volumes'],
    ['book',!video&&d.chapters?d.chapters+' cap.':'','Capítulos'],
    ['clock',d.duration,'Duração'],['book',d.pages?d.pages+' pág.':'','Páginas']
  ]
  const names=value=>String(value||'').split(/\s*·\s*/).filter(Boolean).map(genreName)
  const genres=[...new Set(names(d.genres))].slice(0,4)
  const themes=[...new Set(names(d.themes))].filter(t=>!genres.includes(t)).slice(0,2)
  const score=String(d.score||'').replace(/^(\d+)\s*\/\s*100$/,(_,n)=>Number(n)/10+' / 10')
  const tags=[...genres,...themes]
  if(d.difficulty)tags.push('Jiten · '+d.difficulty)
  return (score?'<strong aria-label="Nota '+esc(score)+'">★ '+esc(score)+'</strong>':'')+
    facts.filter(([,val])=>val).map(([icon,val,label])=>'<span title="'+label+'">'+glyph(icon)+esc(val)+'</span>').join('')+
    (tags.length?'<div class="stream-genres">'+tags.map(t=>'<b class="'+(themes.includes(t)?'theme':'')+'">'+esc(t)+'</b>').join('')+'</div>':'')
}
export function connectFacts(node,w) {
  const {key,video}=identify(w)
  const show=snapshot=>{node.innerHTML=visualFacts(pack(w,snapshot).data,video)}
  show()
  let alive=true
  if(key)void cached(key).then(snap=>{if(alive && snap)show(snap)}).catch(()=>{})
  return ()=>{alive=false}
}
function overview(w, api, snap, story) {
  const m=identify(w), {data:d}=pack(w,snap)
  const text=clean(d.synopsis)
  const blurb=Array.from(text)
  const summary=blurb.length>235 ?
    '<details class="ds-brief"><summary><span>'+esc(blurb.slice(0,232).join('').trim())+'…</span></summary><p>'+esc(text)+'</p></details>' :
    text?'<p>'+esc(text)+'</p>':''
  const credits=[d.studio,d.author,d.publisher,d.start||d.year,d.duration,d.pages?d.pages+' pág.':''].filter(Boolean).join(' · ')
  const genres=[...new Set([d.genres,d.themes].filter(Boolean).flatMap(value=>String(value).split(/\s*·\s*/)).filter(Boolean).map(genreName))]
  if(d.difficulty)genres.push('Jiten · '+d.difficulty)
  return '<div class="ds-story">'+
    '<div class="ds-summary-head"><div><h3>Sinopse</h3><small>'+esc(credits)+'</small></div>'+btn('edit','Revisar identificação')+'</div>'+
    (summary || info(m.key?'Sinopse indisponível.':'Vincule a obra ao catálogo para consultar a sinopse.'))+
    (genres.length?'<div class="ds-genres">'+genres.map(t=>'<span>'+esc(t)+'</span>').join('')+'</div>':'')+
    '</div>'+relatedCards(w,api,d,story)
}
import { pager, rangeFor } from './catalogGrid.js'
function partsView(w, api, d, season, episodes, story, hasMore, view) {
  const m=identify(w),films=story.format==='Filmes'
  const family=story.grouped||films ? story.items : api.works.filter(a=>m.video?episodeFamily(w,a):sameFamily(w,a))
  const seasons = [
    ...new Set(
      [
        ...list(d.seasons).map((s) => s.n),
        ...(story.grouped?story.parts.map(p=>p.season):family.map(a=>m.video?episode(a).season:identify(a).season)),
        ...episodes.map((e) => e.season),
      ].filter((n) => Number.isInteger(n) && n > 0 && n <= 500),
    ),
  ].sort((a, b) => a - b)
  const label = films ? 'Filmes' : m.video ? 'Episódios' : w.kind === 'Escuta' || m.chapter ? 'Capítulos' : 'Volumes'
  const manga=w.kind==='Mangá'
  const related=family.filter(a=>identify(a).chapter===m.chapter)
  const other=manga && family.find(a=>identify(a).chapter!==m.chapter)
  const items = buildParts(w, related, m.chapter?{...d,total:d.chapters}:d, episodes, season, m.video ? episode : undefined, story)
  const known = items.filter((r) => r.w)
  const {columns,capacity}=partLayout(view.width,innerHeight,manga||w.kind==='Novel')
  const current=items.findIndex(x=>x.w?.id===w.id)
  view.capacity=capacity
  view.range=rangeFor(items.length,Math.floor((view.anchor ?? current)/capacity),capacity)
  const select = !films && m.video && seasons.length>1
    ? '<select aria-label="Temporada">' +
      seasons
        .map(
          (n) =>
            '<option value="' +
            n +
            '" ' +
            (n === season ? 'selected' : '') +
            '>Temporada ' +
            n +
            '</option>',
        )
        .join('') +
      '</select>'
    : ''

  const count = known.length+' na coleção'+(items.length>known.length?' · '+(items.length-known.length)+' ausentes':'')
  const index = new Map(api.works.map((item,i)=>[item.id,i]))
  return (
    '<div class="ep-tools"><div class="ep-heading"><h3>'+esc(label)+'</h3><span>'+esc(count)+'</span></div>'+select+
    (other?btn('choose-'+index.get(other.id),m.chapter?'Ver volumes':'Ver capítulos'):'')+
    (current>=0 && (current<view.range.start || current>=view.range.end) ? btn('now','Ir ao atual'):'')+
    '<div class="ng-pagination"></div></div>'+
    '<div class="ds-parts ep-grid" style="--parts-cols:'+columns+'">' +
    items.slice(view.range.start,view.range.end)
      .map(({ w: a, n, abs, detail: e, partTitle }) => {

        const i=a?index.get(a.id):-1
        const active=a?.id===w.id
        const done=a?.status==='Concluída'
        const local=a?.path && !a.remote && a.fileOnline!==0
        const pos=Number(a?.position)||0
        const duration=e?.duration||(!films&&d.duration)||''
        const seconds=Number(a?.playback?.duration)||Number(String(duration).match(/(\d+)\s*min/)?.[1]||0)*60
        const pct=partProgress(a,m.video?seconds:0)
        const runtime=m.video && Number(a?.playback?.duration)>0?stamp(a.playback.duration):duration
        const name=films?(partTitle||a?.title||'Filme'):n?'第'+n+(m.video||m.chapter?'話':w.kind==='Escuta'?'章':'巻'):e?.extra?'Especial':a?.title||'Extra'
        const image=a && (!m.video || films) ? api.cover(a) : ''
        const still=local && m.video
        const time=still?stillTime(a,seconds):0
        const acquire=!local && !a && !!n && (m.video||manga) && api.acquire
        const downloadLabel=m.video?'Baixar episódio':m.chapter?'Baixar capítulo':'Baixar volume'
        const action=acquire?downloadLabel:local?(done?'Rever':pos?'Continuar':'Abrir'):a?'Obter':'Fora da coleção'
        const attr=acquire?'data-get-episode="'+Number(n)+'"':local?'data-ds="play-'+i+'"':a&&api.transfer?'data-ds="transfer"':'disabled'
        const title=films?'':e?.title||partTitle||''
        const caption=title!==name?title:''
        const detail=[abs?'Nº '+abs:'', !a?(acquire?downloadLabel:'Fora da coleção'):!local?'Sem cópia local': done?'Concluída':a.progress || (a.subtitle?'Com legenda':'Neste aparelho')].filter(Boolean)
        return '<article '+(a?'data-work-id="'+esc(a.id)+'" ':'')+'class="ep-card'+(active?' is-current':'')+'" '+(active?'aria-current="true"':'')+'>'+
          '<button type="button" class="ep-main" '+attr+' aria-label="'+esc(action+' · '+name+(caption?' · '+caption:''))+'">'+
          '<span class="ep-art" style="--ep-tone:'+((n||0)*29%70+213)+'">'+
          (image?'<img class="ep-cover" loading="lazy" src="'+esc(image)+'" alt="">':'')+
          '<span class="ep-type" aria-hidden="true">'+esc(n?String(n).padStart(2,'0'):'SP')+'</span>'+
          (still?'<img alt="" data-still="'+i+'" data-time="'+time+'">':'')+
          (active||done?'<span class="ep-badge">'+(active?'Atual':glyph('check'))+'</span>':'')+
          '<span class="ep-play" aria-hidden="true">'+glyph(local?'play':a||acquire?'down':'minus')+'</span>'+
          (runtime?'<time>'+esc(runtime)+'</time>':'')+
          (pct>0?'<i style="width:'+pct+'%"></i>':'')+'</span>'+
          '<span class="ep-copy"><b lang="ja">'+esc(name)+(caption?' · '+esc(caption):'')+'</b><small>'+esc(detail.join(' · '))+'</small></span></button>'+
          (a&&!active?'<button class="ep-details" data-ds="choose-'+i+'" aria-label="Ficha · '+esc(name)+'" title="Ver ficha">'+glyph('more')+'</button>':'')+
          '</article>'
      })
      .join('') +
    '</div>' +
    (hasMore ? btn('next', 'Mais episódios') : '')
  )
}
const button = (node, action, handler) => {
  const b = node.querySelector('[data-ds="' + action + '"]')
  if (b) b.onclick = handler
}
export function mountDossier(root, api, tab = 'overview') {
  const w = api.work,
    m = identify(w),
    key = m.key
  const story = storyFor(w,api.works,api.settings)
  let disposeStills = () => {}
  let alive = true,
    serial = 0,
    season = story.parts.find(p=>p.work.id===w.id)?.season || episode(w).season || Number(pref(w, 'season')) || 1
  const view={}
  let snapshot,
    episodes = [],
    more = false,
    nextPage = 1,
    status = '',
    editing = false
  const active = () => alive && root.isConnected && !editing
  function draw() {
    if (!active()) return
    const { data } = pack(w, snapshot)
    if(snapshot)api.facts?.(visualFacts(data,m.video))
    disposeStills()
    root.classList.add('ds')
    root.classList.toggle('ds-grid-mode',tab==='parts')
    root.classList.toggle('ds-book-mode',w.kind==='Mangá' || w.kind==='Novel')
    view.width=root.clientWidth || innerWidth
    const content = tab==='parts' ? partsView(w, api, data, season, episodes, story, more, view) : overview(w, api, snapshot, story)
    root.innerHTML =
      '<section class="ds-panel '+(tab==='parts'?'work-parts':'work-overview')+'">' +
      content +
      '<footer aria-live="polite"><small>' +
      esc(
        status ||
          [sourceName(key) || m.base.provider || 'Ficha local', time(snapshot?.at)]
            .filter(Boolean)
            .join(' · '),
      ) +
      '</small>' +
      (key ? btn('refresh', 'Atualizar') : tab==='parts' ? btn('edit','Vincular ao catálogo') : '') +
      '</footer></section>'
    if(tab==='parts') disposeStills=paintStills(root,api.works,api.frame)
    function flip(page){
      view.anchor=page==null ? undefined : page*view.capacity
      draw()
      const target=root.querySelector('.ep-card.is-current .ep-main') || root.querySelector('.ep-main')
      target?.focus({preventScroll:true})
      target?.scrollIntoView({block:'nearest'})
    }
    if(tab==='parts')pager(root.querySelector('.ng-pagination'),view.range,flip)
    button(root, 'now', ()=>flip(undefined))
    button(root, 'edit', () => {
      editing = true
      serial++
      review(root, w, api, () => {
        editing = false
        void load()
      })
    })
    button(root, 'refresh', () => {
      if (key)
        batch(root, api, [w], () => {
          editing = false
          void load(true)
        })
      editing = true
      serial++
    })
    button(root, 'next', () => {
      more = false
      void load(false, nextPage)
    })
    for(const node of root.querySelectorAll('[data-ds="transfer"]'))node.onclick=()=>api.transfer?.()
    for(const el of root.querySelectorAll('[data-get-episode]'))el.onclick=()=>api.acquire(+el.dataset.getEpisode,season)
    const select = root.querySelector('.ep-tools select[aria-label="Temporada"]')
    if (select)
      select.onchange = () => {
        view.anchor=undefined
        season = +select.value
        remember(w, 'season', season)
        const item = story.parts.find(p=>p.season===season)?.work ||
          api.works.find((a) => sameFamily(w,a) && identify(a).season===season)
        if (item && item.id!==w.id && (story.grouped || identify(item).key !== key)) {
          remember(item, 'season', season)
          api.choose(item)
          return
        }
        void load()
      }
    for (const node of root.querySelectorAll('[data-ds^="choose-"],[data-ds^="play-"]')) {
      const [action, i] = node.dataset.ds.split('-')
      node.onclick = () => api[action](api.works[+i])
    }
  }
  async function load(force = false, page = 1) {
    const ticket = ++serial
    const current = () => active() && ticket === serial
    if (page === 1) {
      episodes = []
      more = false
    }
    snapshot = key ? await cached(key) : null
    if (!current()) return
    status = ''
    draw()
    if (!key) return
    try {
      if (api.online() && (!snapshot || snapshot.expires < Date.now()) && !force) {
        status = snapshot ? 'Conferindo dados em segundo plano…' : 'Consultando ' + sourceName(key) + '…'
        draw()
        try {
          const data = await query(api, key)
          if (!current()) return
          // Background refresh only adds missing fields. Explicit updates have a diff.
          const currentFields = pack(w, snapshot).data
          const conflicts = changed(currentFields, data).filter((k) => currentFields[k])
          const next = enriched(snapshot, data, key, true)
          for (const k of conflicts)
            if (!snapshot?.data[k]) {
              delete next.data[k]
              delete next.origin[k]
            }
          snapshot = next
          if (conflicts.length) snapshot.conflicts = conflicts
          await persist([[key, snapshot]])
          status = ''
        } catch (error) {
          status = error.message
        }
      }
      if (!current()) return
      if (snapshot?.conflicts?.length && !status)
        status = 'Há diferenças no catálogo. Use Atualizar para comparar.'
      if (!api.online()) status = 'Consulta desativada · Ficha local'
      const d = pack(w, snapshot).data
      if (tab === 'parts' && !story.grouped && !m.season && !pref(w, 'season') && list(d.seasons).length)
        season = d.seasons.find((s) => s.n > 0)?.n || 1
      const target = tab==='parts' && story.format!=='Filmes' ? episodeKey(w,d) : ''
      if (target) {
        const n = target.startsWith('tmdb-tv:') && tab === 'parts' ? season : page
        const slot = target + '/' + tab + '/' + n
        let res = await cached(slot)
        if (!current()) return
        const assign = () => {
          episodes = [...episodes, ...list(res?.data.parts)]
          more = !!res?.data.more
          nextPage = page + 1
          if (res?.at) status = originName(res.origin?.cast?.entity || target) + ' · ' + time(res.at)
        }
        const old = episodes
        if (res) {
          assign()
          draw()
        }
        if (api.online() && (force || !res || res.expires < Date.now())) {
          status = 'Consultando ' + sourceName(target) + '…'
          draw()
          const block = await query(api, target, tab, n)
          if (!current()) return
          res = enriched(res, block, target, false)
          episodes = old
          assign()
          await persist([[slot, res]])
        }
      }
    } catch (e) {
      status = e.message
    }
    if (current()) draw()
  }
  draw()
  void load()
  let resizeTimer
  const resize=()=>{
    clearTimeout(resizeTimer)
    resizeTimer=setTimeout(()=>{
      if(!active())return
      const layout=partLayout(root.clientWidth||innerWidth,innerHeight,root.classList.contains('ds-book-mode'))
      if(layout.capacity===view.capacity)return
      const focus=root.contains(document.activeElement)?document.activeElement.closest('.ep-card'):null
      if(focus)view.anchor=view.range.start + [...root.querySelectorAll('.ep-card')].indexOf(focus)
      draw()
      if(focus)root.querySelectorAll('.ep-main')[view.anchor-view.range.start]?.focus({preventScroll:true})
    },120)
  }
  const observer=tab==='parts' && globalThis.ResizeObserver ? new ResizeObserver(resize) : null
  observer?.observe(root)
  if(tab==='parts')window.addEventListener('resize',resize)
  return () => {
    clearTimeout(resizeTimer)
    observer?.disconnect()
    window.removeEventListener('resize',resize)
    disposeStills()
    alive = false
    serial++
  }
}
const undoKey = '@undo-v03'
export function batch(root, api, works, done) {
  root.classList.add('ds')
  const groups = new Map()
  for (const w of works) {
    const m = identify(w)
    if (m.key && !groups.has(m.key)) groups.set(m.key, w)
  }
  const proposals = []
  let stop = false,
    fill = true,
    undo
  const panel = document.createElement('section')
  const busy = () =>
    panel
      .querySelectorAll('button[data-ds=apply],button[data-ds=undo]')
      .forEach((b) => (b.disabled = true))
  panel.className = 'ds-panel'
  root.replaceChildren(panel)
  const active = () => !stop && panel.isConnected
  function exit() {
    stop = true
    done()
  }
  const limited = (v) => (Array.isArray(v) ? v.length + ' itens' : String(v || '—').slice(0, 165))
  async function render() {
    if (!active()) return
    undo = await cached(undoKey)
    if (!active()) return
    panel.innerHTML =
      heading(
        'Atualizar fichas',
        groups.size + ' referências distintas · Sem alterar arquivos ou progresso',
        btn('close', 'Voltar'),
      ) +
      '<label class="ds-check"><input type="checkbox" ' +
      (fill ? 'checked' : '') +
      '>Só preencher ausentes</label>' +
      '<div class="ds-line">' +
      (groups.size
        ? btn('check', 'Comparar com os catálogos', 'strong')
        : info('Abra uma ficha e escolha Revisar identificação para adicionar um vínculo.')) +
      (undo?.length ? btn('undo', 'Desfazer última atualização') : '') +
      '</div><div role="status"></div><div class="ds-diff"></div>'
    button(panel, 'close', exit)
    panel.querySelector('input').onchange = (e) => {
      fill = e.target.checked
      diff()
    }
    button(panel, 'check', compare)
    button(panel, 'undo', async () => {
      try {
        busy()
        const rows = []
        for (const [k, prev, at] of undo) if ((await cached(k))?.at === at) rows.push([k, prev])
        if (!active()) return
        await persist([...rows, [undoKey, null]])
        proposals.length = 0
        await render()
        say('Fichas restauradas · ' + rows.length)
      } catch (e) {
        say(e.message)
      }
    })
  }
  function say(t) {
    const note = panel.querySelector('[role=status]')
    if (note) note.textContent = t
  }
  async function compare() {
    if (!api.online()) {
      say('Ative Identificar obras online em Ajustes.')
      return
    }
    proposals.length = 0
    panel.querySelector('.ds-diff').replaceChildren()
    panel.querySelectorAll('button:not([data-ds=close]),input').forEach((n) => (n.disabled = true))
    const errors = []
    for (const [key, w] of groups) {
      if (!active()) return
      say(
        'Consultando ' + (proposals.length + errors.length + 1) + ' de ' + groups.size + ' · ' + w.title,
      )
      try {
        const values = await query(api, key)
        const old = await cached(key)
        proposals.push({ key, w, old, values })
      } catch {
        errors.push(w.title)
      }
    }
    if (!active()) return
    panel.querySelectorAll('button,input').forEach((n) => (n.disabled = false))
    say(
      proposals.length +
        ' consultadas' +
        (errors.length ? ' · Indisponíveis agora — ' + errors.join(', ') : ''),
    )
    diff()
  }
  function diff() {
    const box = panel.querySelector('.ds-diff')
    const rows = proposals
      .map(({ key, w, old, values }, i) => {
        const before = pack(w, old).data
        const keys = changed(before, values, fill).filter((k) => !identify(w).pref.edits?.[k])
        return keys.length
          ? '<details open><summary>' +
              esc(w.title) +
              ' · ' +
              esc(originName(key)) +
              '</summary>' +
              keys
                .map(
                  (k) =>
                    '<label class="ds-check"><input type="checkbox" checked data-i="' +
                    i +
                    '" value="' +
                    k +
                    '"><span><b>' +
                    esc(fields[k]) +
                    '</b><small>' +
                    esc(limited(before[k])) +
                    ' → ' +
                    esc(limited(values[k])) +
                    '</small></span></label>',
                )
                .join('') +
              '</details>'
          : ''
      })
      .join('')
    box.innerHTML = rows
      ? rows + btn('apply', 'Aplicar selecionados', 'strong')
      : info('Nenhuma diferença para este filtro.')
    button(box, 'apply', async () => {
      try {
        const changes = [],
          undo = [],
          at = Date.now()
        for (let i = 0; i < proposals.length; i++) {
          const values = {}
          const { key, old, values: all } = proposals[i]
          for (const input of box.querySelectorAll('input[data-i="' + i + '"]:checked'))
            values[input.value] = all[input.value]
          if (!Object.keys(values).length) continue
          if ((await cached(key))?.at !== old?.at) throw Error('Uma ficha mudou. Compare novamente.')
          changes.push([key, manualUpdate(old, all, key, fill, at, Object.keys(values))])
          undo.push([key, old || null, at])
        }
        if (!changes.length) {
          say('Selecione pelo menos um campo.')
          return
        }
        if (!active()) return
        busy()
        await persist([...changes, [undoKey, undo]])
        proposals.length = 0
        await render()
        say('Fichas atualizadas · ' + changes.length)
      } catch (e) {
        say(e.message)
      }
    })
  }
  void render()
  return () => {
    stop = true
  }
}
