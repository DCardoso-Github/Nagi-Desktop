import { useEffect, useRef, useSyncExternalStore } from 'react'
import { base, call, notifyError } from './core'
import { identifyName, libraryTitle } from './identity'
import { identify } from './dossier.js'
import { mangaNumbers, mangaFile, type Item } from './mediaHub.js'
import { wake } from './processing'
import type { Services } from './ui'

type State = 'queued' | 'finding' | 'choose' | 'downloading' | 'paused' | 'importing' | 'done' | 'error'
export type Entry = { index: number; name: string; size: number; path?: string }
export type Choice = { index: number; number: number; season: number }
type Request = {
  hash: string
  title: string
  item: Item
  n: number
  season: number
  subtitle?: string
  source?: string
}
type Stats = { bytes: number; total: number; speed: number; checking: boolean }
export type Download = Request & {
  state: State
  pending?: { index: number; work: string }
  files?: Entry[]
  choices?: Choice[]
  stats?: Stats
  note?: string
  work?: string
  imported?: number
}
const key = 'nagi-downloads-v1'
const listeners = new Set<() => void>()
let queue: Download[] = []
let active = ''
let services: Services | undefined
try {
  const rows = JSON.parse(localStorage.getItem(key) || '[]')
  queue = rows
    .filter((r: Download) => /^[a-f0-9]{40}$/.test(r.hash) && r.item?.title)
    .map((r: Download) =>
      ['downloading', 'finding', 'importing'].includes(r.state) ? { ...r, state: 'queued' } : r,
    )
} catch {
  /* New or unavailable WebView storage. */
}

export const isManga = (item: Item) => item.kind === 'Mangá' || item.format === 'MANGA'
export const unitOf = (item: Item) =>
  isManga(item) ? (item.mangaUnit === 'chapter' ? 'Capítulo' : 'Volume') : 'Episódio'
export function torrentHash(value: string) {
  const raw = value.trim()
  const match = /^magnet:\?/i.test(raw)
    ? new URLSearchParams(raw.slice(8))
        .getAll('xt')
        .map((s) => /^urn:btih:([a-f0-9]{40})$/i.exec(s)?.[1])
        .find(Boolean)
    : raw
  if (!match || !/^[a-f0-9]{40}$/i.test(match))
    throw Error('Informe um magnet BitTorrent v1 ou um hash de 40 caracteres.')
  return match.toLowerCase()
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useQueue() {
  return useSyncExternalStore(subscribe, () => queue)
}
function publish(rows: Download[], persist = true) {
  if (persist) localStorage.setItem(key, JSON.stringify(rows))
  queue = rows
  listeners.forEach((fn) => fn())
}
function change(hash: string, diff: Partial<Download>, persist = true) {
  publish(
    queue.map((d) => (d.hash === hash ? { ...d, ...diff } : d)),
    persist,
  )
}
export function enqueue(request: Request) {
  const hash = torrentHash(request.hash)
  if (queue.some((d) => d.hash === hash && d.state !== 'done')) return false
  publish([...queue.filter((d) => d.hash !== hash), { ...request, hash, state: 'queued' }])
  void pump()
  return true
}

// Match the requested edition before any payload is written. Never number a
// multi-file package by its directory order or treat a range as one volume.
export function suggest(row: Request, files: Entry[]): Choice[] | undefined {
  const manga = isManga(row.item)
  const unit = row.item.mangaUnit || 'volume'
  const parts: Choice[] = []
  const seen = new Set<string>()
  let unknown = false
  for (const file of files) {
    const name = base(file.name)
    if (
      /(?:^|[\s._-])(?:sample|nc(?:op|ed)\d*|trailer|preview|creditless|extras?)(?:[\s._-]|$)/i.test(
        file.name.replace(/[\\/]/g, ' '),
      )
    )
      continue
    const local = identifyName({ kind: manga ? 'Mangá' : 'Vídeo', path: name, title: name })
    const season = manga
      ? 0
      : local.season ||
        Number(file.name.match(/(?:^|[\\/])(?:Season|Temporada|S)\s*0*(\d+)[\\/]/i)?.[1]) ||
        row.season
    if (row.season && season !== row.season) continue
    const info = manga ? mangaFile(name, unit, 0) : null
    const range = manga ? mangaNumbers(name)[unit] : undefined
    if (range && range[0] !== range[1]) {
      unknown = true
      continue
    }
    const number = manga ? info?.number || local[unit] : local.episode
    if (
      (info && info.unit !== unit) ||
      /\d+\s*[-~～]\s*\d+\s*(?:巻|話|\.(?:cbz|zip|pdf|mkv|webm|mp4))/i.test(name)
    ) {
      unknown = true
      continue
    }
    if ((number && (number < 1 || number > 99999)) || (!number && !(row.n && files.length === 1))) {
      unknown = true
      continue
    }
    if (row.n && number && number !== row.n) continue
    const part = number || row.n
    const id = season + '/' + part
    if (seen.has(id)) return
    seen.add(id)
    parts.push({ index: file.index, season, number: part })
  }
  if (!parts.length || (!row.n && unknown) || (row.n && parts.length !== 1)) return
  return parts.sort((a, b) => a.season - b.season || a.number - b.number)
}

export function chooseFiles(hash: string, choices: Choice[]) {
  const row = queue.find((d) => d.hash === hash)
  if (!row || row.state !== 'choose') return
  if (
    !choices.length ||
    choices.some(
      (c) =>
        !Number.isInteger(c.number) ||
        c.number < 1 ||
        c.number > 99999 ||
        !Number.isInteger(c.season) ||
        c.season < 0 ||
        c.season > 500,
    ) ||
    new Set(choices.map((c) => c.season + '/' + c.number)).size !== choices.length
  )
    throw Error('Escolha arquivos e confira a numeração de cada parte.')
  change(hash, { choices, state: 'queued', note: '' })
  void pump()
}
export async function pause(hash: string) {
  const row = queue.find((d) => d.hash === hash)
  if (!row || !['queued', 'downloading', 'finding'].includes(row.state)) return
  change(hash, { state: 'paused' })
  if (active === hash) await call('torrent', { op: 'pause', hash })
}
export function resume(hash: string) {
  change(hash, { state: 'queued', note: '' })
  void pump()
}
export async function remove(hash: string) {
  if (queue.some((d) => d.hash === hash && d.state === 'importing')) return
  if (active === hash) await pause(hash)
  while (active === hash) await new Promise((r) => setTimeout(r, 150))
  await call('torrent', { op: 'clear', hash })
  publish(queue.filter((d) => d.hash !== hash))
}
async function integrate(d: Download, files: Entry[], choices: Choice[]) {
  let imported = d.imported || 0
  let work = d.work
  const manga = isManga(d.item)
  const kind = manga ? 'Mangá' : 'Vídeo'
  const unit = manga ? d.item.mangaUnit || 'volume' : 'episode'
  try {
    for (const c of choices) {
      const path = files.find((f) => f.index === c.index)?.path
      if (!path) throw Error('Arquivo ausente no pacote recebido.')
      const existing = services!.db.works.find((w) => {
        if (!d.item.key || w.kind !== kind || !w.path || w.fileOnline === 0) return false
        const a = identify(w)
        return (
          a.key === d.item.key &&
          a.part === c.number &&
          (manga ? a.chapter === (unit === 'chapter') : (a.season || 1) === (c.season || 1))
        )
      })
      const pending = d.pending?.index === c.index ? d.pending.work : undefined
      if (existing && !pending) {
        work ||= existing.id
        continue
      }
      const local = {
        ...identifyName({ kind, path, title: base(path) }),
        title: d.item.title,
        season: c.season || undefined,
        episode: undefined,
        volume: undefined,
        chapter: undefined,
        [unit]: c.number,
      }
      const title = libraryTitle(local, d.item)
      const id =
        pending ||
        (await call<string | null>('addWork', {
          kind,
          path,
          title,
          skipExisting: true,
          status: 'Em andamento',
          progress: '',
          subtitle: d.n && choices.length === 1 ? d.subtitle || '' : '',
        }))
      if (!id) continue
      work ||= id
      if (d.item.key) {
        change(d.hash, { pending: { index: c.index, work: id } })
        await call('identify', {
          op: 'save',
          work: id,
          local,
          result: d.item,
          copyTitle: title,
          state: 'manual',
          suggestions: [d.item],
        })
      }
      imported++
      change(d.hash, { work, imported, pending: undefined })
    }
  } finally {
    if (imported) {
      wake()
      await services!.refresh()
    }
  }
  const skipped = choices.length - imported
  const note = [
    imported === 1 ? '1 arquivo importado' : imported > 1 ? imported + ' arquivos importados' : '',
    skipped > 0 ? skipped + ' já na coleção' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  change(d.hash, {
    state: 'done',
    work,
    note,
    files: undefined,
    choices: undefined,
    source: undefined,
    subtitle: undefined,
  })
  services?.msg(d.item.title + ' · ' + note)
  // addWork stores a managed library copy before returning. Only temporary
  // pieces in Nagi's own download cache are eligible for removal.
  await call('torrent', { op: 'clear', hash: d.hash }).catch(() => {})
}

async function pump() {
  if (active || !services) return
  const row = queue.find((d) => d.state === 'queued')
  if (!row) return
  const hash = (active = row.hash)
  const request = { hash, manga: isManga(row.item), source: row.source }
  const interrupted = () => queue.find((d) => d.hash === hash)?.state === 'paused'
  let timer: ReturnType<typeof setInterval> | undefined
  try {
    let choices = row.choices
    if (!choices) {
      change(hash, { state: 'finding' })
      const files = await call<Entry[]>('torrent', { ...request, op: 'inspect' })
      if (interrupted() || !files) return
      choices = suggest(row, files)
      if (!choices) {
        change(hash, { state: 'choose', files })
        services.msg('Confira os arquivos em Tarefas → Downloads.')
        return
      }
    }
    if (interrupted()) return
    change(hash, { state: 'downloading', choices, files: undefined })
    timer = setInterval(async () => {
      const stats = await call<Stats>('torrent', { hash, op: 'status' }).catch(() => null)
      if (stats && active === hash && !interrupted()) change(hash, { stats }, false)
    }, 900)
    const files = await call<Entry[]>('torrent', {
      ...request,
      op: 'download',
      indices: choices.map((f) => f.index),
    })
    clearInterval(timer)
    if (interrupted() || !files) return
    const total = files.reduce((a, b) => a + b.size, 0)
    change(hash, { state: 'importing', stats: { bytes: total, total, speed: 0, checking: false } })
    await integrate(row, files, choices)
  } catch (e) {
    if (!interrupted()) {
      const diff = { state: 'error' as const, note: notifyError(e) }
      try {
        change(hash, diff)
      } catch {
        change(hash, diff, false)
      }
      services?.msg('Falha no download de ' + row.item.title + '. Confira em Tarefas.')
    }
  } finally {
    clearInterval(timer)
    active = ''
    void pump()
  }
}

// Lives in the main window, so navigating to the player never tears down a job.
export function useDownloads(api: Services, ready: boolean, show: () => void) {
  const latest = useRef(show)
  latest.current = show
  useEffect(() => {
    if (!ready) return
    services = api
    void pump()
  }, [api, ready])
  useEffect(() => {
    const open = () => latest.current()
    window.addEventListener('nagi-downloads', open)
    return () => window.removeEventListener('nagi-downloads', open)
  }, [])
}
