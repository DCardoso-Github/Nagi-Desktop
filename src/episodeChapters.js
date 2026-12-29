// Shared by Nagi Desktop and Android. All times are seconds on the video clock.
const names = {op:'Abertura', ed:'Encerramento', recap:'Recapitulação', preview:'Prévia', intro:'Introdução', scene:'Cena pós-créditos'}
export const chapterName = type => names[type] || 'Capítulo'
export const activeChapter = (marks, time) => marks.find(m => time >= m.start && time < m.end)

function cleanTitle(title) {
  return title.normalize('NFKC').toLowerCase().trim()
    .replace(/^[\[(【「]\s*/, '')
    .replace(/^(?:(?:chapter|cap[ií]tulo|チャプター|ch)\s*)?\d+\s*[.:\-–_\])】 ]+\s*/, '')
    .replace(/[._–]+/g,' ').trim()
}
function classify(s) {
  if (/(?:op|opening)\s*[+/&]\s*(?:ed|ending)/.test(s)) return
  if (/recap|previously|last time|resumo|anteriormente|episódio anterior|前回|あらすじ|これまでの|振り返り|^digest\b/.test(s)) return 'recap'
  if (/preview|next (?:ep\b|episode|time)|^pv\b|próximo episódio|prévia|予告|^次回/.test(s)) return 'preview'
  if (/post[- ]?(?:ed|credit)|after credits|pós[- ]?créditos|cパート|^part(?:e)? c\b/.test(s)) return 'scene'
  if (/^(?:intro|introduction|introdução|prologue|prólogo|avant|pre[- ]?(?:op|opening)|cold open|teaser)(?=$|[^a-z])|^(?:アバン|プロローグ|導入)/.test(s)) return 'intro'
  if (/^(?:(?:nc)?op|opening|abertura)(?=$|[^a-z])|^(?:オープニング|主題歌\(op)/.test(s)) return 'op'
  if (/^(?:(?:nc)?ed|ending|outro|encerramento|créditos finais|end credits)(?=$|[^a-z])|^エンディング/.test(s)) return 'ed'
}
function partName(s) {
  if (/^(?:本編\s*|part(?:e)?[- ]*)?(?:a|0?1)(?:パート|\s+part)?$|^前半$/.test(s)) return 'Parte 1'
  if (/^(?:本編\s*|part(?:e)?[- ]*)?(?:b|0?2)(?:パート|\s+part)?$|^後半$/.test(s)) return 'Parte 2'
}
// A numbered chapter alone says nothing about the scene. Require a pair of
// theme-length sections surrounding two long acts before estimating any skips.
function inferSections(rows,probe) {
  const d=+probe.duration
  if (!(d>=960 && d<=2100) || rows.length<4 || rows.length>9) return
  const song=(r,type)=>r.type===type || (r.generic && Math.abs(r.end-r.start-90)<=5)
  const openings=rows.filter(r=>r.start<=300 && song(r,'op'))
  const endings=rows.filter(r=>r.end>=d-180 && song(r,'ed'))
  if(openings.length!==1||endings.length!==1)return
  const op=openings[0],ed=endings[0]
  const acts=rows.filter(r=>r.start>=op.end && r.end<=ed.start && r.end-r.start>=150)
  if(acts.length!==2 || acts.some(r=>r.type!=='part'))return
  const infer=(r,type,label=chapterName(type))=>{
    if(r?.generic)Object.assign(r,{type,label,source:'estimate'})
  }
  infer(op,'op')
  infer(ed,'ed')
  acts.forEach((r,n)=>infer(r,'part','Parte '+(n+1)))
  const before=rows.slice(0,rows.indexOf(op))
  if(before.length===1)infer(before[0],'intro')
  if(before.length===2 && probe.episode>1 && before[0].end<=120 && before[1].end-before[1].start>=35){
    infer(before[0],'intro')
    infer(before[1],'recap')
  }
  const last=rows.at(-1)
  if(last.start>=ed.end && Math.abs(last.end-d)<2 && last.end-last.start<=35 && last.end-last.start>=8)infer(last,'preview')
}

function fileSections(probe) {
  const rows = (probe.chapters || []).filter(c => c?.start_time != null && Number.isFinite(+c.start_time) && +c.start_time >= 0)
    .sort((a,b) => a.start_time - b.start_time)
  const sections=rows.flatMap((c,i) => {
    const start = +c.start_time
    const next = Number(rows[i+1]?.start_time ?? probe.duration)
    const end = Math.min(+c.end_time || next, next || Infinity, +probe.duration || Infinity)
    if (!Number.isFinite(end) || end <= start) return []
    const title = String(c.tags?.title || '').trim().slice(0,120)
    const s=cleanTitle(title)
    const generic=/^(?:(?:chapter|cap[ií]tulo|チャプター|ch|part(?:e)?)\s*[-#:]?\s*)?\d*$/i.test(s)
    const type = classify(s) || 'part'
    const label = type === 'part' ? (!generic && partName(s)) || title.replace(/^part\s+/i,'Parte ') || ('Capítulo '+(i+1)) : chapterName(type)
    return [{type, label, start, end, source:'file',generic}]
  })
  inferSections(sections,probe)
  return sections.map(({generic,...row})=>row)
}

function insert(marks, type, start, end, duration, source) {
  if (!['op','ed','recap'].includes(type) || !Number.isFinite(start) || !Number.isFinite(end) ||
      start < 0 || end - start < 5 || end - start > (type === 'recap' ? 480 : 240) ||
      (duration > 0 && (end > duration + 1 || end - start >= duration * .8))) return
  if (marks.some(m => m.type === type || (start < m.end && end > m.start))) return
  marks.push({type, start, end: duration > 0 ? Math.min(duration, end) : end, source})
}

export function detectChapters(probe, remote = []) {
  const duration = Number(probe.duration) || 0
  const rows = fileSections(probe)
  const marks = []
  // Explicit song markers always win over an ambiguous "Intro" or "Outro".
  for (const row of rows) if(row.source==='file')insert(marks,row.type,row.start,row.end,duration,'file')
  if (duration > 0 && Array.isArray(remote)) {
    const delta = row => Math.abs(Number(row.episodeLength) - duration)
    for (const row of remote.filter(r => r?.interval && delta(r) <= 15).sort((a,b) => delta(a) - delta(b))) {
      let {startTime:start, endTime:end} = row.interval
      if (row.skipType === 'recap') {
        const op = marks.find(m => m.type === 'op')
        if (op && end > op.start && end <= op.start+2) end = op.start
      }
      insert(marks, row.skipType, start, end, duration, 'aniskip')
    }
  }
  for(const row of rows)if(row.source==='estimate')insert(marks,row.type,row.start,row.end,duration,'estimate')
  const intro = rows[0]
  if (intro?.type === 'intro' && /^intro(?:dução)?$/i.test(String(probe.chapters?.find(c => +c.start_time===intro.start)?.tags?.title).trim())) {
    const op = marks.find(m => m.type === 'op')
    // Never turn a cold open into the theme song. A long lead-in in a
    // subsequent episode is only an estimate, superseded by an exact recap.
    if (op && probe.episode > 1 && intro.start < 2 && intro.end >= 120 && Math.abs(op.start-intro.end)<1) {
      insert(marks,'recap',intro.start,intro.end,duration,'estimate')
    } else if (!op && Math.abs(intro.end-intro.start-90)<=5) {
      insert(marks,'op',intro.start,intro.end,duration,'estimate')
    }
  }
  return marks.sort((a,b) => a.start - b.start)
}

// Split the navigation list around skips. Other sections remain navigable,
// but never offer to skip ordinary scenes, previews or post-credits.
export function chapterList(probe, marks) {
  let parts = fileSections(probe).filter(p=>p.source!=="estimate" || !["op","ed","recap"].includes(p.type))
  for (const m of marks) {
    parts = parts.flatMap(p => {
      if (p.end <= m.start || p.start >= m.end) return [p]
      const left = p.start < m.start-1 ? [{...p,end:m.start}] : []
      const right = p.end > m.end+1 ? [{...p,start:m.end}] : []
      return [...left,...right]
    })
  }
  return [...parts,...marks.map(m=>({...m,label:chapterName(m.type)}))].sort((a,b)=>a.start-b.start)
}

const prefix = 'nagi:op-ed:2:'
const signature = job => JSON.stringify([3, job.file, job.mal || 0, job.episode || 0, job.anilist || 0])
export function createChapterIndex(invoke, storage) {
  const memory = new Map(), pending = new Map(), listeners = new Set()
  const waiting = id => prefix + 'waiting:' + id
  let tail = Promise.resolve()
  function read(job) {
    const key = prefix + job.id
    let item = memory.get(key)
    if (!item) {
      try { item = JSON.parse(storage.getItem(key)) } catch { /* Storage may be unavailable. */ }
    }
    if (item?.sig === signature(job) && Array.isArray(item.marks)) return item
  }
  function emit() { for (const fn of listeners) fn() }
  async function run(job,transient=false) {
    const previous = read(job)
    let probe
    try {
      probe = await invoke('episodeChapters', {id:job.id, src:job.src})
      if (!probe || !Array.isArray(probe.chapters)) throw Error()
    } catch {
      return {marks:previous?.marks || [], issue:'file'}
    }
    probe = {...probe, episode:job.episode}
    const duration = Number(probe.duration)
    let marks = detectChapters(probe), issue
    if ((marks.some(m=>m.source==="estimate") || !marks.some(m=>m.type==="op") || !marks.some(m=>m.type==="ed") || (fileSections(probe).some(p=>p.type==="intro") && !marks.some(m=>m.type==="recap" && m.source==="file"))) && job.online && (job.mal > 0 || job.anilist > 0) && job.episode > 0 &&
        Number.isSafeInteger(job.mal || job.anilist) && Number.isSafeInteger(job.episode) && duration > 0) {
      try {
        const data = await invoke('skipTimes', {...(job.mal ? {mal:job.mal} : {anilist:job.anilist}), episode:job.episode, duration})
        if (!Array.isArray(data?.results) && data?.found !== false) throw Error()
        marks = detectChapters(probe, data.results)
      } catch {
        issue = 'network'
        marks = detectChapters(probe,(previous?.marks || []).filter(m=>m.source==='aniskip').map(m=>({
          skipType:m.type,episodeLength:duration,interval:{startTime:m.start,endTime:m.end}
        })))
      }
    }
    const item = {sig:signature(job), duration, original:fileSections(probe), marks, sections:chapterList(probe,marks), issue}
    if(transient)return item
    const key = prefix + job.id
    try {
      storage.setItem(key, JSON.stringify(item))
      memory.delete(key)
    } catch {
      memory.set(key,item)
    }
    emit()
    return item
  }
  function analyze(job, force = false) {
    const key = job.id + ':' + signature(job)
    if (pending.has(key)) return pending.get(key)
    const cached = read(job)
    if (!force && cached && !cached.issue) return Promise.resolve(cached)
    // Keep a small receipt so closing the app during a batch does not abandon
    // the remaining episodes. Never enqueue unrelated titles on first launch.
    try { storage.setItem(waiting(job.id),signature(job)) } catch {}
    const request = tail.then(() => run(job)).finally(() => {
      pending.delete(key)
      try {
        if (storage.getItem(waiting(job.id)) === signature(job)) storage.removeItem(waiting(job.id))
      } catch {}
    })
    pending.set(key,request)
    tail = request.catch(() => {})
    return request
  }
  // The initial snapshot is the pre-existing library. Only additions, changed
  // files and newly identified episodes enter the background queue.
  let baseline
  function observe(jobs) {
    const next = new Map(jobs.map(job => [job.id,signature(job)]))
    for (const job of jobs) {
      if (!baseline) {
        try {
          if (storage.getItem(waiting(job.id)) === next.get(job.id)) void analyze(job, true)
        } catch {}
      } else if (baseline.get(job.id) !== next.get(job.id)) void analyze(job)
    }
    baseline = next
  }
  function subscribe(fn) {
    listeners.add(fn)
    return () => {listeners.delete(fn)}
  }
  // Old sessions can lack duration. Probe one local file at a time, independently
  // of the interactive queue, without using the network or overwriting its cache.
  const local = new Map()
  let historyTail = Promise.resolve()
  function history(job) {
    const cached = read(job)
    if(cached?.duration>0)return Promise.resolve(cached)
    const sig=signature(job)
    if(local.get(job.id)?.sig!==sig){
      const report=historyTail.then(()=>run({...job,online:false},true))
      local.set(job.id,{sig,report})
      historyTail=report.catch(()=>{})
    }
    return local.get(job.id).report
  }
  return {read, analyze, observe, subscribe, history}
}
