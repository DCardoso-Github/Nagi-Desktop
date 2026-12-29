import './design/readingStage.css'
import {Ellipsis, Timer} from 'lucide-react'
import {desktopQueue} from './Playlists'
import {Exchange} from './Exchange'
import {playerQueue,type Controller} from './queueView.js'
import {checkpoint,restoreRange} from './playQueue.js'
import {coverOf} from './Artwork'
import { Evidence } from './collectionV2.js'
import {NextPart} from './NextPart'
import {Companion} from './Companion'
import {PanelRightOpen} from 'lucide-react'
import {pinPanel,adaptiveNotes,type Pinned} from './sidePanel'
import './readerLab.css'
import {bubbleIssue,sequence as seriesSequence} from './preparation'
import { Crosshair, Scissors, Check as CueCheck } from 'lucide-react'
import { captionAt } from './practiceLab'
import { observer } from './studyPlan'
import { course, wordKnowledge } from './jlpt'
import { ChapterTools, SkipChapter, useReport } from './ChapterControls'
import {registerReading} from './WindowBehavior'
import { SubtitleTiming, useSubtitleTiming } from './SubtitleTiming'
import { adjacentCue } from './subtitleSync'
import { phrases } from './japaneseCaption'
import { BookOptions, PlaybackOptions } from './ReaderPanels'
import { clipOrigin, clipWindow, joinedCues, selectLine, validClip, type Bounds } from './subtitleRange'
import { finishCaptures } from './core'
import { playMedia, pauseMedia, creditedTime, finished } from './audioFocus'
import { NovelReader, BookBar } from './NovelReader'
import { preparePanel, renderPanel, type PanelDraft, type Target as PanelTarget } from './panelCrop'
import { speechMargins } from './subtitleRange'
import { ClipSelection, useClipFrame } from './ClipSelection'
import { ReaderSearch } from './ReaderSearch'
import { ReaderPreview, type Preview } from './ReaderPreview'
import { normalized as readerKey, recapWindow, passageCursor, resolvePosition, type PassageHit } from './readerContext'
import { Search } from 'lucide-react'
import { decision, plannedTitle } from './partPlan'
import './readerFlow.css'
import { MangaReader } from './MangaReader'
import { Mpv, type Transport } from './Mpv'
import { Bookmark, ScanText, ChartNoAxesCombined, AudioLines, Pause } from 'lucide-react'
import { MarkList, Scan, SyncEditor, Inspector, storeNote, type Info } from './Sessions'
import { type Hit } from './language'
import { useEffect, useMemo, useRef, useState } from 'react'
import { activeRows, listeningCues, type ChapterSub } from './narration'
import {
  PanelRight,
  ListMusic,
  Headphones,
  Clapperboard,
  ArrowLeft,
  Repeat,
  Settings2,
  Captions,
  Volume2,
  BookOpen,
} from 'lucide-react'
import {
  call,
  choose,
  ext,
  url,
  parseSubs,
  subs,
  time,
  pic,
  plainText,
  notifyError,
  type Capture,
  type Work,
  type Cue,
} from './core'
import { type Services, CaptureDialog } from './ui'
import { Type, Maximize, X, MonitorPlay, LoaderCircle } from 'lucide-react'
import { styleLook, useLook } from './Appearance'
import {
  TrackMenu,
  initialTracks,
  seriesTracks,
  rememberTrack,
  type Stream,
  type SubChoice,
  japanese,
  trackDetails,
} from './Tracks'
import { Player } from './Player'
import { type Layout } from './manga'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'

type Opened = {
  path: string
  sub?: string
  external?: string
  content?: string
  streams?: Stream[]
  linked?: Cue[]
  chapterSubs?: ChapterSub[]
}
import { ReadingMeter } from './immersionStats'
type Page = { src: string; text: string[]; bubbles?: import('./book').Bubble[] }
export function Reader({ work: w, api, exit, initialPosition, autoPlay }: { autoPlay?:boolean;work: Work; api: Services; exit: () => void; initialPosition?: number|null }) {
  const chapterReport = useReport(w, api.db, true)
  const startAt = initialPosition != null && initialPosition >= 0 ? initialPosition : Math.max(0,w.position)
  const [search, setSearch] = useState({ query: '', result: 0 })
  const [utilities, setUtilities] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const previewRef = useRef<Preview|undefined>(undefined)
  const sequence = useRef(0)
  const listening = w.kind === 'Escuta',
    timed = listening || w.kind === 'Vídeo',
    comic = w.kind === 'Mangá'
  const plan=useMemo(()=>decision(w),[w])
  const displayName=plan?plannedTitle(plan,w.kind):w.title
  const scope='.'+seriesSequence(w).key
  const [bookLook, bookPatch] = useLook('book',scope)
  const [subLook, subPatch] = useLook('captions',scope)
  const [hidden, hideText] = useState(false)
  const [external, setExternal] = useState('')
  const [selected, selectSub] = useState<SubChoice>('auto')
  const [drawer, openDrawer] = useState<'tracks' | 'options' | 'appearance' | ''>('')
  const [preparing, prepare] = useState('Abrindo a obra…')
  const [converted, progressTo] = useState(0)
  useEffect(() => {
    if (!timed) return
    const stop = listen<{ id: string; seconds: number }>('playback-progress', ({ payload }) => {
      if (payload.id === w.id) progressTo(payload.seconds)
    })
    return () => {
      void stop.then((unlisten) => unlisten())
    }
  }, [timed, w.id])
  const [changingSub, loadingSub] = useState(false)
  const resume = useRef(!!autoPlay)
  const forced = useRef(false)
  const automaticCues = useRef<Cue[]>([])
  const [ready, load] = useState(false),
    [err, error] = useState(''),
    [src, setSrc] = useState(''),
    [originalCues, setCues] = useState<Cue[]>([]),
    [lines, setLines] = useState<string[]>([])
  const timing = useSubtitleTiming(w.id, selected, originalCues)
  const cues = timing.cues
  const [layout, setLayout] = useState<{
    chapters: { title: string; line: number }[]
    ruby: Record<number, import('./book').RubyNote[]>
    art: Record<number, string[]>
  }>()
  const [furigana, toggleRuby] = useState(localStorage.getItem('novel.ruby') !== 'no')
  const [margin, setMargin] = useState(Number(localStorage.getItem('novel.margin') ?? 6))
  const [dim, setDim] = useState(localStorage.getItem('novel.focus') === 'yes')
  const [quiet, idle] = useState(false)
  const novel = !comic && !timed
  useEffect(() => {
    if (!novel) return
    let timer: number
    const active = () => {
      idle(false)
      clearTimeout(timer)
      timer = window.setTimeout(() => idle(true), 2700)
    }
    active()
    window.addEventListener('nagi-wake-reader', active)
    window.addEventListener('pointermove', active)
    window.addEventListener('pointerdown', active)
    window.addEventListener('keydown', active)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('nagi-wake-reader', active)
      window.removeEventListener('pointermove', active)
      window.removeEventListener('pointerdown', active)
      window.removeEventListener('keydown', active)
    }
  }, [novel])
  const [pinned,pin]=useState(false)
  const [adaptive,adapt]=useState(true)
  const dock=useRef<HTMLElement>(null)
  const pane=useRef<Pinned|null>(null)
  const lex=useMemo(()=>pinned?wordKnowledge(api.db):undefined,[pinned,api.db.cards,api.db.settings])
  const [pages, setPages] = useState<Page[]>([]),
    [i, page] = useState(Math.floor(startAt)),
    [t, seconds] = useState(startAt),
    [repeating, repeat] = useState(false),
    [beforeMargin, setBefore] = useState(speechMargins.lead),
    [afterMargin, setAfter] = useState(speechMargins.tail),
    [switching, switchTrack] = useState(false)
  const loop = useRef<Cue | null>(null)
  const resumeAt = useRef(startAt)
  const manualClip = beforeMargin !== speechMargins.lead || afterMargin !== speechMargins.tail
  const padded = (c: Cue) => clipWindow(c, delay, beforeMargin, afterMargin,screen.current?.duration)
  const margins={lead:beforeMargin,tail:afterMargin,before:setBefore,after:setAfter}
  const [dialog, edit] = useState<{ cap: Capture; panelDraft?:PanelDraft; anchor?: HTMLElement; fromSelection:boolean; serial: number } | null>(null),
    [delay, setDelay] = useState(0),
    [audio, setAudio] = useState(0),
    [streams, setStreams] = useState<Stream[]>([])
  const [body, write] = useState(''),
    [vertical, orient] = useState(false),
    [font, size] = useState(bookLook.size),
    [cover, showCover] = useState('')
  useEffect(() => size(bookLook.size), [bookLook.size])
  const [pdf, documentPDF] = useState<import('pdfjs-dist').PDFDocumentProxy | null>(null)
  const [panel, transcribe] = useState(false)
  const closeDrawer = () => openDrawer('')
  const toggleDrawer = (name: 'tracks' | 'options' | 'appearance') => {
    openDrawer(drawer === name ? '' : name)
    if (!listening) transcribe(false)
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.defaultPrevented || e.isComposing ||
        document.querySelector('dialog[open],[role=dialog],.minipop') ||
        document.querySelector('select:open')
      )
        return
      if(e.key === 'Escape' && utilities){
        e.preventDefault()
        document.getElementById('reader-utilities')?.hidePopover()
        return
      }
      if(e.ctrlKey&&!e.altKey&&e.code==='KeyF'&&ready){
        e.preventDefault()
        closeDrawer()
        document.getElementById('reader-utilities')?.hidePopover()
        selectTool('search')
        return
      }
      if (e.key === 'Escape' && (drawer || panel)) {
        e.preventDefault()
        closeDrawer()
        transcribe(false)
      } else if (
        e.code === 'KeyT' &&
        timed &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !(e.target instanceof HTMLElement && e.target.matches('input,select,textarea'))
      ) {
        closeDrawer()
        transcribe(!panel)
      }
    }
    function outside(e: PointerEvent) {
      if (!(e.target instanceof Element)) return
      if (e.target.closest('.pages,.cinema video,.native-frame,.listening,.comic')) closeDrawer()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', outside)
    }
  }, [panel, drawer, timed, ready, utilities])
  const screen = useRef<Transport | null>(null),
    image = useRef<HTMLImageElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const key = useRef(api.db.readerSession ?? crypto.randomUUID()),
    progress = useRef(startAt),
    active = useRef(0),
    last = useRef(Date.now()),
    handler = useRef<ReturnType<typeof setInterval> | null>(null),
    busy = useRef(false)
  const [tool, show] = useState(''),
    [info, assign] = useState<Info>({}),
    [duration, setDuration] = useState(0),
    [scanSrc, scan] = useState(''),
    [cropped, cut] = useState('')
  const [loaded, complete] = useState(false)
  const [autoText, setAutoText] = useState<Record<number, string>>({})
  const currentAuto = autoText[i]
  const [detected, setDetected] = useState<{ page: number; layout: Layout } | null>(null)
  const [editingBubble, setEditingBubble] = useState<number | null>(null)
  const importedBoxes = useMemo(()=> {
    const bs=pages[i]?.bubbles
    return bs?.length?{width:image.current?.naturalWidth||0,height:image.current?.naturalHeight||0,
      bubbles:bs.map(b=>({...b,confidence:null,glyphs:[],corrected:false}))} as Layout:undefined
  },[pages,i,loaded,ready])
  const boxes = detected?.page === i ? detected.layout : undefined
  const editable = boxes || importedBoxes
  const bubble = editingBubble !== null ? editable?.bubbles[editingBubble] : undefined
  const boundary = useRef(0)
  const audition = useRef<{origin:number; s:number; e:number; loop:boolean} | null>(null)
  const [listeningClip, setListeningClip] = useState(false)
  const [captionQuery,findCaption]=useState('')
  const normalizedQuery=readerKey(captionQuery)
  const visibleCues=useMemo(()=>cues.flatMap((a,n)=>
    !normalizedQuery || readerKey(a.body).includes(normalizedQuery) ? [{a,n}] : []
  ),[cues,normalizedQuery])
  const [loopClip,setLoopClip] = useState(false)
  const popSerial = useRef(0)
  const hovering = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(hovering.current), [])
  const [pauseOnEnd, changePause] = useState(false)
  const note = async (field: string, value: unknown) => {
    await storeNote(w, field, value)
    assign((prev) => ({ ...prev, [field]: value }))
  }
  const selectTool = (x: string) => {
    pauseMedia(screen.current)
    boundary.current = 0
    show(x)
  }
  const close = () => selectTool('')
  const sample = (s: number, e: number) => {
    const v = screen.current
    if (!v) return
    boundary.current = e
    v.currentTime = s
    playMedia(v).catch((e) => api.msg(notifyError(e)))
  }
  const activeAudio = timed ? src : info.audio ? url(info.audio) : ''
  const [chapterIndex, setChapterIndex] = useState(0)
  const [follow, following] = useState(true)
  const narration = useMemo(() => activeRows(info.sync, info.syncMeta), [info.sync, info.syncMeta])
  function jumpBook(n: number) {
    page(n)
    const row = narration?.[n]
    if (follow && screen.current && row) screen.current.currentTime = row.s
  }
  useEffect(() => {
    if (timed || comic) return
    let alive = true
    async function onReady(ev: Event) {
      if ((ev as CustomEvent<string>).detail !== w.id) return
      try {
        const r = await call<{
          audio?: string
          chapters: Info['chapters']
          items: { field: string; value: string }[]
        }>('annotations', { work: w.id })
        const fields = Object.fromEntries(r.items.map((x) => [x.field, JSON.parse(x.value)]))
        if (alive)
          assign((old) => ({
            ...old,
            audio: r.audio,
            chapters: r.chapters,
            sync: fields.sync,
            syncMeta: fields.syncMeta,
          }))
      } catch (e) {
        if (alive) api.msg(notifyError(e))
      }
    }
    window.addEventListener('nagi-jobs', onReady)
    return () => {
      alive = false
      window.removeEventListener('nagi-jobs', onReady)
    }
  }, [w.id, timed, comic])
  useEffect(() => {
    let alive = true
    call<{
      audio?: string
      chapters: Info['chapters']
      pages: { number: number; body: string }[]
      items: { field: string; value: string }[]
    }>('annotations', { work: w.id })
      .then((r) => {
        if (!alive) return
        const next: Info = {
          audio: r.audio,
          chapters: r.chapters,
          ...Object.fromEntries(r.items.map((row) => [row.field, JSON.parse(row.value)])),
        }
        if (r.pages.length) setAutoText(Object.fromEntries(r.pages.map((p) => [p.number, p.body])))
        if (next.reading) {
          size(next.reading.font)
          orient(next.reading.vertical)
        }
        assign(next)
        complete(true)
      })
      .catch((e) => api.msg(notifyError(e)))
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    if (!timed && ready && loaded && !comic) {
      const h = setTimeout(() => {
        storeNote(w, 'reading', { font, vertical }).catch((e) => api.msg(notifyError(e)))
      }, 250)
      return () => clearTimeout(h)
    }
  }, [loaded, ready, font, vertical])
  useEffect(() => {
    if (ready && listening && info.sync?.length) setCues(info.sync)
  }, [info.sync, ready])
  useEffect(() => {
    if (comic) {
      write(info.ocr?.[i] ?? (pages[i]?.text.length || boxes?.bubbles.length ? '' : currentAuto || ''))
      cut('')
      setEditingBubble(null)
    }
  }, [i, loaded, currentAuto, pages, boxes])
  useEffect(() => {
    if (!comic) return
    let alive = true
    const onPage = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (detail.work !== w.id) return
      setAutoText((prev) => ({ ...prev, [detail.page]: detail.body }))
      if (detail.page === i) {
        alive = false
        setDetected(detail.layout ? { layout: detail.layout, page: i } : null)
      }
    }
    window.addEventListener('nagi-page', onPage)
    call<Layout | null>('pageLayout', { work: w.id, page: i })
      .then((layout) => {
        if (alive) setDetected(layout ? { page: i, layout } : null)
      })
      .catch((e) => api.msg(notifyError(e)))
    return () => {
      alive = false
      window.removeEventListener('nagi-page', onPage)
    }
  }, [comic, w.id, i])
  useEffect(() => {
    if (!ready || !timed || cues.length) return
    let active = true
    const updateSubtitle = async (ev: Event) => {
      if ((ev as CustomEvent<string>).detail !== w.id) return
      try {
        const f = await call<Opened>('openWork', { id: w.id })
        if (active && (f.sub || f.linked?.length || f.chapterSubs?.length)) {
          const next = listeningCues(f)
          automaticCues.current = !f.external && selected === 'auto' ? next : []
          if (f.external) {
            setExternal(f.external)
            selectSub('external')
          }
          setCues((prev) => (prev.length ? prev : next))
        }
      } catch (e) {
        if (active) api.msg(notifyError(e))
      }
    }
    window.addEventListener('nagi-jobs', updateSubtitle)
    return () => {
      active = false
      window.removeEventListener('nagi-jobs', updateSubtitle)
    }
  }, [ready, cues.length, selected])

  const numPages = pdf?.numPages ?? pages.length
  const index = cues.findIndex((c) => t >= c.s + delay && t < c.e + delay)
  const cue = cues[index]
  const [caption,setCaption]=useState('normal')
  const [showLine,revealLine]=useState(-1)
  const [mask,setMask]=useState(false)
  useEffect(()=>{revealLine(-1)},[index,caption,cues])
  const vocab=useMemo(()=>caption==='novel'?wordKnowledge(api.db):undefined,[caption,api.db])
  const shown=useMemo(()=>captionAt(caption,cues,index,t-delay,showLine,vocab),
    [caption,cues,index,caption==='after'?t:0,delay,showLine,vocab])
  const [bounds, markLines] = useState<Bounds>()

  const initialMark=useRef(w.playback?.selection)
  useEffect(()=>{
    if(!cues.length)return
    const range=restoreRange(cues,initialMark.current)
    if(range)initialMark.current=undefined
    markLines(range)
  },[cues,w.id])
  const excerpt = useMemo(() => panel ? joinedCues(cues, bounds) : undefined,[panel, cues, bounds])
  useEffect(()=>{if(!panel||bounds)findCaption('')},[panel,bounds])
  const clip = excerpt && padded(excerpt.cue)
  const frame=useClipFrame(w.id,listening?undefined:clip,excerpt?excerpt.first+'-'+excerpt.last:'')
  function stopClip() {
    const current = audition.current
    if(!current) return
    audition.current = null
    setListeningClip(false)
    const v=screen.current
    if(v){
      if (!v.paused) pauseMedia(v)
      v.currentTime=current.origin
      seconds(current.origin)
    }
    progress.current=current.origin
  }
  function hearClip(){
    if(audition.current) {stopClip();return}
    const v=screen.current
    if (!v || !clip || !validClip(clip))return
    boundary.current=0
    loop.current=null
    repeat(false)
    const intent={s:clip.s,e:clip.e,origin:v.currentTime,loop:loopClip}
    audition.current=intent
    setListeningClip(true)
    v.currentTime=clip.s
    void playMedia(v).catch((err)=>{
      if(audition.current===intent)stopClip()
      api.msg(notifyError(err))
    })
  }
  useEffect(()=>{ stopClip() },[panel,bounds,cues,audio,delay,beforeMargin,afterMargin])
  const searchRows=useMemo(()=>{
    if(tool!=='search')return []
    if(timed)return cues.map((row,index)=>({index,body:row.body,time:Math.max(0,row.s+delay)}))
    if(!comic)return lines.map((body,index)=>({index,body}))
    return Array.from({length:numPages},(_,index)=>({index,body:info.ocr?.[index]||
      (index===i?boxes?.bubbles.map(b=>b.text).join(' '):'')||
      pages[index]?.text.join(' ')||autoText[index]||''}))
  },[tool,timed,cues,delay,comic,lines,numPages,info.ocr,i,boxes,pages,autoText])
  function clearExcerpt() {
    stopClip()
    pauseMedia(screen.current)
    boundary.current=0
    loop.current=null
    repeat(false)
    setLoopClip(false)
    initialMark.current=undefined
    markLines(undefined)
  }
  function markCaption(row: number) {
    stopClip()
    pauseMedia(screen.current)
    boundary.current = 0
    loop.current = null
    repeat(false)
    markLines((range) => selectLine(range, row))
  }
  const meter = useRef(new ReadingMeter())
  const evidence = useMemo(()=>new Evidence(w),[w.id])
  const seenWords=useMemo(()=>observer(()=>wordKnowledge(api.db),()=>course(api.db)),[w.id,api.db.cards])
  useEffect(()=>()=>seenWords.flush(),[seenWords])
  const trackPage = useRef(() => {})
  trackPage.current = () => {
    if (comic) {
      const text =
        info.ocr?.[i] ??
        (pages[i]?.text.join('') || boxes?.bubbles.map((b) => b.text).join('') || currentAuto || '')
      meter.current.visit(i, text, true)
      evidence.visit(i,info.ocr?.[i] ?? pages[i]?.text.join('') ?? '',true)
      seenWords.visit(i,text)
    } else if (novel) {
      const pane = document.querySelector('.novel-view .readingtext')
      if (!pane) return
      const bounds = pane.getBoundingClientRect()
      for (const child of pane.children) {
        const r = child.getBoundingClientRect()
        const n = Number(child.id.slice(4))
        if (
          r.bottom > bounds.top + 5 &&
          r.top < bounds.bottom - 5 &&
          r.right > bounds.left + 5 &&
          r.left < bounds.right - 5 &&
          lines[n]
        ){
          meter.current.visit(n, lines[n], false)
          evidence.visit(n,lines[n])
          seenWords.visit(n,lines[n])
        }
      }
    }
  }
  const save = async () => {
    if (!ready) return
    const pos = previewRef.current?.origin ?? audition.current?.origin ?? progress.current
    const limit = timed ? screen.current?.duration ?? 0 : comic ? numPages : lines.length
    if (!resolvePosition(pos, limit, timed)) return
    if (!drill && !previewRef.current && !audition.current) evidence.finishVideo(pos,limit,chapterReport?.sections)
    const result = await call<{ignored?:boolean}|string>('session', {
      readerSequence: api.db.readerSession ? ++sequence.current : undefined,
      work: w.id,
      id: key.current,
      seconds: Math.round(active.current),
      ...meter.current.snapshot(),
      evidence: {...evidence.snapshot(key.current), resume:{position:pos,playback:timed?checkpoint(screen.current,bounds&&cues[bounds.anchor]&&cues[bounds.edge]?[cues[Math.min(bounds.anchor,bounds.edge)].s,cues[Math.max(bounds.anchor,bounds.edge)].s]:undefined):undefined,progress:timed ? time(pos) : comic ? 'Página '+(pos+1) : 'Trecho '+(pos+1)}},
      position: pos,
      progress: timed ? time(pos) : comic ? 'Página ' + (pos + 1) : 'Trecho ' + (pos + 1),
      note: 'Imersão no aplicativo',
    })
    if(typeof result==='object' && result?.ignored && !busy.current)
      api.msg('Esta sessão ficou desatualizada. Reabra a obra para retomar a gravação.')
  }
  const saveState = useRef(save)
  saveState.current = save
  useEffect(() => {
    const win = getCurrentWindow()
    if (win.label === 'main') return registerReading(async () => {
      pauseMedia(screen.current)
      await saveState.current()
    })
    const cleanup = win.onCloseRequested(async (e) => {
      e.preventDefault()
      if (busy.current) return
      busy.current = true
      clearInterval(handler.current!)
      pauseMedia(screen.current)
      try {
        await finishCaptures()
        await saveState.current()
        await win.destroy()
      } catch (e) {
        api.msg(notifyError(e))
        busy.current = false
      }
    })
    return () => {
      cleanup.then((unlisten) => unlisten())
    }
  }, [])
  const quit = async () => {
    if (busy.current) return
    busy.current = true
    clearInterval(handler.current!)
    pauseMedia(screen.current)
    try {
      await finishCaptures()
      await save()
      exit()
    } catch (e) {
      api.msg(notifyError(e))
      busy.current = false
    }
  }
  useEffect(() => {
    if (!ready) return
    let before = Date.now()
    const tick = setInterval(() => {
      const now = Date.now()
      const elapsed = Math.max(0,Math.min(2, (now - before) / 1000))
      before = now
      const reading = !timed && document.hasFocus() && !document.hidden && now - last.current < 120000
      const playing =
        !!screen.current &&
        !screen.current.paused &&
        (!(screen.current instanceof HTMLMediaElement) ||
          (!screen.current.ended && screen.current.readyState >= 2))
      const eligible=!previewRef.current && !audition.current && !dialog && !tool
      evidence.tick(eligible && playing ? screen.current?.currentTime ?? null : null, elapsed,screen.current?.playbackRate)
      if (eligible && (reading || playing)) {
        void creditedTime(reading,elapsed)
          .then((count) => {
            if (count && !busy.current) {
              active.current += count
              if (playing) meter.current.listening += count
              if (reading) trackPage.current()
            }
          })
          .catch(() => {})
      }
    }, 1000)
    handler.current = setInterval(() => saveState.current().catch((e) => api.msg(notifyError(e))), 15000)
    return () => {
      clearInterval(tick)
      clearInterval(handler.current!)
    }
  }, [dialog, ready, tool])
  useEffect(() => {
    const blobs: string[] = []
    let stopped = false
    const make = (b: Blob) => {
      const u = URL.createObjectURL(b)
      blobs.push(u)
      return u
    }
    async function init() {
      const f = await call<Opened>('openWork', { id: w.id })
      if (stopped) return
      const src = url(f.path)
      const streams = f.streams || []
      setStreams(streams)
      if (timed) {
        const prefs = seriesTracks(w.id,scope,streams,f.external)
        const subs = streams.filter((s) => s.codec_type === 'subtitle')
        setAudio(prefs.audio)
        setDelay(prefs.delay)
        setExternal(f.external || '')
        hideText(prefs.hidden)
        const imported = listeningCues(f)
        automaticCues.current = !f.external && !subs.some(japanese) ? imported : []
        setCues(imported)
        let sub = prefs.sub
        if (
          typeof sub === 'number' &&
          (f.external || !imported.length || sub !== subs.findIndex(japanese))
        ) {
          try {
            const cues = parseSubs(await call<string>('subs', { id: w.id, index: sub }))
            if (!cues.length) throw Error('Sem texto')
            setCues(cues)
          } catch {
            sub = imported.length ? initialTracks(streams, {}, f.external).sub : 'auto'
            api.msg('Não foi possível abrir a legenda selecionada. Escolha outra faixa de texto.')
          }
        }
        selectSub(sub)
        if (stopped) return
        if (!listening) {
          setSrc('mpv:' + w.id)
          load(true)
          return
        }
        prepare('Preparando áudio…')
        const playable = await call<string>('playback', { id: w.id, track: prefs.audio })
        if (stopped) return
        setSrc(url(playable))
      } else if (f.content !== undefined) {
        setLines(plainText(f.content))
      } else if (comic && ['png', 'jpg', 'jpeg', 'webp'].includes(ext(w.path)!))
        setPages([{ src, text: [] }])
      else {
        const response = await fetch(src)
        if (!response.ok) throw Error('Não foi possível abrir o arquivo.')
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (ext(w.path) === 'pdf') {
          const lib = await import('pdfjs-dist')
          lib.GlobalWorkerOptions.workerSrc = (
            await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
          ).default
          documentPDF(await lib.getDocument({ data: bytes }).promise)
        } else if (comic) {
          const meta = await call<{ mokuro?: string }>('library', { op: 'load', work: w.id })
          const list = (await import('./book')).manga(bytes, meta.mokuro)
          setPages(list.map((p) => ({ src: make(p.image), text: p.text, bubbles: p.bubbles })))
        } else {
          const bk = (await import('./book')).epub(bytes)
          setLines(bk.lines)
          setLayout({
            chapters: bk.chapters,
            ruby: bk.ruby,
            art: Object.fromEntries(Object.entries(bk.art).map(([n, imgs]) => [n, imgs.map(make)])),
          })
          if (bk.image) showCover(make(bk.image))
        }
      }
      load(true)
    }
    init().catch((e) => error(notifyError(e)))
    return () => {
      stopped = true
      blobs.forEach((s) => URL.revokeObjectURL(s))
    }
  }, [])
  useEffect(() => {
    if (!pdf || !canvas.current) return
    let cancel = false
    let task: import('pdfjs-dist').RenderTask | undefined
    pdf
      .getPage(i + 1)
      .then((p) => {
        if (cancel) return
        const viewport = p.getViewport({ scale: Math.min(2, 1700 / p.getViewport({ scale: 1 }).width) })
        const elem = canvas.current!
        elem.width = viewport.width
        elem.height = viewport.height
        task = p.render({ canvas: elem, viewport })
        return task.promise
      })
      .catch((e) => {
        if (!cancel) error(notifyError(e))
      })
    return () => {
      cancel = true
      task?.cancel()
    }
  }, [pdf, i, ready])
  useEffect(() => {
    if (!timed && ready) {
      const count = comic ? numPages : lines.length
      if (count && (i<0||i>=count)) {
        page(Math.max(0,Math.min(i,count-1)))
        return
      }
      progress.current = i
      last.current = Date.now()
    }
  }, [i, ready, vertical, font, numPages, lines.length])
  useEffect(() => {
    if (index >= 0 && !normalizedQuery && !listeningClip) document.getElementById('cue-' + index)?.scrollIntoView({ block: 'nearest' })
  }, [index, panel, normalizedQuery, listeningClip])
  useEffect(() => {
    if (!ready) return
    const stop = listen<number>('nagi-position', ({ payload: position }) => {
      if (!resolvePosition(position, timed ? screen.current?.duration ?? 0 : comic ? numPages : lines.length, timed)) {
        api.msg('Esta posição não está disponível na obra.')
        return
      }
      previewRef.current=undefined
      setPreview(undefined)
      pauseMedia(screen.current)
      moveTo(position)
    })
    return () => {
      void stop.then((off) => off())
    }
  }, [ready, timed, lines.length, numPages])
  function capture(
    sentence: string,
    offset16 = 0,
    line = i,
    c = cue,
    hit?: Hit,
    anchor?: HTMLElement,
    mangaImage?: HTMLCanvasElement | HTMLImageElement,
    target?: PanelTarget,
    exact?: string,
    fromPanel=false,
  ) {
    clearTimeout(hovering.current)
    if (document.querySelector('dialog[open],[role=dialog],.minipop')) return
    stopClip()
    const s = screen.current
    pauseMedia(s)
    if (!sentence.trim()) {
      api.msg('Selecione uma frase primeiro.')
      return
    }
    if(novel&&pane.current&&!fromPanel){pane.current.select(line,offset16);return}
    if (!timed && !comic&&!fromPanel) page(line)
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    const node = range?.startContainer.parentElement?.closest<HTMLElement>('[data-character]')
    const end = range?.endContainer.parentElement?.closest('[data-character]')
    const sel =
      node &&
      end &&
      node.closest('.jtext') === anchor?.closest('.jtext') &&
      node.closest('.jtext') === end.closest('.jtext')
        ? selection?.toString().trim()
        : ''
    const from = sel && node ? sentence.indexOf(sel, Number(node.dataset.character)) : -1
    const chosen = exact || hit?.surface || (sel && from >= 0 ? sel : Array.from(sentence.slice(offset16))[0])
    let at = exact ? offset16 : hit?.at ?? (from >= 0 ? from : offset16)
    if (excerpt && c && !exact && !hit && sentence === c.body) {
      const row = cues.indexOf(c)
      if (row >= excerpt.first && row <= excerpt.last) {
        at += excerpt.offsets[row - excerpt.first]
        c = excerpt.cue
        sentence = c.body
      }
      if(c===excerpt.cue&&frame.loading){
        api.msg('Aguarde a prévia do quadro selecionado.')
        return
      }
      if (c === excerpt.cue && !validClip(padded(c))) {
        api.msg('Ajuste o trecho para ficar entre 0 e 90 segundos, incluindo as margens.')
        return
      }
    }
    if (!exact && sel && node) {
      anchor = node
      selection?.removeAllRanges()
    }
    let jpeg = c&&c===excerpt?.cue?frame.image:''
    let panelDraft:PanelDraft|undefined
    const im = image.current,
      can = canvas.current
    try {
      const pageSource = mangaImage ?? (pdf ? can : im)
      if(comic && pageSource) {
        const candidates=(line === i && boxes?.bubbles) || pages[line]?.bubbles || []
        const found=target?undefined:(candidates.find(b=>b.text===sentence)??(sentence===body?bubble:undefined))
        if(!target && found)target={
          box:found.box,
          width:boxes?.width || im?.naturalWidth || can?.width || 0,
          height:boxes?.height || im?.naturalHeight || can?.height || 0,
        }
        if(mangaImage||!cropped||sentence!==body){
          panelDraft=preparePanel(pageSource,target)
          if(panelDraft?.bubble)jpeg=renderPanel(panelDraft)
        }
      } else if(im?.naturalWidth) jpeg=pic(im,im.naturalWidth,im.naturalHeight)
      else if(pdf && can) jpeg=pic(can,can.width,can.height)
    } catch {
      api.msg('O recorte não está disponível para esta imagem.')
    }
    // Preserve legacy position keys for duplicate checks. The native extractor
    // uses the effective interval from clip, identical to the audition.
    const row = c ? cues.indexOf(c) : -1
    const selectedSpan = timed && c && c.body===sentence ?
      (c===excerpt?.cue ? excerpt : joinedCues(cues,{anchor:row,edge:row})) : undefined
    if(selectedSpan && !validClip(padded(selectedSpan.cue))) {
      api.msg('Ajuste as margens para que o recorte tenha até 90 segundos.')
      return
    }
    const origin = selectedSpan && clipOrigin(cues,selectedSpan,{
      lead:beforeMargin,tail:afterMargin,delay,track:audio,subtitle:selected,
      duration:screen.current?.duration,
      frame:jpeg && c===excerpt?.cue && !(cropped && sentence===body) ? frame.instant : undefined,
    })
    const span = timed && c ? (manualClip ? padded(c) : clipWindow(c, delay, 0, 0, screen.current?.duration)) : undefined
    edit({
      anchor,
      panelDraft,
      fromSelection: !!excerpt && c===excerpt.cue,
      serial: ++popSerial.current,
      cap: {
        session: key.current,
        sentence,
        work: w,
        target: chosen,
        offset16: at,
        pos: timed ? (span?.s ?? Math.max(0, t - 2)) : line,
        exactClip: !!span && manualClip,
        captureId: crypto.randomUUID(),
        fileRevision: w.fileRevision,
        processingRevision: w.processingRevision,
        ...origin,
        end: timed ? (span?.e ?? t + 2) : narration?.[line]?.e,
        audioStart: !timed ? narration?.[line]?.s : undefined,
        lookup: hit?.term,
        grammar: hit?.kind === 'grammar',
        image: !mangaImage && (comic || timed) && cropped && sentence === body ? cropped : jpeg,
        audio,
      },
    })
  }
  const fullLookup=useRef((n:number,pos:number)=>{})
  fullLookup.current=(n,pos)=>capture(lines[n],pos,n,undefined,undefined,undefined,undefined,undefined,undefined,true)
  useEffect(()=>{
    if(!pinned||!dock.current||!lex||!lines.length)return
    const panel=pinPanel(dock.current,{
      line:Math.min(i,lines.length-1),at:0,lines,lex,
      find:query=>call('lookup',{query,prefix:true}),
      full:(n,pos)=>fullLookup.current(n,pos),
      close:()=>pin(false),toggle:adapt
    })
    pane.current=panel
    return ()=>{panel.dispose();pane.current=null}
  },[pinned,lex,lines])
  function withReadings(nodes: React.ReactElement[], line: number, sentence: string) {
    if (timed) {
      let from = 0
      return phrases(sentence).map((part,i) => {
        const length = Array.from(part).length
        const chunk = nodes.slice(from,from+length)
        from += length
        return <span key={i} className={length<=9 && part.trim() ? 'jp-phrase' : undefined}>{chunk}</span>
      })
    }
    const ruby = novel&&pinned&&adaptive&&lex ? adaptiveNotes(sentence,lex,layout?.ruby[line]) :
      furigana ? layout?.ruby[line] : undefined
    if (!ruby) return nodes
    const result: React.ReactElement[] = []
    let n = 0
    for (const note of ruby) {
      while (
        n < nodes.length &&
        Number((nodes[n].props as Record<string, number>)['data-character']) < note.at
      )
        result.push(nodes[n++])
      const from = n
      while (
        n < nodes.length &&
        Number((nodes[n].props as Record<string, number>)['data-character']) < note.at + note.length
      )
        n++
      if (n > from)
        result.push(
          <ruby key={'ruby' + from}>
            {nodes.slice(from, n)}
            <rt style={{ userSelect: 'none', pointerEvents: 'none' }}>{note.reading}</rt>
          </ruby>,
        )
    }
    return [...result, ...nodes.slice(n)]
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.isComposing || event.key !== 'Shift' ||
        event.repeat || (event.target instanceof Element && event.target.closest('input,select,textarea,[contenteditable=true]')) ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        document.querySelector('dialog[open],[role=dialog],.minipop')
      )
        return
      const anchor = document.querySelector<HTMLElement>('.reader [data-character]:hover')
      if (anchor) {
        event.preventDefault()
        pauseMedia(screen.current)
        anchor.dispatchEvent(new MouseEvent('click', {bubbles:true,shiftKey:true}))
      }
    }
    const cancel = () => clearTimeout(hovering.current)
    const release = (event: KeyboardEvent) => {
      if (event.key === 'Shift') cancel()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', cancel)
    }
  }, [])
  function clickable(sentence: string, line = i, c = cue, panel?:PanelTarget) {
    const match = preview?.hit
    const marked = match && match.index === (timed && c===cue ? index : line) && match.body === sentence
    let offset = 0
    return (
      <span
        className="jtext"
        lang="ja"
        onClick={(event) => {
          if (event.target !== event.currentTarget || (!comic && !event.shiftKey)) return
          const selection = window.getSelection()
          if (!selection?.rangeCount || selection.isCollapsed) return
          const anchor = selection
            .getRangeAt(0)
            .startContainer.parentElement?.closest<HTMLElement>('[data-character]')
          if (!anchor || anchor.closest('.jtext') !== event.currentTarget) return
          event.stopPropagation()
          if (timed && c && c !== cue) seek(c.s)
          capture(sentence, Number(anchor.dataset.character), line, c, undefined, anchor, undefined, panel)
        }}
      >
        {withReadings(
          Array.from(sentence).map((char, n) => {
            const start = offset
            offset += char.length
            return (
              <span
                key={n}
                data-character={start}
                data-occurrence={marked && match.start!=null && start>=match.start && start<match.end! ? 'selected' : undefined}
                onPointerEnter={(e) => {
                  clearTimeout(hovering.current)
                  if (!e.shiftKey || e.buttons || e.ctrlKey || e.metaKey || e.altKey || !char.trim() || document.querySelector('dialog[open],[role=dialog],.minipop')) return
                  const anchor = e.currentTarget
                  hovering.current = setTimeout(() => {
                    if (
                      !anchor.isConnected ||
                      !anchor.matches(':hover') ||
                      document.querySelector('.minipop[aria-busy="true"]')
                    )
                      return
                    if (timed && c && c !== cue) seek(c.s)
                    capture(sentence, start, line, c, undefined, anchor, undefined, panel)
                  }, 120)
                }}
                onPointerLeave={() => clearTimeout(hovering.current)}
                onClick={(e) => {
                  if (!comic && !e.shiftKey&&!pinned) {
                    if (novel && window.getSelection()?.toString()) e.stopPropagation()
                    return
                  }
                  e.stopPropagation()
                  if (
                    comic && e.detail &&
                    !e.shiftKey &&
                    !window.getSelection()?.toString() &&
                    window.matchMedia('(hover: hover)').matches
                  ) {
                    return
                  }
                  if (timed && c && c !== cue) seek(c.s)
                  capture(sentence, start, line, c, undefined, e.currentTarget, undefined, panel)
                }}
              >
                {char}
              </span>
            )
          }),
          line,
          sentence,
        )}
      </span>
    )
  }
  const seek = (s: number) => {
    stopClip()
    if (screen.current) {
      boundary.current=0
      loop.current=null
      repeat(false)
      screen.current.currentTime = Math.max(0, s + delay)
      pauseMedia(screen.current)
    }
  }
  function moveTo(position:number) {
    stopClip()
    boundary.current=0
    loop.current=null
    repeat(false)
    progress.current=position
    if(timed){
      if(screen.current) screen.current.currentTime=position
      seconds(position)
    }else if(comic) page(position)
    else jumpBook(position)
  }
  function previewAt(position:number, hit?:PassageHit){
    const limit = timed ? screen.current?.duration ?? 0 : comic ? numPages : lines.length
    if(!resolvePosition(position,limit,timed))return api.msg('Este trecho fica fora da obra.')
    const state={origin:previewRef.current?.origin??progress.current,
      audioAt:previewRef.current?.audioAt??screen.current?.currentTime,hit,source:tool}
    previewRef.current=state
    setPreview(state)
    close()
    markLines(undefined)
    moveTo(position)
    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.passage-actions button')?.focus({preventScroll:true}))
  }
  function endPreview(keep:boolean) {
    const state=previewRef.current
    if(!state)return
    previewRef.current=undefined
    setPreview(undefined)
    pauseMedia(screen.current)
    if(!keep){
      moveTo(state.origin)
      if(!timed && state.audioAt!=null && screen.current)screen.current.currentTime=state.audioAt
    }else {
      progress.current=timed ? screen.current?.currentTime ?? t : i
      void saveState.current().catch(e=>api.msg(notifyError(e)))
    }
    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.reader [aria-label="Buscar na obra"], .reader .study-open')?.focus({preventScroll:true}))
  }
  function consultHit(){
    const hit=preview?.hit
    if(hit?.start==null||hit.end==null)return
    if (timed && cues[hit.index]?.body !== hit.body) {
      return api.msg('A legenda mudou. Busque a frase novamente.')
    }
    if (!comic && hit.index !== (timed ? index : i)) {
      moveTo(timed ? Math.max(0, cues[hit.index].s + delay) : hit.index)
    }
    const surface=hit.body.slice(hit.start,hit.end)
    const anchor=document.querySelector<HTMLElement>('[data-occurrence="selected"]')??undefined
    let sentence=hit.body, offset=hit.start, target:PanelTarget|undefined
    if(comic){
      if(hit.index!==i)return api.msg('Volte à página do resultado para consultar este balão.')
      const layout=boxes?.bubbles??pages[i]?.bubbles
      let cursor=0
      for(const b of layout??[]){
        const start=hit.body.indexOf(b.text,cursor)
        if(start<0)continue
        if(hit.start>=start && hit.end<=start+b.text.length){
          sentence=b.text;offset-=start
          target={box:b.box,width:boxes?.width??image.current?.naturalWidth??0,height:boxes?.height??image.current?.naturalHeight??0}
          break
        }
        cursor=start+b.text.length
      }
    }
    capture(sentence,offset,hit.index,timed?cues[hit.index]:undefined,undefined,anchor,undefined,target,surface)
  }
  useEffect(()=>{
    if(!preview)return
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||dialog||tool||drawer||document.querySelector('dialog[open],[role=dialog],.minipop,.manga-options'))return
      event.preventDefault()
      endPreview(false)
    }
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  })
  const sibling = (dir: 1 | -1) => {
    const el = screen.current
    if (!el) return
    const next = cues[adjacentCue(cues, el.currentTime-delay, dir)]
    if (!next) return
    stopClip()
    boundary.current = 0
    loop.current = null
    repeat(false)
    el.currentTime = Math.max(0, next.s + delay)
    seconds(el.currentTime)
  }
  const rounds = [
    { label: 'Ouvir sem texto', rate: 0.75, hidden: true },
    { label: 'Conferir a legenda', rate: 0.85, hidden: false },
    { label: 'Repetir em voz alta', rate: 0.95, hidden: false },
    { label: 'Ouvir de novo', rate: 1, hidden: true },
  ]
  const [drill, train] = useState<{
    step: number
    from: number
    until: number
    original: number
    replayed: boolean
  } | null>(null)
  useEffect(()=>{
    if(!timed||hidden||drill||drawer||tool||dialog||index<0||caption==='normal')return
    function reveal(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.key.toLowerCase()!=='v'||
        (e.target as HTMLElement)?.closest?.('input,select,textarea,[contenteditable]')||document.querySelector('.minipop,[role=dialog]'))return
      e.preventDefault()
      revealLine(index)
    }
    window.addEventListener('keydown',reveal)
    return ()=>window.removeEventListener('keydown',reveal)
  },[timed,hidden,drill,drawer,tool,dialog,index,caption])
  useEffect(()=>{
    if(!ready||!timed||!cues[shown]||hidden||dialog||tool||drill||previewRef.current)return
    const timer=setTimeout(()=>{
      if(!document.hidden)seenWords.visit(shown,cues[shown].body)
    },320)
    return ()=>clearTimeout(timer)
  },[seenWords,ready,timed,cues,shown,hidden,!!dialog,!!tool,!!drill])
  function startRound(step: number, from: number) {
    const el = screen.current
    if (!el || !cues[from]) return
    const until = Math.min(from + 2, cues.length - 1)
    train({ step, from, until, original: drill?.original ?? el.playbackRate, replayed: false })
    repeat(false)
    boundary.current = 0
    closeDrawer()
    transcribe(false)
    el.playbackRate = rounds[step].rate
    el.currentTime = Math.max(0, cues[from].s + delay)
    void playMedia(el).catch((e) => api.msg(notifyError(e)))
  }
  function endRound() {
    if (screen.current && drill) {
      pauseMedia(screen.current)
      screen.current.playbackRate = drill.original
    }
    train(null)
  }
  useEffect(() => {
    if (drill) endRound()
  }, [cues])

  const queue=useRef<Controller|null>(null)
  const [network,showNetwork]=useState<Work[]>()
  const preventNext=useRef(false)
  preventNext.current=!!(repeating || drill || preview || bounds || listeningClip || dialog || tool || switching || pauseOnEnd || drawer)
  const chaptersRef=useRef(info.chapters)
  chaptersRef.current=info.chapters
  useEffect(()=>{
    if(!timed || !ready)return
    const storage=desktopQueue()
    const pause=()=>pauseMedia(screen.current)
    const control=playerQueue({
      ...storage, work:w, message:api.msg, pause,
      seconds:()=>screen.current?.currentTime||0,
      chapterEnd:()=>chaptersRef.current?.find(c=>c.end>(screen.current?.currentTime||0))?.end||screen.current?.duration||0,
      blocked:()=>preventNext.current||!!(busy.current||audition.current||boundary.current||document.hidden||document.querySelector('dialog[open],[role=dialog],.minipop')),
      transfer:()=>{pause();void storage.read().then(s=>showNetwork(s.works)).catch(e=>api.msg(notifyError(e)))},
      play:async item=>{
        if(busy.current)return
        if(item.id===w.id){
          const media=screen.current
          if(media){media.currentTime=0;await playMedia(media)}
          return
        }
        busy.current=true
        pause()
        try{
          await finishCaptures()
          await saveState.current()
          await call('readerWindow',{id:item.id,play:true,position:item.position>=((item.playback?.duration||Infinity)-1)?0:undefined})
          clearInterval(handler.current!)
          exit()
        }catch(e){busy.current=false;throw e}
      }
    })
    queue.current=control
    const focus=listen('nagi-play',()=>{if(screen.current)void playMedia(screen.current).catch(e=>api.msg(notifyError(e)))})
    return ()=>{control.dispose();queue.current=null;void focus.then(off=>off())}
  },[w.id,ready,timed])
  const update = (el: Transport) => {
    const previewing=audition.current
    if(previewing) {
      if(el.currentTime >= previewing.e) {
        if(previewing.loop) {
          el.currentTime=previewing.s
          if(el.paused) void playMedia(el).catch(stopClip)
        } else {stopClip();return}
      }
      seconds(el.currentTime)
      return
    }
    if (
      drill &&
      cues[drill.until] &&
      el.currentTime >= Math.min(el.duration, cues[drill.until].e + delay)
    ) {
      if (drill.step === 2 && !drill.replayed) {
        train({ ...drill, replayed: true })
        el.playbackRate = 1
        el.currentTime = Math.max(0, cues[drill.from].s + delay)
        void playMedia(el).catch((e) => api.msg(notifyError(e)))
      } else pauseMedia(el)
    }
    if (boundary.current && el.currentTime >= boundary.current) {
      boundary.current = 0
      pauseMedia(el)
      return
    }
    if (
      !drill &&
      pauseOnEnd && !boundary.current &&
      !repeating &&
      cue &&
      el.currentTime >= cue.e + delay &&
      el.currentTime < cue.e + delay + 0.55
    )
      pauseMedia(el)
    if (repeating && loop.current && el.currentTime >= loop.current.e) el.currentTime = loop.current.s
    if (ready && !drill && !previewRef.current && !el.paused)
      evidence.finishVideo(el.currentTime,el.duration,chapterReport?.sections)
    progress.current = el.currentTime
    seconds(el.currentTime)
  }
  const [scanning,scanBusy]=useState(false)
  const pageRef=useRef(i)
  pageRef.current=i
  async function rescan(){
    const element=pdf?canvas.current:image.current
    if(!bubble||!element||!editable)return
    const width=element instanceof HTMLImageElement?element.naturalWidth:element.width
    const height=element instanceof HTMLImageElement?element.naturalHeight:element.height
    const [l,t,r,b]=bubble.box
    const sx=width/(editable.width||width),sy=height/(editable.height||height)
    const crop=document.createElement('canvas')
    if(!(width&&height&&r>l&&b>t))return api.msg('Confira a área deste balão.')
    crop.width=Math.min(2048,Math.ceil((r-l)*sx))
    crop.height=Math.min(2048,Math.ceil((b-t)*sy))
    scanBusy(true)
    let worker
    try{
      crop.getContext('2d')!.drawImage(element,l*sx,t*sy,(r-l)*sx,(b-t)*sy,0,0,crop.width,crop.height)
      const ocr=await import('tesseract.js')
      const base=location.origin+'/ocr'
      worker=await ocr.createWorker('jpn_vert',ocr.OEM.LSTM_ONLY,{langPath:base,workerPath:base+'/worker.js',corePath:base+'/core.js',workerBlobURL:false,cacheMethod:'none'})
      const {data}=await worker.recognize(crop)
      if(i!==pageRef.current)return
      if(data.confidence<40||!/[一-龯ぁ-んァ-ヺ]/u.test(data.text))return api.msg('Nenhum texto confiável nesta área.')
      write(data.text.trim())
      api.msg('Confira o texto antes de salvar.')
    }catch(e){api.msg(notifyError(e))}
    finally{scanBusy(false);await worker?.terminate()}
  }
  async function saveBubble() {
    if (!bubble) return
    try {
      const layout = await call<Layout>('correctBubble', {
        work: w.id,
        page: i,
        index: editingBubble,
        original: bubble.text,
        revision:w.fileRevision,
        imported:!boxes&&importedBoxes?{...importedBoxes,width:image.current?.naturalWidth,height:image.current?.naturalHeight}:undefined,
        value: body,
      })
      setDetected({ page: i, layout })
      setAutoText(old=>({...old,[i]:layout.bubbles.map(b=>b.text).join(' ')}))
      api.msg('Balão corrigido. A busca será atualizada.')
    } catch (e) {
      api.msg(notifyError(e))
    }
  }
  const [filter, setFilter] = useState(() => localStorage.getItem('nagi.filter') || 'off')
  const switchAudio = async (track: number, force = false) => {
    if (switching || (!force && track === audio)) return
    const el = screen.current
    if (el instanceof Mpv && !force) {
      try {
        await el.track(track)
        setAudio(track)
        rememberTrack(w.id,scope,streams,{audio:track})
        api.msg(
          'Áudio · ' + trackDetails(streams.filter((s) => s.codec_type === 'audio')[track], track).name,
        )
      } catch (e) {
        api.msg(notifyError(e))
      }
      return
    }
    const playing = !!el && !el.paused
    const pos = el?.currentTime ?? progress.current
    if (el) pauseMedia(el)
    progressTo(0)
    switchTrack(true)
    try {
      const path = await call<string>('playback', { id: w.id, track, force })
      resumeAt.current = pos
      resume.current = playing
      forced.current = force
      setAudio(track)
      rememberTrack(w.id,scope,streams,{audio:track})
      error('')
      setSrc(url(path))
      if (!force)
        api.msg(
          'Áudio · ' + trackDetails(streams.filter((s) => s.codec_type === 'audio')[track], track).name,
        )
    } catch (e) {
      if (force) error(notifyError(e))
      else {
        api.msg(notifyError(e))
        if (playing && el) void playMedia(el).catch(() => {})
      }
    } finally {
      switchTrack(false)
    }
  }
  const setVisibility = (off: boolean) => {
    hideText(off)
    rememberTrack(w.id,scope,streams, { hidden: off })
  }
  const changeSub = async (sub: SubChoice | 'off' | 'browse') => {
    if (changingSub) return
    if (sub === 'off') {
      setVisibility(true)
      return
    }
    if (sub === selected) {
      setVisibility(false)
      return
    }
    loadingSub(true)
    try {
      let next: Cue[]
      if (sub === 'browse') {
        const path = await choose(subs)
        if (!path) return
        next = parseSubs(await call<string>('subtitle', { id: w.id, path }))
        sub = 'external'
        setExternal(path)
      } else if (sub === 'external') {
        const f = await call<Opened>('openWork', { id: w.id })
        if (!f.external) throw Error('Arquivo de legenda indisponível.')
        next = listeningCues(f)
      } else if (sub === 'auto') next = automaticCues.current
      else next = parseSubs(await call<string>('subs', { id: w.id, index: sub }))
      if (!next.length) throw Error('Esta legenda não contém falas compatíveis.')
      repeat(false)
      boundary.current = 0
      loop.current = null
      setCues(next)
      hideText(false)
      selectSub(sub)
      rememberTrack(w.id,scope,streams,{sub,hidden:false})
      if (listening && info.sync?.length)
        api.msg('Prévia da legenda. Os ajustes salvos foram preservados.')
      else
        api.msg(
          'Legenda · ' +
            (typeof sub === 'number'
              ? trackDetails(streams.filter((s) => s.codec_type === 'subtitle')[sub], sub).name
              : 'Texto local'),
        )
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      loadingSub(false)
    }
  }
  const shift = (n: number) => {
    repeat(false)
    setDelay(n)
    rememberTrack(w.id,scope,streams, { delay: n })
  }
  const cycle = (sound: boolean) => {
    const tracks = streams.filter((s) => s.codec_type === (sound ? 'audio' : 'subtitle'))
    if (sound) {
      if (tracks.length > 1) void switchAudio((audio + 1) % tracks.length)
      else api.msg(tracks.length ? 'Este arquivo tem uma faixa de áudio.' : 'Arquivo sem áudio.')
    } else {
      const choices: SubChoice[] = tracks.map((_, i) => i)
      if (external) choices.push('external')
      if (automaticCues.current.length) choices.push('auto')
      if (choices.length) void changeSub(choices[(choices.indexOf(selected) + 1) % choices.length])
      else toggleDrawer('tracks')
    }
  }
  const openMpv = async () => {
    const player = screen.current
    pauseMedia(player)
    try {
      await call('openMpv', {
        id: w.id,
        position: player?.currentTime ?? progress.current,
        track: audio,
        sub: hidden ? null : selected,
        delay: delay + (timing.current?.offset ?? 0),
        subRate: timing.current?.rate ?? 1,
      })
      closeDrawer()
    } catch (e) {
      api.msg(notifyError(e))
    }
  }
  const textButton = (
    <button className="primary" disabled={!body.trim()} onClick={() => capture(body)}>
      Consultar frase
    </button>
  )
  return (
    <div
      className={
        'reader ' +
        (listening
          ? 'audio-room'
          : timed
            ? 'video-room'
            : comic
              ? 'manga-room'
              : 'reading-room' + (pinned?' n-split':'') + (quiet && !drawer && !utilities ? ' quiet' : '') + (vertical ? ' upright' : ''))
      }
      data-ng-reader="true"
      data-open-panel={drawer || (panel ? 'transcript' : undefined)}
      data-preview={preview ? 'true' : undefined}
      data-utilities={utilities ? 'true' : undefined}
      data-palette={!timed ? bookLook.theme : undefined}
      style={!timed ? styleLook(bookLook) : undefined}
      onPointerDown={() => (last.current = Date.now())}
      onWheel={() => (last.current = Date.now())}
      onKeyDownCapture={e=>{if(!e.nativeEvent.isComposing)last.current=Date.now()}}
    >
      {network&&<Exchange api={{...api,db:{...api.db,works:network}}} network initial="" close={()=>showNetwork(undefined)}/>}
      {novel&&pinned&&<aside ref={dock}/>}
      {preview && <ReaderPreview preview={preview} location={timed?time(t):(comic?'Página ':'Trecho ')+(i+1)}
        results={()=>selectTool(preview.source==='inspect'?'inspect':'search')} restore={()=>endPreview(false)} keep={()=>endPreview(true)} lookup={consultHit}/>}
      <div className="readtop" data-tauri-drag-region>
        <button className="icon" onClick={quit} aria-label="Voltar à biblioteca">
          <ArrowLeft />
        </button>
        {listening ? <Headphones /> : timed ? <Clapperboard /> : <BookOpen />}
        <div className="grow" data-tauri-drag-region>
          <b data-tauri-drag-region title={displayName}>{displayName}</b>
          <small>
            {timed || comic ? w.kind : 'Leitura'} ·{' '}
            {timed ? time(t) : comic ? 'Página ' + (i + 1) : 'Trecho ' + (i + 1)}
          </small>
        </div>
        {ready&&timed&&!listening&&!drill&&<>
          <Companion key={w.id} msg={api.msg} current={()=>{
            const at=screen.current?.currentTime??t
            const before=cues.findLast(c=>!c.skip&&c.s+delay<(cue?cue.s+delay:at)-.02)
            return {line:cue?.body||'',ms:Math.max(0,Math.round(at*1000)),
              previous:()=>{if(before)seek(before.s)}}
          }}/>
        </>}
        {ready&&timed&&!drill&&<button className="icon" aria-label="Fila de reprodução" title="Playlist · Page Up / Page Down" onClick={()=>{closeDrawer();transcribe(false);queue.current?.open()}}><ListMusic/></button>}
        {ready&&!timed&&!drill&&<NextPart w={w} msg={api.msg} pause={()=>pauseMedia(screen.current)} quit={quit}/>}
        {(!timed || listening || (ready && !drill)) && <>
        {ready&&!drill&&<button className="icon room-search" title="Buscar na obra · Ctrl+F" aria-label="Buscar na obra"
          onClick={()=>{closeDrawer();selectTool('search')}}><Search/><span>Buscar</span></button>}
        <button
          className="icon room-japanese"
          title="Japonês da obra"
          aria-label="Japonês da obra"
          onClick={()=>{closeDrawer();selectTool('inspect')}}
        >
          <ChartNoAxesCombined /><span>Japonês</span>
        </button></>}
        {ready && !drill && <>
          <button className="icon" aria-label="Marcadores" title="Marcadores" onClick={()=>{closeDrawer();transcribe(false);selectTool('marks')}}><Bookmark /></button>
          {(novel || listening || (!timed && !comic)) && <>
          <button className="icon" aria-label="Mais opções da obra" title="Mais opções da obra"
            popoverTarget="reader-utilities" aria-expanded={utilities}
            onClick={()=>{closeDrawer();transcribe(false)}}>
            <Ellipsis />
          </button>
          <section className="reader-utilities" id="reader-utilities" aria-label="Opções da obra"
            popover="auto" onToggle={e=>setUtilities(e.currentTarget.matches(':popover-open'))}
            onClick={e=>{if((e.target as Element).closest('button')) e.currentTarget.hidePopover()}}
            onChange={e=>e.currentTarget.hidePopover()}>
            <strong>Leitura e narração</strong>
        {novel && layout && layout.chapters.length > 0 && (
          <label>Capítulo do livro<select
            className="chapter-choice"
            aria-label="Capítulo"
            value={layout.chapters.findLast((x) => x.line <= i)?.line ?? 0}
            onChange={(e) => jumpBook(+e.target.value)}
          >
            {layout.chapters.map((c, n) => (
              <option key={n} value={c.line}>
                {n + 1} ·{' '}
                {layout.chapters.filter((x) => x.title === c.title).length > 1
                  ? lines[c.line]?.slice(0, 30) || c.title
                  : c.title}
              </option>
            ))}
          </select></label>
        )}
        {!!info.chapters?.length && activeAudio && (
          <label>Capítulo do áudio<select
            aria-label="Capítulo do áudio"
            style={{ maxWidth: '25vw' }}
            value={
              timed
                ? Math.max(
                    0,
                    info.chapters.findLastIndex((r) => r.start <= t),
                  )
                : chapterIndex
            }
            onChange={(ev) => {
              const index = Number(ev.target.value)
              const mark = info.chapters![index]
              const el = screen.current
              if (!el) return
              boundary.current = 0
              el.currentTime = mark.start
              setChapterIndex(index)
              if (!timed) {
                const n = narration?.findIndex((r) => r && r.e > mark.start && r.s < mark.end) ?? -1
                if (n >= 0) page(n)
              }
            }}
          >
            {info.chapters.map((item, n) => (
              <option key={item.path} value={n}>
                {n + 1} · {item.title} · {time(item.start)}
              </option>
            ))}
          </select></label>
        )}
        {ready&&novel&&!!lines.length&&<button className={'icon'+(pinned?' on':'')} aria-label="Fixar consulta" aria-pressed={pinned}
          title="Fixar consulta" onClick={()=>{adapt(true);pin(!pinned)}}><PanelRightOpen/>{pinned?'Soltar consulta':'Fixar consulta'}</button>}
        {(listening || (!timed && !comic)) && (
          <button
            className="icon"
            title="Sincronizar narração"
            aria-label="Sincronizar narração"
            onClick={() => {
              setDuration(screen.current?.duration || 0)
              selectTool('sync')
            }}
          >
            <AudioLines /> Sincronizar narração
          </button>
        )}

          </section>
          </>}
        </>}
        {timed && drill && (
          <>
            <small>
              {drill.step + 1}/4 · {rounds[drill.step].label}
            </small>
            <button className="secondary" onClick={() => startRound(drill.step, drill.from)}>
              Reouvir
            </button>
            <button
              className="primary"
              onClick={() =>
                drill.step < 3
                  ? startRound(drill.step + 1, drill.from)
                  : drill.until + 1 < cues.length
                    ? startRound(0, drill.until + 1)
                    : endRound()
              }
            >
              {drill.step < 3
                ? 'Próxima etapa'
                : drill.until + 1 < cues.length
                  ? 'Próximo bloco'
                  : 'Concluir'}
            </button>
            <button className="textbtn" onClick={endRound}>
              Sair do treino
            </button>
          </>
        )}
        {timed && ready && !drill && (
          <>
            <button
              aria-pressed={repeating} title="Repetir fala"
              className={'secondary room-loop ' + (repeating ? 'on' : '')}
              onClick={() => {
                const selectedCue=excerpt?.cue??cue
                if (!repeating && !selectedCue) return api.msg('Selecione uma fala para repetir.')
                if (selectedCue && !repeating && screen.current) {
                  boundary.current=0
                  loop.current = padded(selectedCue)
                  screen.current.currentTime = loop.current.s
                  void playMedia(screen.current).catch((e) => api.msg(notifyError(e)))
                } else loop.current = null
                repeat(!repeating)
              }}
            >
              <Repeat />
              <span>Repetir</span>
            </button>
            {listening && (
              <button className="secondary" onClick={() => toggleDrawer('tracks')}>
                <Captions />
                Faixas
              </button>
            )}
            <button
              className={'icon ' + (drawer === 'options' ? 'on' : '')}
              aria-label="Ajustes de reprodução"
              title="Ajustes de reprodução"
              onClick={() => toggleDrawer('options')}
            >
              <Settings2 />
            </button>
            <button
              className={'icon ' + (panel ? 'on' : '')}
              aria-label="Alternar transcrição"
              title="Alternar transcrição"
              onClick={() => {
                closeDrawer()
                transcribe(!panel)
              }}
            >
              <PanelRight />
            </button>
          </>
        )}
        {!timed && !comic && (
          <button
            className="icon"
            aria-label="Aparência do leitor"
            title="Aparência do leitor"
            onClick={() => toggleDrawer('appearance')}
          >
            <Type />
          </button>
        )}
        {novel && (
          <button
            className="icon"
            aria-label="Tela cheia"
            onClick={() => window.dispatchEvent(new Event('nagi-fullscreen'))}
          >
            <Maximize />
          </button>
        )}
      </div>
      {drawer === 'appearance' && (
        <BookOptions close={closeDrawer} vertical={vertical} orient={orient} furigana={furigana}
          ruby={v=>{toggleRuby(v);localStorage.setItem('novel.ruby',v?'yes':'no')}}
          focus={dim} dim={v=>{setDim(v);localStorage.setItem('novel.focus',v?'yes':'no')}}
          margin={margin} pad={v=>{setMargin(v);localStorage.setItem('novel.margin',String(v))}}
          look={{ ...bookLook, size: font }} patch={p=>{bookPatch(p);if(p.size)size(p.size)}} />
      )}
      {(err || !ready || switching) && (
        <div className="play-notice" role="status">
          {!err && <LoaderCircle className="popspin" />}
          {err || (switching ? 'Preparando faixa compatível…' : preparing)}
          {!err && converted > 0 && <small>{time(converted)} de mídia preparados</small>}
          {timed && !listening && (
            <>
              {err && src.startsWith('mpv:') && (
                <button className="secondary" onClick={() => void switchAudio(audio, true)}>
                  Usar conversão de compatibilidade
                </button>
              )}
              <button className="secondary" onClick={openMpv}>
                <MonitorPlay />
                Abrir no mpv externo
              </button>
            </>
          )}
        </div>
      )}
      {ready && timed && (
        <div className={'watch ' + (panel ? '' : 'solo')}>
          <div className="videozone">
            <Player
              cover={coverOf(w)}
              initialSpeed={w.playback?.speed}
              onEnd={()=>{
                if (w.kind==='Vídeo' && !drill && !previewRef.current && !audition.current) {
                  const duration=screen.current?.duration || 0
                  evidence.finishVideo(duration,duration)
                  void saveState.current().catch(e=>api.msg(notifyError(e)))
                }
                queue.current?.ended()
              }}
              onPlaying={()=>queue.current?.resumed()}
              sections={chapterReport?.sections}
              goToChapter={moveTo}
              listening={listening}
              track={audio}
              nativeError={error}
              title={displayName}
              t={t}
              src={src}
              start={resumeAt.current}
              screen={screen}
              update={update}
              error={api.msg}
              showing={drawer === 'tracks'}
              tracks={() => toggleDrawer('tracks')}
              toggleSubs={() => (cues.length ? setVisibility(!hidden) : toggleDrawer('tracks'))}
              subtitles={!!cues.length && !hidden}
              hold={utilities || !!drawer || panel || !!dialog || !!tool || switching || !!drill}
              cycle={cycle}
              resume={resume}
              failed={() => {
                if (!forced.current && !listening) void switchAudio(audio, true)
                else error('Não foi possível reproduzir este arquivo no Nagi.')
              }}
              previous={cues.length ? () => sibling(-1) : undefined}
              next={cues.length ? () => sibling(1) : undefined}
            >
              {listening&&<label className="pq-sleep"><Timer size={16}/><select aria-label="Timer de descanso" onChange={e=>queue.current?.sleep(+e.target.value)}>
                <option value="0">Sem timer</option>{[5,15,30,60].map(n=><option key={n} value={n}>{n} min</option>)}<option value="-1">Fim do capítulo</option>
              </select></label>}
              {mask&&!listening&&<div className="caption-mask" aria-hidden="true"/>}
              <div
                className={'subline' + (subLook.backdrop ? ' backed' : '')}
                style={styleLook(subLook)}
              >
                {hidden && !drill ? null : drill && rounds[drill.step].hidden ? (
                  <span className="faint">Escuta sem legenda</span>
                ) : drill&&cue ? (
                  clickable(cue.body)
                ) : !drill&&cues[shown] ? (
                  clickable(cues[shown].body,shown,cues[shown])
                ) : cue&&!drill ? (
                  <button className="show-caption" onClick={e=>{e.stopPropagation();revealLine(index)}}>Revelar · V</button>
                ) : cues.length ? (
                  listening ? (
                    <span className="faint">Aguardando a próxima fala</span>
                  ) : null
                ) : (
                  <button
                    className="secondary"
                    onClick={() => {
                      pauseMedia(screen.current)
                      transcribe(true)
                    }}
                  >
                    Digitar frase do trecho
                  </button>
                )}
              </div>
              {!listening && !drawer && !panel && !drill && !dialog && !tool && !preview &&
                <SkipChapter work={w} db={api.db} t={t} jump={moveTo} />}
            </Player>
            {drawer === 'tracks' && (
              <TrackMenu
                study={<>
                <div className="caption-tools">
                  <label>Legenda de estudo
                    <select aria-label="Legenda de estudo" value={caption} disabled={!!drill} onChange={e=>{setCaption(e.target.value);if(hidden&&cues.length)setVisibility(true)}}>
                      <option value="normal">Normal</option><option value="novel">Só novidades</option>
                      <option value="after">Após a fala</option><option value="manual">Sob demanda</option>
                    </select>
                  </label>
                  {caption!=='normal'&&<small>Pressione V para revelar a fala atual.</small>}
                  {!listening&&<label><input type="checkbox" checked={mask} onChange={e=>setMask(e.target.checked)}/> Cobrir legenda gravada no vídeo</label>}
                </div>
                {!listening&&<ChapterTools w={w} db={api.db} media={screen} jump={moveTo}/>}
              </>}
              timing={!listening && !hidden && !changingSub && !switching && originalCues.length > 0 &&
                  <SubtitleTiming key={timing.key + ':' + audio} id={w.id} rows={originalCues} streams={streams}
                    track={selected} audio={audio} current={timing.current} apply={next=>{
                      timing.save(next)
                      shift(0)
                      loop.current = null
                      boundary.current = 0
                      api.msg(next ? 'Sincronização aplicada à legenda.' : 'Tempos originais restaurados.')
                    }}/>}
                streams={streams}
                audio={audio}
                sub={selected}
                hidden={hidden}
                external={external}
                chooseAudio={switchAudio}
                chooseSub={changeSub}
                browse={() => changeSub('browse')}
                opening={switching || changingSub}
                hasTranscript={!!automaticCues.current.length}
                close={closeDrawer}
                mpv={listening ? undefined : openMpv}
                delay={delay}
                shift={shift}
              />
            )}
            {drawer === 'options' && (
              <PlaybackOptions close={closeDrawer} look={subLook} patch={subPatch}
                video={!listening} filter={src.startsWith('mpv:')?filter:undefined}
                setFilter={async name=>{
                  const v=screen.current
                  if(v instanceof Mpv)try{
                    await v.filter(name)
                    setFilter(name)
                    localStorage.setItem('nagi.filter',name)
                  } catch(err){api.msg(notifyError(err))}
                }}
                tracks={()=>toggleDrawer('tracks')}
                trackName={streams.filter(s=>s.codec_type==='audio').map(trackDetails)[audio]?.name??'Sem faixa'}
                subtitleName={hidden||!cues.length?'Sem legendas':selected==='external'?'Legenda externa':
                  selected==='auto'?'Transcrição local':streams.filter(s=>s.codec_type==='subtitle').map(trackDetails)[selected]?.name || 'Legenda '+(selected+1)}
                autoPause={pauseOnEnd} changePause={changePause} margins={margins}
                hear={cue?()=>{const c=padded(cue);repeat(false);sample(c.s,c.e)}:undefined}
                delay={delay} shift={shift} />
            )}
          </div>
          {panel && (
            <aside className="transcript stack reader-cues">
              <div className="look-title">
                <span className="sheet-symbol"><Captions/></span>
                <h3>Transcrição</h3><small className="cue-count" aria-live="polite">{visibleCues.length} {visibleCues.length===1?'fala':'falas'}</small>
                <button
                  className="icon"
                  aria-label="Fechar transcrição"
                  onClick={() => transcribe(false)}
                >
                  <X />
                </button>
              </div>
              {excerpt && clip ? (
                <ClipSelection count={excerpt.last-excerpt.first+1} clip={clip} frame={frame} margins={margins}
                  playing={listeningClip}
                  loop={loopClip}
                  toggleLoop={()=>{if(audition.current)audition.current.loop=!loopClip;setLoopClip(!loopClip)}}
                  reset={()=>{setBefore(speechMargins.lead);setAfter(speechMargins.tail)}}
                  track={audio} delay={delay}
                  clear={clearExcerpt}
                  listen={hearClip}
                  create={()=>capture(excerpt.cue.body,0,excerpt.first,excerpt.cue)}>
                  {clickable(excerpt.cue.body, excerpt.first, excerpt.cue)}
                </ClipSelection>
              ) : !drill && cues.length > 0 && (
                <div className="cue-tools">
                  {cues.length>1 && <div className="cue-search"><Search/>
                    <input aria-label="Filtrar falas" type="search" placeholder="Buscar na transcrição" value={captionQuery} onChange={e=>findCaption(e.target.value)}
                      onKeyDown={e=>{
                        if(e.key!=='Enter'||e.nativeEvent.isComposing||!visibleCues.length)return
                        e.preventDefault()
                        const {a,n}=visibleCues[0]
                        seek(a.s)
                        document.querySelector<HTMLButtonElement>('#cue-'+n+' .seek')?.focus()
                      }}/>
                  </div>}
                  <button
                    className="train-listening" title="Treinar escuta em 4 etapas" aria-label="Treinar escuta em 4 etapas"
                    onClick={() =>
                      startRound(
                        0,
                        index >= 0
                          ? index
                          : cues.findIndex((c) => c.s + delay >= t) >= 0
                            ? cues.findIndex((c) => c.s + delay >= t)
                            : 0,
                      )
                    }
                  >
                    <AudioLines/><span>Treinar</span>
                  </button>
                  </div>
              )}
              {(cues.length === 0 || cropped) && (
                <>
                  <label>
                    Frase do trecho
                    <textarea value={body} onChange={(e) => write(e.target.value)} />
                  </label>
                  {textButton}
                </>
              )}
              <div className="scroll">
                {!visibleCues.length && !!cues.length && <small>Nenhuma fala encontrada.</small>}
                {visibleCues.map(({a,n}) => (
                  <div aria-current={n===index?'time':undefined} className={'cue ' + (n === index ? 'current' : '') +
                    (excerpt && n >= excerpt.first && n <= excerpt.last ? ' marked-caption' : '')}
                    id={'cue-' + n} key={n}>
                    {!drill && cues.length > 1 && (
                      <label className="cut-cue" title={excerpt?'Definir outro limite do trecho':'Começar seleção aqui'}>
                        <input className="mark-caption" type="checkbox"
                          aria-label={'Marcar fala ' + (n + 1) + ' para o cartão'}
                          checked={!!excerpt && n >= excerpt.first && n <= excerpt.last}
                          onChange={() => markCaption(n)} />
                          {excerpt && n >= excerpt.first && n <= excerpt.last ? <CueCheck/> : <Scissors/>}
                      </label>
                    )}
                    <button className="seek" title={'Ir para '+time(a.s)} onClick={() => seek(a.s)}>
                      {time(a.s)}
                    </button>
                    <button
                      className="cuebody"
                      lang="ja"
                      onClick={() => {
                        seek(a.s)
                      }}
                    >
                      {clickable(a.body, n, a)}
                    </button>
                  </div>
                ))}
              </div>
              {!drill&&!excerpt&&cues.length>1&&<footer className="cue-footer">
                <small><Scissors/> Marque o início e o fim do recorte.</small>
                <button type="button" aria-label="Localizar fala atual" title="Localizar fala atual" onClick={()=>{
                  const row=index>=0?index:cues.findIndex(c=>c.s+delay>=t)
                  findCaption('')
                  requestAnimationFrame(()=>document.getElementById('cue-'+(row<0?cues.length-1:row))?.scrollIntoView({block:'center'}))
                }}><Crosshair/> Agora</button>
              </footer>}
            </aside>
          )}
        </div>
      )}
      {ready && comic && (
        <MangaReader series={scope} previewOrigin={preview?.origin}
          id={w.id}
          pages={pages}
          index={i}
          total={numPages}
          isPdf={!!pdf}
          image={image}
          canvas={canvas}
          boxes={boxes}
          move={page}
          msg={api.msg}
          lookup={(text, offset, n, source, idx, target) => {
            write(text)
            setEditingBubble(boxes && n === i ? idx : null)
            cut('')
            capture(text, offset, n, undefined, undefined, undefined, source, target)
          }}
        >
          <aside className="transcript stack">
            <button
              className="primary"
              onClick={() => {
                try {
                  const a = image.current,
                    b = canvas.current
                  const jpg = a
                    ? pic(a, a.naturalWidth, a.naturalHeight)
                    : b
                      ? pic(b, b.width, b.height)
                      : ''
                  if (jpg) {
                    scan(jpg)
                    selectTool('scan')
                  } else api.msg('Aguarde o carregamento desta página.')
                } catch (e) {
                  api.msg(notifyError(e))
                }
              }}
            >
              <ScanText />
              OCR do balão
            </button>
            <h3>Texto da página</h3>
            {boxes?.bubbles.length ? (
              <small>Use Shift sobre um balão. Em Ajustar, confira o quadro antes de criar o cartão.</small>
            ) : null}
            {editable?.bubbles.map((b, k) => (
              <section key={k}>
                <button
                  disabled={scanning}
                  className="textbtn"
                  onClick={() => {
                    setEditingBubble(k)
                    write(b.text)
                    cut('')
                  }}
                >
                  Balão {k + 1} ·{' '}
                  {b.corrected?'Corrigido':bubbleIssue(b,editable?.bubbles[k-1])||'Editar'}
                </button>
                <div className="jtext">{clickable(b.text,i,cue,{box:b.box,width:editable!.width||image.current?.naturalWidth||0,height:editable!.height||image.current?.naturalHeight||0})}</div>
              </section>
            ))}
            {body && !bubble && <div className="jtext">{clickable(body)}</div>}
            {!editable&&pages[i]?.text.map((s, k) => (
              <div className="jtext" key={k}>
                {clickable(s)}
              </div>
            ))}
            <label>
              {bubble ? 'Editar balão ' + (editingBubble! + 1) : 'Frase do balão'}
              <textarea
                value={body}
                onChange={(e) => write(e.target.value)}
                placeholder="Cole ou digite o trecho em japonês"
              />
            </label>
            {bubble && (
              <button className="secondary" onClick={rescan} disabled={scanning}>{scanning?'Lendo área…':'Reler somente este balão'}</button>
            )}
            {bubble && (
              <button
                className="secondary"
                disabled={scanning || !body.trim() || body.trim() === bubble.text}
                onClick={saveBubble}
              >
                Salvar correção
              </button>
            )}
            {textButton}
          </aside>
        </MangaReader>
      )}
      {ready && novel && lines.length > 0 && (
        <div className="book-trace">
          <span style={{ width: ((i + 1) * 100) / lines.length + '%' }} />
          <small>{(((i + 1) * 100) / lines.length).toFixed(1)}%</small>
        </div>
      )}
      {ready && !timed && !comic && (
        <NovelReader
          {...{
            lines,
            i,
            font,
            vertical,
            cover,
            image,
            layout,
            furigana,
            padding: margin,
            focusLine: dim,
            clickable,
            narration,
            activeAudio,
            sample,
          }}
          msg={api.msg}
          page={jumpBook}
          track={page}
          typography={JSON.stringify([bookLook,pinned,adaptive])}
        />
      )}
      {!timed && !comic && activeAudio && (
        <BookBar
          audio={activeAudio}
          chapter={info.chapters?.[chapterIndex]?.title||layout?.chapters.findLast(c=>c.line<=i)?.title||displayName}
          synced={!!narration?.length}
          msg={api.msg}
          follow={follow}
          toggle={() => {
            following(!follow)
            if (!follow && screen.current) {
              const at = screen.current.currentTime
              const next = narration?.findIndex((r) => r && r.e > at) ?? -1
              if (next >= 0) page(next)
            }
          }}
          pending={info.syncMeta?.check.length || 0}
          review={() => selectTool('sync')}
          go={(step) => {
            const el = screen.current
            if (!el) return
            if (!narration?.length) {
              el.currentTime = Math.max(0, el.currentTime + step * 5)
              return
            }
            const n = adjacentCue(narration,el.currentTime,step)
            const row = narration[n]
            if (row) {
              el.currentTime = row.s
              page(n)
            }
          }}
        >
          <audio
            key={activeAudio}
            aria-label="Audiobook"
            crossOrigin="anonymous"
            src={activeAudio}
            ref={(el) => {
              screen.current = el
            }}
            onLoadedMetadata={(e) => {
              setDuration(e.currentTarget.duration)
              const r = narration?.[i] ?? narration?.slice(i).find(Boolean)
              if (r) e.currentTarget.currentTime = r.s
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget
              if (info.chapters?.length)
                setChapterIndex(
                  Math.max(
                    0,
                    info.chapters.findLastIndex((c) => c.start <= el.currentTime),
                  ),
                )
              if (boundary.current && el.currentTime >= boundary.current) {
                pauseMedia(el)
                boundary.current = 0
              }
              if (follow && tool !== 'sync' && narration?.length) {
                const n = narration.findIndex((r) => r && r.s <= el.currentTime && el.currentTime < r.e)
                if (n !== -1 && n !== i) page(n)
              }
            }}
          />
        </BookBar>
      )}
      {tool==='search'&&<ReaderSearch selection={search} select={setSearch} title={displayName} rows={searchRows}
        unit={timed?'Fala':comic?'Página':'Trecho'} close={close}
        current={timed?passageCursor(cues,t-delay):i} position={timed?t:undefined}
        pageCount={comic?numPages:undefined}
        jump={row=>previewAt(timed?row.time!:row.index,row)}
        replay={()=>{
          const window=recapWindow(t)
          previewAt(window.s)
          if(window.e>window.s)sample(window.s,window.e)
        }}/>}
      {tool === 'sync' && (
        <SyncEditor
          chapters={info.chapters}
          meta={info.syncMeta}
          w={w}
          rows={listening ? cues : info.sync || []}
          lines={listening ? cues.map((c) => c.body) : lines}
          duration={duration}
          audio={activeAudio}
          at={timed ? index : i}
          close={close}
          listen={sample}
          bind={(s) => {
            if (s === info.audio) return
            setDuration(0)
            assign((prev) => ({
              ...prev,
              audio: s,
              chapters: [],
              ...(prev.syncMeta && !prev.syncMeta.manual
                ? { sync: undefined, syncMeta: undefined }
                : {}),
            }))
            if ((!info.syncMeta || info.syncMeta.manual) && info.sync?.length)
              api.msg('Confira os tempos preservados antes de usar a nova narração.')
          }}
          apply={async (rows, inferred) => {
            await storeNote(w, 'sync', rows, inferred)
            assign((old) => ({
              ...old,
              sync: rows,
              syncMeta: inferred?.length
                ? { engine: 'Manual', check: [], manual: true, inferred }
                : undefined,
            }))
            if (listening) setCues(rows)
            close()
            api.msg('Sincronização salva.')
          }}
        />
      )}
      {tool === 'marks' && (
        <MarkList
          items={info.marks || []}
          pos={timed ? +t.toFixed(2) : i}
          label={
            timed
              ? time(t) + ' · ' + (cue?.body || w.title)
              : comic
                ? 'Página ' + (i + 1)
                : lines[i]?.slice(0, 45) || w.title
          }
          close={close}
          save={async (items) => {
            try {
              await note('marks', items)
              api.msg('Marcadores atualizados.')
            } catch (e) {
              api.msg(notifyError(e))
            }
          }}
          move={pos=>previewAt(pos)}
        />
      )}
      {tool === 'scan' && (
        <Scan
          image={scanSrc}
          close={close}
          apply={(s, jpeg) => {
            setEditingBubble(null)
            write(s)
            cut(jpeg)
            close()
            if (timed) {
              transcribe(true)
              closeDrawer()
            } else note('ocr', { ...info.ocr, [i]: s }).catch((e) => api.msg(notifyError(e)))
          }}
        />
      )}
      {tool === 'inspect' && (
        <Inspector
          part={displayName+(comic?' · Página '+(i+1):'')}
          api={api}
          through={comic || w.status === 'Concluída' ? Infinity : timed
            ? cues.reduce((last,c,n)=>c.s+delay<=t ? n : last,-1) : i}
          positions={timed ? cues.map(c => c.s) : undefined}
          close={close}
          sentences={timed ? cues.map((a) => a.body) : comic ? [...(pages[i]?.text || []), body] : lines}
          open={(h) => {
            close()
            if (timed && cues[h.line]) previewAt(Math.max(0,cues[h.line].s+delay))
            else if(novel && h.line !== i && !pinned) previewAt(h.line)
            // Let the inspector release its modal guard before opening the card.
            requestAnimationFrame(() =>
              capture(h.sentence, h.at, comic ? i : h.line, timed ? cues[h.line] : undefined, h))
          }}
        />
      )}
      {dialog && (
        <CaptureDialog
          key={dialog.serial}
          api={api}
          panelDraft={dialog.panelDraft}
          cap={dialog.cap}
          anchor={dialog.anchor}
          onSaved={()=>{
            if(!dialog.fromSelection || dialog.serial!==popSerial.current)return
            clearExcerpt()
            transcribe(false)
          }}
          close={() => edit((prev) => (prev?.serial === dialog.serial ? null : prev))}
        />
      )}
    </div>
  )
}
