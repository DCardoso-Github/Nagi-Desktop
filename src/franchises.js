// One shelf entry per format. This is a view of the works, never a merge of files.
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const norm = s => clean(s).normalize('NFKC').toLowerCase()
const positive = n => Number.isSafeInteger(+n) && +n > 0 ? +n : 0
function object(v) {
  if (typeof v === 'string') try { v = JSON.parse(v) } catch { return {} }
  return v && typeof v === 'object' ? v : {}
}
const generic = /^(?:[a-z]:|downloads?|videos?|vídeos?|mangás?|mangas?|novels?|light novels?|animes?|books?|arquivos|desktop|áudio|audiobooks?|オーディオブック|映画|小説|漫画|livros?|epubs?|kindle|volumes?|season\s*\d+|s\d+|\d+|[a-f\d]{24,})$/i
const volumePrefix = /^第\s*([0-9０-９]+)\s*巻[\s　._-]*(.+)$/u
const jpSuffix = /(?:\s*第\s*[0-9０-９]+\s*[期巻話章])+$/u
const stem = s => clean(s).replace(jpSuffix, '').trim()

export function volumeFile(path) {
  const pieces = String(path || '').split(/[\\/]/)
  const name = pieces.pop().replace(/\.[^.]+$/, '').trim()
  const match = name.match(volumePrefix)
  if (!match) return
  const parent = clean(pieces.at(-1)).replace(/\s*\[\s*level\s*\d+\s*\]$/i, '').trim()
  return {number:positive(norm(match[1])), title:match[2].trim(), directory:norm(pieces.join('/')),
    folder:parent && !generic.test(norm(parent)) ? parent : ''}
}

function describe(work, prefs) {
  const hint = object(work.details?.story || work.story || prefs.get('story:' + work.id))
  const local = object(work.details?.identity?.local || work.identity)
  const meta = {...object(work.metadata || work.details?.catalog?.metadata), ...object(work.details?.identity?.result)}
  const pref = work.personal?.dossier || {}
  const plan = object(work.partPlan)
  const manual = prefs.get('series:' + work.id) || hint.manual
  const catalogKey = pref.key || work.personal?.catalog || meta.key || work.identityKey || hint.catalog || ''
  const video = ['Vídeo','Anime','Filme','Série'].includes(work.kind)
  const catalogue = !pref.key && !work.personal?.catalog && meta.mal ? 'mal:'+(video?'anime:':'manga:')+meta.mal : catalogKey
  const file = ['Novel','Mangá'].includes(work.kind) && (volumeFile(work.originalPath) || volumeFile(work.path))
  const title = clean(work.title), jp = norm(title)
  const se = jp.match(/\bs(\d+)[ ._-]*e(\d+)\b/i)
  const numbered = jp.match(/第\s*(\d+)\s*([巻話章])/u)
  const series = work.series && !generic.test(norm(work.series)) ? work.series : ''
  const original = plan.customTitle ? plan.title : meta.title || local.title || plan.title || series || title
  const base = stem(original).replace(/[\s_.-]*s\d+[ ._-]*e\d+.*$/i,'').trim() || title
  const film = video && (work.kind === 'Filme' || /^(?:movie|filme)$/i.test(meta.format || hint.format) ||
    /^tmdb[-:]movie:/.test(catalogue) || /劇場版|\bthe movie\b/i.test(base + ' ' + title))
  const known = ['mal-anime:49918','mal:anime:49918','anilist:139630'].includes(catalogue)
  const season = !video || film ? 0 : positive(pref.season || plan.season || local.season || hint.season ||
    jp.match(/第\s*(\d+)\s*期/u)?.[1] || se?.[1] || norm(original).match(/(?:第\s*(\d+)\s*期)$/u)?.[1] || (known ? 6 : 0))
  const detected = file?.number || plan.number || hint.number || local.volume || local.episode || local.chapter ||
    numbered?.[1] || se?.[2] || work.part
  const number = positive(pref.part || (plan.manualNumber ? plan.number : detected))
  const axis = plan.axis || hint.axis || (video?'episode':work.kind==='Escuta' || local.chapter || numbered?.[2]==='話'?'chapter':'volume')
  const format = film ? 'Filmes' : work.kind==='Vídeo' && (season || /anilist|mal[:-]anime/.test(catalogue) ||
    /^(TV|OVA|ONA|TV_SHORT)$/i.test(meta.format || '') || hint.format==='Anime') ? 'Anime' : work.kind
  let family = base.replace(/^劇場版\s*/u,'').replace(/\s*(?:\bthe movie\b.*|final season|(?:第\s*[0-9０-９]+\s*期)|season\s+\d+|\d+(?:st|nd|rd|th) season)$/iu,'').trim() || base
  if (season > 1) family = family.replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー])\s*([0-9０-９]+)$/u,
    (full,last,n) => positive(norm(n))===season ? last : full)
  const date = meta.startDate || meta.start || meta.date || {}
  const year = positive(date.year || meta.year || String(date).slice(0,4))
  const release = year ? year*10000 + positive(date.month || String(date).slice(5,7))*100 + positive(date.day || String(date).slice(8,10)) : Infinity
  const confirmed = work.franchiseId || (!work.adaptationId && !work.personal?.group && hint.franchiseId)
  const adaptation = work.adaptationId || work.personal?.group || hint.adaptationId
  const folder = file?.folder || clean(hint.folder)
  const directory = folder && !generic.test(norm(folder)) && (file?.directory || hint.directory)
  const individual = plan.customTitle ? plan.title : file?.title || hint.individual ||
    title.match(volumePrefix)?.[2] || stem(title) || base
  const override = clean(work.personal?.shelfFamily || '')
  const label = override || (confirmed ? work.franchiseTitle || hint.franchiseTitle || family :
    adaptation ? work.adaptationTitle || hint.adaptationTitle || family : manual && manual!=='-' ? manual : family)
  const lock = override ? 'shelf:'+norm(override) : manual==='-' && !work.adaptationId ? 'single:'+work.id : confirmed ? 'franchise:'+confirmed :
    adaptation ? 'adaptation:'+adaptation : manual || plan.customTitle ? 'custom:'+norm(label) : ''
  return {work,format,axis,release,season,number:known && season===6 && !pref.part && number>=114 && number<=138 ? number-113 : number,
    title:individual, label, family:norm(label), catalogue, lock, directory, folder,
    edition:work.editionId || work.edition || plan.edition || '', marked:!!season || film && base!==family}
}
function append(map,key,row) {
  if (!map.has(key)) map.set(key,[])
  map.get(key).push(row)
}
function order(a,b) {
  return (a.format==='Filmes' ? a.release-b.release : a.season-b.season) ||
    (a.number || Infinity)-(b.number || Infinity) ||
    a.title.localeCompare(b.title,'ja',{numeric:true}) || a.work.id.localeCompare(b.work.id)
}
export function resumeOf(items) {
  const started = items.filter(w=>w.status==='Em andamento' && (w.position || w.progress))
  return started.sort((a,b)=>b.changed-a.changed)[0] ||
    items.find(w=>w.status!=='Concluída' && !w.remote && w.fileOnline!==0 && w.path) ||
    items.find(w=>w.status!=='Concluída') || items[0]
}

export function storyIndex(works, settings = []) {
  const prefs = new Map((settings || []).map(s=>[s.key,s.value]))
  const folders = new Map(), names = new Map(), groups = new Map()
  const rows = works.map(w=>describe(w,prefs))
  for (const row of rows) {
    if (row.lock) continue
    if (row.directory && row.number && row.axis==='volume') append(folders,row.directory,row)
    if (row.family && !generic.test(row.family)) append(names,row.family,row)
  }
  // Only a numbered sequence in one specific directory can override distinct book IDs.
  for (const list of folders.values()) {
    const positions = new Set(list.map(r=>r.number))
    if (positions.size < 2 || positions.size!==list.length ||
        (!list.some(r=>positions.has(r.number+1)) && !/シリーズ|series|saga/i.test(list[0].folder))) continue
    // Keep paths out of DOM keys, history and saved searches.
    const anchor = list.map(r=>r.work.id).sort()[0]
    for (const row of list) {
      row.lock='directory:'+anchor
      row.label=row.folder
    }
  }
  for (const [name,list] of names) {
    // A shared spelling alone is not a series. Require a season or an explicit film suffix.
    if (!list.some(r=>r.marked)) continue
    const films = list.filter(r=>r.format==='Filmes')
    const editions = new Map()
    for (const r of list) {
      if (r.format==='Filmes' || !r.catalogue) continue
      const key = JSON.stringify([r.format,r.season || 1])
      if (!editions.has(key)) editions.set(key,new Set())
      editions.get(key).add(r.catalogue)
    }
    for (const r of list) {
      if (r.lock || (editions.get(JSON.stringify([r.format,r.season || 1]))?.size || 0)>1) continue
      if (r.format==='Filmes' && films.length===1 && list.length===1) continue
      r.lock='series:'+name
    }
  }
  for (const r of rows) {
    const fallback = r.catalogue ? 'catalog:'+r.catalogue : r.number && r.family && !generic.test(r.family)
      ? 'local:'+r.family : 'work:'+r.work.id
    r.familyId = r.lock || fallback
    append(groups, JSON.stringify([r.familyId,r.format,r.axis]),r)
  }
  const siblings = new Map(), result = new Map()
  function finish(key, list) {
    list.sort(order)
    const first = list[0]
    const story = {key, family:first.familyId, title:first.label, format:first.format, axis:first.axis, grouped:list.length>1,
      items:list.map(r=>r.work), parts:list.map(({work,title,season,number})=>({work,title,season,number})), related:[]}
    append(siblings,first.familyId,story)
    for (const r of list) result.set(r.work.id,story)
  }
  for (const [key,list] of groups) {
    const slots = new Set()
    const conflict = list[0].format!=='Filmes' && list.some(r=>{
      if(!r.number)return false
      const slot=(r.season||1)+'/'+r.number
      if(slots.has(slot))return true
      slots.add(slot)
      return false
    })
    if (!conflict || list[0].lock.startsWith('adaptation:')) finish(key,list)
    else {
      const editions = new Map()
      for(const r of list) append(editions,r.work.adaptationId || r.edition || r.catalogue || r.work.id,r)
      for(const [edition,subset] of editions) finish(JSON.stringify([key,edition]),subset)
    }
  }
  for (const group of siblings.values()) {
    for (const story of group) story.related = group.filter(s=>s.format!==story.format)
      .map(s=>({work:resumeOf(s.items),title:s.title,format:s.format}))
  }
  return result
}
export function storyFor(w, works, settings = []) {
  return storyIndex(works,settings).get(w.id) || storyIndex([w],settings).get(w.id)
}
export function subdivisions(story, linked) {
  const bins = new Map()
  const film = story.format==='Filmes'
  const book = story.format==='Novel' || story.format==='Mangá'
  if (!film && !book && story.format!=='Anime' && !story.parts.some(x=>x.season)) return []
  for (const p of story.parts) {
    const ids = [p.work.id,p.work.linkedAudio].filter(id=>id && linked.has(id))
    if (!ids.length) continue
    if (book && !p.number) continue
    const key = film ? p.work.id : String(book ? p.number : p.season || 1)
    const title = film ? p.title : book ? (story.axis==='chapter'?'Capítulo ':'Volume ')+p.number : 'Temporada '+(p.season||1)
    if (!bins.has(key)) bins.set(key,{key,title,ids:new Set()})
    for (const id of ids) bins.get(key).ids.add(id)
  }
  return [...bins.values()]
}
