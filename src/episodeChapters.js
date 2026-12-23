// Shared by Nagi Desktop and Android. All times are seconds on the video clock.
const types = ['op', 'ed']
export const chapterName = type => type === 'op' ? 'Abertura' : 'Encerramento'
export const activeChapter = (marks, time) => marks.find(m => time >= m.start && time < m.end)

function classify(title) {
  const s = String(title || '').normalize('NFKC').trim().toLowerCase()
    .replace(/^(?:chapter\s*)?\d+\s*[.:\-–_]\s*/, '')
  if (/(?:preview|recap|next episode|予告|prologue|avant|pre[- ]?op|post[- ]?ed)/.test(s)) return
  const op = /^(?:[\[(【「]\s*)?(?:(?:nc)?op|opening|intro|introdução|abertura)(?=$|[^a-z])|^(?:オープニング|主題歌[（(]op)/.test(s)
  const ed = /^(?:[\[(【「]\s*)?(?:(?:nc)?ed|ending|outro|encerramento|créditos finais|end credits)(?=$|[^a-z])|^エンディング/.test(s)
  if ((op && ed) || /(?:op|opening)\s*[+/&]\s*(?:ed|ending)/.test(s)) return
  return op ? 'op' : ed ? 'ed' : undefined
}

function insert(marks, type, start, end, duration, source) {
  if (!types.includes(type) || !Number.isFinite(start) || !Number.isFinite(end) ||
      start < 0 || end - start < 5 || end - start > 240 ||
      (duration > 0 && (end > duration + 1 || end - start >= duration * .8))) return
  if (marks.some(m => m.type === type || (start < m.end && end > m.start))) return
  marks.push({type, start, end: duration > 0 ? Math.min(duration, end) : end, source})
}

export function detectChapters(probe, remote = []) {
  const duration = Number(probe.duration) || 0
  const rows = (probe.chapters || []).filter(c => c.start_time != null && Number(c.start_time) >= 0)
    .sort((a, b) => Number(a.start_time) - Number(b.start_time))
  const marks = []
  for (let i = 0; i < rows.length; i++) {
    const c = rows[i], start = Number(c.start_time)
    const next = Number(rows[i + 1]?.start_time) || duration
    const end = Number(c.end_time) || next
    // Never run into the next chapter, which can contain a post-credits scene.
    insert(marks, classify(c.tags?.title), start, next > 0 ? Math.min(end, next) : end, duration, 'file')
  }
  if (duration > 0 && Array.isArray(remote)) {
    const delta = row => Math.abs(Number(row.episodeLength) - duration)
    for (const row of remote.filter(r => r?.interval && delta(r) <= 15).sort((a,b) => delta(a) - delta(b))) {
      insert(marks, row.skipType, row.interval.startTime, row.interval.endTime, duration, 'aniskip')
    }
  }
  return marks.sort((a,b) => a.start - b.start)
}

const prefix = 'nagi:op-ed:1:'
const signature = job => JSON.stringify([job.file, job.mal || 0, job.episode || 0])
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
  async function run(job) {
    const previous = read(job)
    let probe
    try {
      probe = await invoke('episodeChapters', {id:job.id, src:job.src})
      if (!probe || !Array.isArray(probe.chapters)) throw Error()
    } catch {
      return {marks:previous?.marks || [], issue:'file'}
    }
    const duration = Number(probe.duration)
    let marks = detectChapters(probe), issue
    if (marks.length < 2 && job.online && job.mal > 0 && job.episode > 0 &&
        Number.isSafeInteger(job.mal) && Number.isSafeInteger(job.episode) && duration > 0) {
      try {
        const data = await invoke('skipTimes', {mal:job.mal, episode:job.episode, duration})
        if (!Array.isArray(data?.results) && data?.found !== false) throw Error()
        marks = detectChapters(probe, data.results)
      } catch {
        issue = 'network'
        for (const m of previous?.marks || []) {
          if (m.source === 'aniskip') insert(marks,m.type,m.start,m.end,duration,m.source)
        }
      }
    }
    const item = {sig:signature(job), marks, issue}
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
  return {read, analyze, observe, subscribe}
}
