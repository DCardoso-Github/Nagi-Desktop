import type { Cue } from './core'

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
  let body = '', s = Infinity, e = -Infinity
  for (let i = first; i <= last; i++) {
    const line = cues[i]
    s = Math.min(s, line.s)
    e = Math.max(e, line.e)
    if (/([\p{Script=Latin}\d]|[.!?,;:])$/u.test(body) && /^[\p{Script=Latin}\d]/u.test(line.body)) body += ' '
    offsets.push(body.length)
    body += line.body
  }
  return { first, last, offsets, cue: { body, s, e } }
}

export function clipWindow(c: Cue, delay: number, lead: number, tail: number, duration?:number) {
  const end=c.e+delay+tail
  return { ...c, s: Math.max(0, c.s + delay - lead), e: duration && duration>0 ? Math.min(duration,end) : end }
}
export function frameTime(clip:Cue, percent:number) {
  // Avoid a seek past the last frame of the video.
  const latest=Math.max(clip.s,clip.e-.05)
  return Math.min(latest,clip.s+(clip.e-clip.s)*Math.max(0,Math.min(percent,100))/100)
}
export function preciseTime(seconds:number) {
  const tenths=Math.max(0,Math.round(seconds*10))
  const sec=String(Math.floor(tenths/10)%60).padStart(2,'0')
  return Math.floor(tenths/600)+':'+sec+','+(tenths%10)
}
export function validClip(c: Cue) {
  return c.e > c.s && c.e - c.s <= 90
}
