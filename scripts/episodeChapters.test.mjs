import { it, expect } from 'vitest'
import { chapterList, detectChapters, createChapterIndex, activeChapter } from '../src/episodeChapters.js'

const chapter = (title, start_time, end_time) => ({ tags: { title }, start_time, end_time })
const probe = {
  duration: 1440,
  chapters: [
    chapter('前編', 0),
    chapter('OP 2', '52.25'),
    chapter('本編', 142),
    chapter('エンディング', 1290, 1390),
    chapter('次回予告', 1380),
  ],
}
const remote = (skipType, startTime, endTime, episodeLength = 1440) => ({
  skipType,
  interval: { startTime, endTime },
  episodeLength,
})
const job = { id: 'episode', file: 'rev-1', episode: 3, mal: 123, online: true }
function store() {
  const saved = new Map()
  return {
    getItem: (k) => saved.get(k),
    setItem: (k, v) => saved.set(k, v),
    removeItem: (k) => saved.delete(k),
  }
}

it('uses named chapters and keeps both cold opens and post-credit scenes', () => {
  const marks = detectChapters(probe)
  expect(marks).toEqual([
    { source: 'file', type: 'op', start: 52.25, end: 142 },
    { source: 'file', type: 'ed', start: 1290, end: 1380 },
  ])
  expect(activeChapter(marks, 52.24)).toBeUndefined()
  expect(activeChapter(marks, 52.25)).toBe(marks[0])
  expect(activeChapter(marks, 142)).toBeUndefined()
  expect(activeChapter(marks, 1379)).toBe(marks[1])
  expect(activeChapter(marks, 1380)).toBeUndefined()
})
it('fills only missing compatible intervals, preferring the closest cut', () => {
  const local = { ...probe, chapters: probe.chapters.slice(0, 3) }
  const data = [
    remote('op', 11, 101),
    remote('ed', 1310, 1400, 1121),
    remote('ed', 1305, 1395, 1448),
    remote('ed', 1295, 1385),
  ]
  expect(detectChapters(local, data)).toEqual([
    detectChapters(probe)[0],
    { type: 'ed', start: 1295, end: 1385, source: 'aniskip' },
  ])
  expect(detectChapters(local, [remote('ed', 140, 230)])).toHaveLength(1)
})
it('does not guess from blank labels, composite sections, bad durations or malformed recaps', () => {
  const chapters = [
    'Episode 1',
    'Prologue',
    'Post-ED',
    'OP / ED',
    'OP + ED',
    'ED preview',
    '',
    'Opening',
  ].map((name, i) => chapter(name, i * 90))
  expect(
    detectChapters({ duration: 1440, chapters }, [
      remote('op', -1, 90),
      remote('ed', 1390, 1480),
      remote('recap', 0, 2),
    ]),
  ).toEqual([])
})
it('handles different languages and numbered openings', () => {
  for (const title of ['オープニング', 'Opening Credits', 'Abertura', 'OP1', 'NCOP', 'Intro', 'ＯＰ']) {
    expect(detectChapters({ duration: 800, chapters: [chapter(title, 0, 90)] })[0].type).toBe('op')
  }
  for (const title of ['エンディング', 'Ending', 'Encerramento', 'ED2', 'NCED', 'End Credits']) {
    expect(detectChapters({ duration: 800, chapters: [chapter(title, 690, 780)] })[0].type).toBe('ed')
  }
})
it('observes imports, coalesces scans, and keeps cached marks across restarts', async () => {
  const events = [],
    storage = store()
  const api = async (action, payload) => {
    events.push([action, payload])
    return probe
  }
  const index = createChapterIndex(api, storage)
  index.observe([{ ...job, id: 'old' }])
  expect(events).toHaveLength(0)
  index.observe([job])
  await Promise.all([index.analyze(job), index.analyze(job, true)])
  expect(events.map(([action]) => action)).toEqual(['episodeChapters'])
  const again = createChapterIndex(api, storage)
  expect(again.read(job).marks).toHaveLength(2)
  expect(again.read({ ...job, online: false }).marks).toHaveLength(2)
  expect(again.read({ ...job, file: 'rev-2' })).toBeUndefined()
  await again.analyze(job)
  expect(events).toHaveLength(1)
  await again.analyze(job, true)
  expect(events).toHaveLength(2)
})
it('keeps media local, requires both IDs, and retains marks when offline', async () => {
  const queries = []
  let error = false
  const api = async (action, payload) => {
    if (action === 'episodeChapters') return { duration: '1440.00', chapters: [] }
    queries.push(payload)
    if (error) throw Error()
    return { results: [remote('op', 22, 112)] }
  }
  const index = createChapterIndex(api, store())
  for (const change of [{ online: false }, { episode: 0 }, { mal: 0 }, { episode: 1.5 }]) {
    await index.analyze({ ...job, ...change }, true)
  }
  expect(queries).toHaveLength(0)
  const result = await index.analyze(job, true)
  expect(queries).toEqual([{ mal: 123, episode: 3, duration: 1440 }])
  error = true
  const retry = await index.analyze(job, true)
  expect(retry.issue).toBe('network')
  expect(retry.marks).toEqual(result.marks)
})

it('resumes an interrupted import without reprocessing other videos', async () => {
  const storage = store()
  const first = createChapterIndex(() => new Promise(() => {}), storage)
  first.observe([])
  first.observe([job])
  const seen = []
  const resumed = createChapterIndex(async (_, data) => {
    seen.push(data.id)
    return probe
  }, storage)
  resumed.observe([job, { ...job, id: 'older' }])
  await resumed.analyze(job)
  expect(seen).toEqual(['episode'])
  expect(resumed.read(job).marks).toHaveLength(2)
})

it('keeps the recap, the actual opening, both parts, credits and preview separate', () => {
  const data = {duration:1432.064,episode:2,chapters:[
    chapter('Intro',0), chapter('OP',182.974444),chapter('Part A',273.022733),
    chapter('Part B',616.032067),chapter('ED',1311.059733),chapter('PV',1401.024622)
  ]}
  const marks = detectChapters(data, [remote('recap',0.625,152.667,1430.125)])
  expect(activeChapter(marks,139).type).toBe('recap')
  expect(activeChapter(marks,160)).toBeUndefined()
  expect(activeChapter(marks,206).type).toBe('op')
  expect(activeChapter(marks,274)).toBeUndefined()
  const local = detectChapters(data)
  expect(activeChapter(local,139).type).toBe('recap')
  expect(activeChapter(local,206).type).toBe('op')
  expect(chapterList(data,local).map(s=>s.label)).toEqual(['Recapitulação','Abertura','Parte 1','Parte 2','Encerramento','Prévia'])
  expect(detectChapters({...data,episode:1})[0].type).toBe('op')
  for (const title of ['Previously on', 'Recap', 'Recapitulação', '前回までのあらすじ']) {
    expect(detectChapters({duration:1440,chapters:[chapter(title,0,86),chapter('OP',86,176)]}).map(m=>m.type)).toEqual(['recap','op'])
  }
})

it('checks for an exact recap even with both songs and an estimated lead-in', async () => {
  const index = createChapterIndex(async (action,payload)=>{
    if (action==='episodeChapters') return {duration:1440,chapters:[chapter('Intro',0),chapter('OP',183,273),chapter('ED',1310,1400)]}
    expect(payload.anilist).toBe(100)
    return {results:[remote('recap',0,153)]}
  },store())
  const report=await index.analyze({...job,mal:undefined,anilist:100})
  expect(report.marks[0]).toMatchObject({type:'recap',source:'aniskip',end:153})
  expect(report.sections.map(s=>s.label)).toEqual(['Recapitulação','Introdução','Abertura','Encerramento'])
})

it('distinguishes numbered sections only with two acts and matching theme durations',()=>{
  const probe={duration:1430,episode:6,chapters:[0,46,136,226,760,1310,1400].map((s,i)=>chapter('Chapter 0'+(i+1),s))}
  expect(detectChapters(probe)).toEqual([])
  probe.chapters[1].start_time=38
  const marks=detectChapters(probe)
  expect(marks.map(m=>m.source)).toEqual(['estimate','estimate','estimate'])
  expect(chapterList(probe,marks).map(m=>m.label)).toEqual(['Introdução','Recapitulação','Abertura','Parte 1','Parte 2','Encerramento','Prévia'])
  expect(detectChapters(probe,[remote('op',137,227,1430)]).find(m=>m.type==='op').source).toBe('aniskip')
  expect(detectChapters({...probe,episode:1}).some(m=>m.type==='recap')).toBe(false)
})
it('understands prefixed titles, full-width letters and Japanese acts',()=>{
  const titles=['01 - アバン','02. 前回の話','Chapter 03 - ＯＰ','Ａパート','本編B','ＥＤ','次回予告']
  const probe={duration:1430,chapters:[0,60,120,210,730,1310,1400].map((s,i)=>chapter(titles[i],s))}
  expect(chapterList(probe,detectChapters(probe)).map(m=>m.label)).toEqual(['Introdução','Recapitulação','Abertura','Parte 1','Parte 2','Encerramento','Prévia'])
})

it('checks legacy duration locally once per revision without blocking normal analysis',async()=>{
  const calls=[]
  const index=createChapterIndex(async name=>{
    calls.push(name)
    return name==='episodeChapters'?{duration:'1440',chapters:[]}:{found:false}
  },store())
  const [a,b]=await Promise.all([index.history(job),index.history(job)])
  expect(a.duration).toBe(1440)
  expect(b).toBe(a)
  expect(index.read(job)).toBeUndefined()
  expect(calls).toEqual(['episodeChapters'])
  await index.analyze(job)
  expect(calls).toEqual(['episodeChapters','episodeChapters','skipTimes'])
  await index.history(job)
  expect(calls).toHaveLength(3)
  await index.history({...job,file:'rev-2'})
  expect(calls).toHaveLength(4)
})
