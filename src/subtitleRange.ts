import type { Cue } from './core'

// Match the native handles used for synchronized novels and refreshed cues.
export const speechMargins = { lead: 0.12, tail: 0.16 }

export type Bounds = { anchor: number; edge: number }

export function selectLine(current: Bounds | undefined, row: number): Bounds | undefined {
  if (!current) return { anchor: row, edge: row }
  if (row === current.anchor && row === current.edge) return undefined
  return { anchor: current.anchor, edge: row }
}

// The first click anchors the range. An earlier second click is valid too.
// Keep UTF-16 offsets so repeated targets point at the correct occurrence.
export function joinedCues(cues: Cue[], range?: Bounds) {
  if (!range) return
  const first = Math.min(range.anchor, range.edge)
  const last = Math.max(range.anchor, range.edge)
  if (!cues[first] || !cues[last]) return
  const offsets: number[] = []
  let body = '',
    s = Infinity,
    e = -Infinity
  for (let i = first; i <= last; i++) {
    const line = cues[i]
    s = Math.min(s, line.s)
    e = Math.max(e, line.e)
    if (/([\p{Script=Latin}\d]|[.!?,;:])$/u.test(body) && /^[\p{Script=Latin}\d]/u.test(line.body))
      body += ' '
    offsets.push(body.length)
    body += line.body
  }
  return { first, last, offsets, cue: { body, s, e } }
}

export function clipWindow(c: Cue, delay: number, lead: number, tail: number, duration?: number) {
  const round = (v: number) => Math.round(v * 1e6) / 1e6
  const end = c.e + delay + tail
  return {
    ...c,
    s: round(Math.max(0, c.s + delay - lead)),
    e: round(duration && duration > 0 ? Math.min(duration, end) : end),
  }
}
export function frameTime(clip: Cue, percent: number) {
  // Avoid a seek past the last frame of the video.
  const latest = Math.max(clip.s, clip.e - 0.05)
  return Math.min(latest, clip.s + ((clip.e - clip.s) * Math.max(0, Math.min(percent, 100))) / 100)
}
export function preciseTime(seconds: number) {
  const tenths = Math.max(0, Math.round(seconds * 10))
  const sec = String(Math.floor(tenths / 10) % 60).padStart(2, '0')
  return Math.floor(tenths / 600) + ':' + sec + ',' + (tenths % 10)
}
export function validClip(c: Cue) {
  return c.s >= 0 && Number.isFinite(c.e) && c.e > c.s && Math.round((c.e - c.s) * 1e6) <= 90e6
}

export type ClipOrigin = {
  first: number
  lines: Cue[]
  track: number
  subtitle: 'auto' | 'external' | number
  delay: number
  lead: number
  tail: number
  duration?: number
  start: number
  end: number
  frame?: number
  customAudio?: boolean
}

export function clipOrigin(
  cues: Cue[],
  span: NonNullable<ReturnType<typeof joinedCues>>,
  options: Omit<ClipOrigin, 'lines' | 'first' | 'start' | 'end'>,
) {
  const { first, last, cue } = span
  const { delay, lead, tail } = options
  const duration =
    options.duration && Number.isFinite(options.duration) && options.duration > 0
      ? options.duration
      : undefined
  const { s: start, e: end } = clipWindow(cue, delay, lead, tail, duration)
  const clip: ClipOrigin = {
    ...options,
    duration,
    first,
    start,
    end,
    lines: cues.slice(first, last + 1).map(({ s, e, body }) => ({ s, e, body })),
  }
  return {
    clip,
    cue: { ...cue, before: cues[first - 1]?.body || '', after: cues[last + 1]?.body || '' },
  }
}

export const clipSeconds = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + ' s'
export const syncLabel = (n: number) => (n > 0 ? '+' : '') + clipSeconds(n)
export function clipClock(s: number) {
  const ms = Math.round(s * 1000)
  const fraction =
    String(ms % 1000)
      .padStart(3, '0')
      .replace(/0+$/, '') || '0'
  return (
    Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + ',' + fraction
  )
}
