import type { Cue } from './core'

export type Passage = { index: number; body: string; time?: number }
export type PassageHit = Passage & { start?: number; end?: number }
export function normalized(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (k) => String.fromCharCode(k.charCodeAt(0) - 96))
    .replace(/\s+/gu, '')
}

export function passageIndex(rows: Passage[]) {
  return rows.filter((row) => row.body.trim()).map((row) => ({ ...row, key: normalized(row.body) }))
}

// The normalized index can be shorter or longer than the source. Preserve
// original UTF-16 boundaries, including half-width kana + dakuten and astral kanji.
const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' })
export function findPassages(
  rows: ReturnType<typeof passageIndex>,
  query: string,
  before: number,
  recentCount = 2,
): PassageHit[] {
  const needle = normalized(query)
  if (!needle) return rows.filter((row) => row.index < before).slice(-recentCount)
  const hits: PassageHit[] = []
  for (const row of rows) {
    let from = row.key.indexOf(needle)
    if (from === -1) continue
    const starts: number[] = [],
      ends: number[] = []
    if (row.key !== row.body) {
      for (const { segment, index } of graphemes.segment(row.body)) {
        const length = normalized(segment).length
        for (let j = 0; j < length; j++) {
          starts.push(index)
          ends.push(index + segment.length)
        }
      }
    }
    let previous = -1
    while (from >= 0) {
      const start = starts[from] ?? from
      const end = ends[from + needle.length - 1] ?? from + needle.length
      if (start !== previous) hits.push({ ...row, start, end })
      previous = start
      from = row.key.indexOf(needle, from + needle.length)
    }
  }
  return hits
}

export function resolvePosition(position: number, max: number, timed: boolean) {
  if (!Number.isFinite(position) || position < 0 || (!timed && !Number.isInteger(position))) return false
  return timed ? !Number.isFinite(max) || max <= 0 || position <= max : position < max
}

// A recap must end at the current position, even during a gap between subtitles.
export function recapWindow(at: number) {
  return { s: Math.max(0, at - 30), e: Math.max(0, at) }
}
export function passageCursor(cues: Cue[], at: number) {
  const next = cues.findIndex((c) => c.e > at)
  return next < 0 ? cues.length : next
}

// Use the leading edge of the viewport for vertical (right-to-left) and
// horizontal text. A paragraph longer than the viewport can span two pages.
export function visibleParagraph(rects: DOMRect[], view: DOMRect, vertical: boolean) {
  const extent = vertical ? view.width : view.height
  const probe = Math.min(36, extent * 0.15)
  let chosen = -1,
    best = Infinity
  rects.forEach((r, i) => {
    const start = vertical ? view.right - r.right : r.top - view.top
    const end = vertical ? view.right - r.left : r.bottom - view.top
    if (end <= 0 || start >= extent) return
    const distance = Math.max(0, start - probe, probe - end)
    if (distance < best) {
      chosen = i
      best = distance
    }
  })
  return chosen
}
