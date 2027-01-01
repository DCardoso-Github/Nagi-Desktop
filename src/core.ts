import { collectionSettings, project } from './collectionV2.js'
import { displayTitle } from './seasonTitle'
import { invoke, convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
export type Work = {
  playback?: {duration?:number; speed?:number; selection?:number[]}
  generation?:string
  archived?:boolean
  personal?:{favorite?:boolean; lists?:string; notes?:string}
  lastDay?:string
  statusAt?:number
  resumeAt?:number
  completed?:string
  fileRevision?: string | null
  processingRevision?: number | null
  narrated?: number
  added?: number
  jumpTo?: number
  id: string
  title: string
  kind: string
  path: string
  subtitle: string
  progress: string
  position: number
  status: string
  changed: number
  cover: string
  series?: string
  edition?: string
  editionId?: string | null
  adaptationId?: string | null
  adaptationTitle?: string | null
  franchiseId?: string | null
  franchiseTitle?: string | null
  part?: number
  partPlan?: string | null
  importBatch?: string | null
  originalPath?: string | null
  external?: number | null
  fileOnline?: number | null
  processingState?: string | null
  shelves?: string
  metadata?: string
  identity?: string
  identityKey?: string | null
  autoCover?: string
  identification?: string
  suggestions?: string
  linkedBook?: string
  linkedAudio?: string
  chapterCount?: number
  chapterWarning?: string
  units?: number
  total?: number
  unit?: string
  rating?: number
  notes?: string
}
export type Card = {
  frequency?: number
  overrideLevel?:string
  levelSource?: 'manual'|'reference'|'dictionary'|'estimated'
  flag?: string
  favorite?: boolean
  deferred?: number
  recall?: number
  s90?: number
  curve?: number[]
  fast?: number
  exampleOrder?: string | null
  previousOrder?: string | null
  definitionRich?: string | null
  memoRich?: string | null
  suspended?: number
  usage?: string | null
  anki?: 'context' | 'grammar' | 'writing' | 'sentence' | null
  id: string
  created: number
  term: string
  reading: string
  source: string
  definition: string
  deck: string
  kind: string
  word_audio: string
  word_synth: number
  mastery: string
  level?: string
  levelEstimated?: boolean
  due: number
  reps: number
  stability: number
  difficulty?: number
  last_review: number
  labels?: string
  related?: string | null
  memo?: string | null
}
export type Example = {
  voice_enhanced?: number
  has_clip?: number
  translation?: string
  prompt?: string
  focus?: string
  start?: number
  id: string
  work: string
  card: string
  sentence: string
  target: string
  offset16: number
  pos: number
  image: string
  voice: string
  synth: number
  tts?: number
  created: number
}
export type Entry = {
  heading?: string
  prefix?: string
  images?: { id: number; caption: string; icon: boolean }[]
  voice?: string
  details?: {
    examples: { text: string; lang: string; translation?: string; translationLang?: string }[]
    notes: string[]
    tags: string[]
  }
  entryNotes?: string[]
  previousDefinition?: string
  term: string
  reading: string
  definition: string
  kind: string
  source: string
  ref: string
  surface?: string
  level?: string
  levelEstimated?: boolean
}
export type Session = {
  legacy?:boolean
  day?:string
  title?: string
  kind?: string
  chars?: number | null
  pages?: number | null
  listening?: number | null
  id: string
  work: string
  stamp: number
  seconds: number | null
  note: string
  manual: number
}
export type Next = { delay: number; grade: number }
export type Data = {
  readerSession?: string
  deckNames?: string[]
  libraryRevision?: number
  drafts?: number
  // Only the detached card browser receives a rolling review window.
  partialHistory?: boolean
  queuePending?: boolean
  homeTotals?: { pending?: boolean; due: number; fresh: number; answers: { stamp: number; total: number }[] }
  instant?: import('./reviewQueue').Instant | null
  trash?: Pick<Work, 'id' | 'kind' | 'title'>[]
  works: Work[]
  sources?: Work[]
  cards: Card[]
  examples: Example[]
  captures?: { example: string; session: string }[]
  sessions: Session[]
  removedPackages?: { title:string }[]
  imports?: { file: string; result: string; total: number | null }[]
  packages: { title: string; entries: number; revision: string; enabled: number }[]
  reviews: { interval?:number; due?:number; stability?:number; difficulty?:number; s90?:number; fast?:number; reviewMeta?:string; id?: string; example?: string; card: string; stamp: number; grade: number; skill?: string|null; duration?: number }[]
  levels: { level: string; total: number }[]
  settings: { key: string; value: string }[]
}
export type Cue = { s: number; e: number; body: string; skip?: boolean }
export const initial: Data = {
  works: [],
  cards: [],
  examples: [],
  sessions: [],
  packages: [],
  reviews: [],
  levels: [],
  settings: [],
}
export const kinds = ['Vídeo', 'Escuta', 'Novel', 'Mangá', 'Anime', 'Filme', 'Série']
export const statuses = ['Em andamento', 'Concluída', 'Pausada', 'Planejada', 'Abandonada']
export const exts = [
  'mp4',
  'mkv',
  'webm',
  'txt',
  'epub',
  'zip',
  'cbz',
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
]
export const voices = ['mp3', 'wav', 'flac', 'm4a', 'm4b', 'ogg', 'opus', 'aac']
export const mediaFiles = [...exts, ...voices]
export const mediaKind = (path: string) => {
  const suffix = ext(path) || ''
  return voices.includes(suffix)
    ? 'Escuta'
    : ['mp4', 'mkv', 'webm'].includes(suffix)
      ? 'Vídeo'
      : ['txt', 'epub'].includes(suffix)
        ? 'Novel'
        : 'Mangá'
}
export const subs = ['srt', 'vtt', 'ass']
const captures = new Set<Promise<unknown>>()
export const finishCaptures = () => Promise.allSettled([...captures])
export const call = <T = unknown>(action: string, payload: object = {}) => {
  const pending = invoke<T>('request', { action, payload })
  if (action === 'snapshot' || action === 'browserSnapshot' || action === 'homeSummary') return pending.then(data => {
    // Normalize the visible labels without touching originals or stored provider records.
    const view = data as Partial<Data>
    if(view.works && view.sessions) Object.assign(view,project(view.works,view.sessions,collectionSettings(view.settings||[]),view.settings))
    for (const row of [...(view.works ?? []), ...(view.trash ?? []), ...(view.sessions ?? [])]) {
      if ('title' in row && typeof row.title === 'string') row.title = displayTitle(row.title)
    }
    return data
  })
  if (action === 'capture') {
    captures.add(pending)
    const drop = () => captures.delete(pending)
    pending.then(drop, drop)
  }
  return pending
}
export const url = (s: string) => (s ? convertFileSrc(s) : '')
export const choose = (extensions: string[], name = 'Arquivos') =>
  open({ multiple: false, filters: [{ extensions, name }] })
export const base = (s: string) => s.split(/[/\\]/).at(-1) ?? s
export const ext = (s: string) => s.split('.').at(-1)?.toLowerCase()
export const num = (n: number) => n.toLocaleString('pt-BR')
export const time = (s: number) =>
  [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.floor(s % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
    .replace(/^00:/, '')
export const lengthLabel = (ms: number) =>
  ms < 3600000
    ? Math.round(ms / 60000) + ' min'
    : ms < 86400000
      ? Math.round(ms / 3600000) + ' h'
      : Math.round(ms / 86400000) + ' d'
export const dateLabel = (n: number) =>
  new Date(n).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
export const seen = (s: Session[]) => s.reduce((a, v) => a + (v.seconds ?? 0), 0)
export function mastery(c: Card) {
  return (
    c.mastery ||
    (c.reps === 0
      ? 'Novo'
      : c.stability >= 21 && c.reps >= 3 && c.due > Date.now()
        ? 'Dominado'
        : 'Aprendendo')
  )
}
export function timecode(v: string) {
  const a = v.replace(',', '.').trim().split(':').map(Number)
  return a.reduce((t, n) => t * 60 + n, 0)
}
import { cleanSubtitle } from './japaneseCaption'
export function parseSubs(raw: string): Cue[] {
  const lines = raw
      .replace(/^\uFEFF/, '')
      .replace(/\r/g, '')
      .split('\n'),
    result: Cue[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    let begin = '',
      finish = '',
      phrase = ''
    if (/^Dialogue:/i.test(line)) {
      const fields = line.split(',')
      begin = fields[1]
      finish = fields[2]
      phrase = fields
        .slice(9)
        .join(',')
        .replace(/\\[Nn]/g, '\n')
    } else if (line.includes('-->')) {
      const a = line.split('-->')
      begin = a[0]
      finish = a[1].trim().split(/\s/)[0]
      while (lines[i + 1]?.trim() && !lines[i + 1].includes('-->'))
        phrase += (phrase ? '\n' : '') + lines[++i].trim()
    } else continue
    const body = cleanSubtitle(phrase)
    if (!body || !begin || !finish) continue
    const s = timecode(begin),
      e = timecode(finish)
    if (Number.isFinite(s) && Number.isFinite(e) && e > s && s >= 0) result.push({ s, e, body })
  }
  return result.sort((a, b) => a.s - b.s)
}
export function plainText(s: string) {
  return s
    .split(/\n+|(?<=[。！？])(?=[^」』])/u)
    .map((x) => x.trim())
    .filter(Boolean)
    .flatMap((s) => (s.length < 450 ? [s] : (s.match(/.{1,360}/gu) ?? [])))
}
export type Capture = {
  captureId?: string
  fileRevision?: string | null
  processingRevision?: number | null
  clip?: import('./subtitleRange').ClipOrigin
  session?: string
  work: Pick<Work, 'id'>
  sentence: string
  target: string
  offset16: number
  pos: number
  end?: number
  image?: string
  audio?: number
  audioStart?: number
  exactClip?: boolean
  cue?: Cue & { before: string; after: string }
  lookup?: string
  grammar?: boolean
}
export function sameDay(n: number) {
  return new Date(n).toDateString() === new Date().toDateString()
}
export function pic(src: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement, w: number, h: number) {
  if (!w || !h) return ''
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(w, 980)
  canvas.height = Math.round((canvas.width * h) / w)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.9)
}
export function notifyError(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}
