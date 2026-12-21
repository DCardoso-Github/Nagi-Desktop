import { call, parseSubs, type Cue } from './core'
import { matchBook, refineNarration, type Emissions, type Reference } from './textTiming'

type Part = {
  srt: string
  tokens: Emissions[]
  key: string
  engine: string
  start: number
  end: number
  total: number
}
export type SyncMeta = {
  engine: string
  check: number[]
  inferred?: number[]
  measured?: number[]
  manual?: boolean
}
export type ChapterSub = { start: number; end: number; sub: string }
export function chapterCues(parts?: ChapterSub[]) {
  return (parts || []).flatMap(({ start, end, sub }) =>
    parseSubs(sub)
      .map((r) => ({ ...r, s: r.s + start, e: Math.min(end, r.e + start) }))
      .filter((r) => r.s >= start && r.s < r.e),
  )
}
export function listeningCues(source: { linked?: Cue[]; chapterSubs?: ChapterSub[]; sub?: string }) {
  if (source.linked?.length) return source.linked
  const captions = chapterCues(source.chapterSubs)
  return captions.length ? captions : parseSubs(source.sub || '')
}
export type Alignment = ReturnType<typeof matchBook> & SyncMeta

// Keep every verified timing from the primary source. Only fill complete gaps
// when the second source has measured boundaries between the same neighbors.
export function completeAlignment(primary: Alignment, other: Alignment): Alignment {
  if (primary.rows.length !== other.rows.length || !primary.check.length) return primary
  if (primary.manual || primary.rows.some((r, i) => r.body !== other.rows[i].body)) return primary
  if (!primary.anchored) return other.anchored ? other : primary
  const rows = primary.rows.slice()
  const pending = new Set([...other.check, ...(other.inferred ?? [])])
  const measured = new Set(primary.measured)
  const verified = new Set(other.measured)
  const check: number[] = []
  for (let i = 0; i < primary.check.length;) {
    const start = primary.check[i++]
    let end = start + 1
    while (primary.check[i] === end) {
      i++
      end++
    }
    const left = rows[start - 1]?.e ?? 0
    const right = rows[end]?.s ?? Infinity
    const patch = other.rows.slice(start, end)
    if (
      patch.every(
        (r, j) =>
          !pending.has(start + j) &&
          r.body === rows[start + j].body &&
          r.s >= (patch[j - 1]?.e ?? left) &&
          Number.isFinite(r.e) &&
          r.e > r.s &&
          r.e <= right,
      )
    ) {
      patch.forEach((r, j) => {
        if (verified.has(start + j)) measured.add(start + j)
        rows[start + j] = r
      })
    } else {
      for (let n = start; n < end; n++) check.push(n)
    }
  }
  if (check.length === primary.check.length) return primary
  return {
    rows,
    check,
    anchored: rows.length - check.length,
    inferred: primary.inferred,
    measured: [...measured].sort((a, b) => a - b),
    engine: primary.engine + ' + ' + other.engine,
  }
}

export function segmentRows(part: Part): Reference[] {
  const rows = parseSubs(part.srt)
  return rows
    .map((r, i) => ({
      body: r.body,
      s: r.s + part.start / 1000,
      e: Math.min(part.start / 1000 + r.e, part.end / 1000),
      tokens: part.tokens.length === rows.length ? part.tokens[i] : undefined,
    }))
    .filter((r) => r.e > r.s)
}

export function compareBook(
  lines: string[],
  cues: Reference[],
  engine: string,
  duration: number,
): Alignment {
  const valid = cues.filter((r) => r.s >= 0 && r.e <= duration + 0.3 && r.s < r.e)
  return { ...matchBook(lines, valid), engine }
}

export async function voiceTiming(
  work: string,
  lines: string[],
  duration: number,
  progress: (done: number, total: number) => Promise<boolean>,
  from = 0,
  to = duration,
): Promise<Alignment | null> {
  if (!lines.length || !(duration > 0) || from < 0 || to <= from || to > duration + 0.3)
    throw Error('Confira o texto e o intervalo da narração.')
  const speech = await transcribeAudio(work, progress, from, to)
  return speech ? compareBook(lines, speech.reference, speech.engine, duration) : null
}

export async function transcribeAudio(
  work: string,
  progress: (done: number, total: number) => Promise<boolean>,
  from = 0,
  to = Infinity,
) {
  let start = 0,
    key: string | undefined
  const engines = new Set<string>(),
    reference: Reference[] = []
  while (start < to * 1000) {
    const part: Part = await call<Part>('narrate', { work, start, key })
    if (part.start !== start || part.end <= start || part.end > part.total)
      throw Error('Trecho de áudio inválido.')
    key = part.key
    start = part.end
    engines.add(part.engine)
    for (const r of segmentRows(part)) {
      if (r.e > from && r.s < to) reference.push(r)
    }
    if (!(await progress(Math.ceil(start / 1000), Math.ceil(part.total / 1000)))) return null
    if (part.end === part.total) break
  }
  if (!reference.length) throw Error('Não encontrei fala japonesa no intervalo selecionado.')
  return { reference, engine: [...engines].join(' + ') }
}

export function activeRows(rows: Cue[] | undefined, meta: SyncMeta | undefined) {
  const pending = new Set(meta?.check)
  return rows?.map((r, i) => (pending.has(i) || r.skip || r.e <= r.s ? undefined : r))
}
export async function refineBook(
  work: string,
  base: Alignment,
  reference: Reference[],
  withVoice = false,
) {
  const encoded = await call<string>('evidence', { work })
  const signal = Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0))
  const raw = await call<Part | null>('evidence', { work, voice: true, cached: !withVoice })
  if (!raw) return refineNarration(base, reference, signal)
  const speech = segmentRows({ ...raw, start: 0, end: signal.length * 10 })
  const result = refineNarration(base, reference.length ? reference : speech, signal, speech)
  return {
    ...result,
    engine: result.engine.includes('Fushi Subtitles')
      ? result.engine
      : result.engine + ' + Fushi Subtitles',
  }
}

type Measurements = {
  device: string
  measured: Partial<Record<number, { s: number; e: number; method: 'silence' | 'tokens' }>>
}
export function applyMeasurements(base: Alignment, data: Measurements): Alignment {
  const rows = base.rows.map((row) => ({ ...row })),
    pending = new Set(base.inferred),
    measured = new Set(base.measured)
  const unverified = new Set(base.check)
  const ids = [...pending].sort((a, b) => a - b)
  for (let i = 0; i < ids.length;) {
    const from = i++
    while (i < ids.length && ids[i] === ids[i - 1] + 1) i++
    const group = ids.slice(from, i)
    const start = group[0],
      end = group.at(-1)!
    const left = rows[start - 1],
      right = rows[end + 1]
    if (
      !left ||
      !right ||
      left.skip ||
      right.skip ||
      unverified.has(start - 1) ||
      unverified.has(end + 1)
    )
      continue
    // Treat an adjacent group atomically. A bad cut cannot push the next
    // example into its neighbour, or overwrite a manually accepted timestamp.
    let prev = left.e
    if (
      !group.every((n) => {
        const t = data.measured[n]
        if (
          !t ||
          !rows[n] ||
          rows[n].skip ||
          unverified.has(n) ||
          !Number.isFinite(t.s) ||
          !Number.isFinite(t.e) ||
          t.s < prev ||
          t.e - t.s < 0.095 ||
          t.e > right.s ||
          !['tokens', 'silence'].includes(t.method)
        )
          return false
        prev = t.e
        return true
      })
    )
      continue
    for (const n of group) {
      const { s, e } = data.measured[n]!
      rows[n] = { ...rows[n], s, e }
      pending.delete(n)
      measured.add(n)
    }
  }
  const label = 'Qwen3 · ' + (data.device === 'CUDAExecutionProvider' ? 'CUDA' : 'CPU')
  return {
    ...base,
    rows,
    inferred: [...pending],
    measured: [...measured].sort((a, b) => a - b),
    engine:
      base.engine.includes('Qwen3') || pending.size === ids.length
        ? base.engine
        : base.engine + ' + ' + label,
  }
}
export async function measureBook(work: string, base: Alignment) {
  if (!base.inferred?.length) return base
  const result = await call<Measurements | null>('evidence', {
    work,
    measure: true,
    rows: base.rows,
    inferred: base.inferred,
  })
  if (!result)
    throw Error('Instale o motor local pelo script prepare-alignment.ps1 para medir os tempos.')
  return applyMeasurements(base, result)
}
