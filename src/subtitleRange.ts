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

export function clipWindow(c: Cue, delay: number, lead: number, tail: number) {
  return { ...c, s: Math.max(0, c.s + delay - lead), e: c.e + delay + tail }
}
export function validClip(c: Cue) {
  return c.e > c.s && c.e - c.s <= 90
}
