import type { Cue } from './core'

// Normalize only the comparison copy. Offsets in the reader refer to the original text.
const key = (s: string) =>
  Array.from(
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
      .replace(/[\s\p{P}\p{Z}]/gu, ''),
  )
export type Emissions = { t: string[]; o: number[] }
export type Reference = Cue & { tokens?: Emissions }
type Anchor = { book: number; speech: number }
type Point = { s: number; e: number; start: boolean; end: boolean; cue: number }

function timeline(ref: Reference[]) {
  const points: Point[] = [],
    chars: string[] = []
  ref.forEach(({ s, e, body, tokens }, cue) => {
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || s < 0) return
    const word = key(body)
    const measured = new Map<number, number>()
    if (
      tokens?.t?.length &&
      tokens.o?.length === tokens.t.length &&
      key(tokens.t.join('')).join('') === word.join('')
    ) {
      let count = 0,
        prior = s
      for (let i = 0; i < tokens.t.length; i++) {
        const at = s + tokens.o[i] / 1000
        if (at > prior && at < e && count > 0 && count < word.length) {
          measured.set(count, at)
          prior = at
        }
        count += key(tokens.t[i]).length
      }
    }
    measured.set(0, s)
    measured.set(word.length, e)
    let left = 0
    for (const right of [...measured.keys()].sort((a, b) => a - b)) {
      const start = measured.get(left)!,
        finish = measured.get(right)!
      for (let j = left; j < right; j++) {
        chars.push(word[j])
        points.push({
          cue,
          s: start + ((finish - start) * (j - left)) / (right - left),
          // Preserve the measured end exactly. A fractional rounding error can
          // otherwise make two consecutive cues look like they overlap.
          e: j + 1 === right ? finish : start + ((finish - start) * (j + 1 - left)) / (right - left),
          start: j === left,
          end: j + 1 === right,
        })
      }
      left = right
    }
  })
  return { points, chars }
}

// Unique phrases in monotonic order divide a novel into small independent alignments.
function anchors(book: string[], speech: string[], n = 8) {
  const positions = (chars: string[]) => {
    const out = new Map<string, number>()
    for (let i = 0; i + n <= chars.length; i++) {
      const text = chars.slice(i, i + n).join('')
      out.set(text, out.has(text) ? -1 : i)
    }
    return out
  }
  const a = positions(book),
    b = positions(speech)
  const candidates: Anchor[] = [],
    previous: number[] = [],
    tails: number[] = []
  for (const [phrase, i] of a) {
    const j = b.get(phrase) ?? -1
    if (i < 0 || j < 0) continue
    let lo = 0,
      hi = tails.length
    while (lo < hi) {
      const mid = (hi + lo) >> 1
      if (candidates[tails[mid]].speech < j) lo = mid + 1
      else hi = mid
    }
    previous.push(tails[lo - 1] ?? -1)
    tails[lo] = candidates.length
    candidates.push({ book: i, speech: j })
  }
  const chain: Anchor[] = []
  for (let at = tails.at(-1) ?? -1; at >= 0; at = previous[at]) chain.push(candidates[at])
  return chain.reverse()
}

function correspond(a: string[], b: string[]) {
  const map = new Int32Array(a.length).fill(-1)
  let x = 0,
    y = 0
  function gap(endA: number, endB: number) {
    // Skip large unrelated passages instead of allocating a novel-sized edit matrix.
    while (x < endA && y < endB && a[x] === b[y]) map[x++] = y++
    while (x < endA && y < endB && a[endA - 1] === b[endB - 1]) map[--endA] = --endB
    const h = endA - x,
      w = endB - y,
      k = w + 1
    if (!h || !w || h * w > 1_000_000 || Math.max(h, w) > 16000) return
    const cost = new Uint16Array((h + 1) * k)
    for (let j = 1; j <= w; j++) cost[j] = j
    for (let i = 1; i <= h; i++) {
      cost[i * k] = i
      for (let j = 1; j <= w; j++) {
        const n = i * k + j
        cost[n] = Math.min(
          cost[n - k] + 1,
          cost[n - 1] + 1,
          cost[n - k - 1] + Number(a[x + i - 1] !== b[y + j - 1]),
        )
      }
    }
    let i = h,
      j = w
    while (i && j) {
      const n = i * k + j,
        eq = a[x + i - 1] === b[y + j - 1]
      if (cost[n] === cost[n - k - 1] + Number(!eq)) {
        if (eq) map[x + i - 1] = y + j - 1
        i--
        j--
      } else if (cost[n] === cost[n - 1] + 1) j--
      else i--
    }
  }
  for (const p of anchors(a, b)) {
    if (p.book < x || p.speech < y) continue
    gap(p.book, p.speech)
    x = p.book
    y = p.speech
    for (let j = 0; j < 8; j++) map[x++] = y++
  }
  gap(a.length, b.length)
  return map
}

export function matchBook(lines: string[], reference: Reference[]) {
  const { points, chars } = timeline(reference)
  const keys = lines.map(key),
    book = keys.flat(),
    map = correspond(book, chars)
  const rows: Cue[] = lines.map((body) => ({ body, s: 0, e: 0 })),
    check: number[] = []
  let cursor = 0,
    anchored = 0
  const counts = new Map<string, number>(),
    found = new Map<string, number>()
  for (const k of keys) {
    const v = k.join('')
    counts.set(v, (counts.get(v) || 0) + 1)
  }
  for (let n = 0; n < keys.length; n++) {
    const k = keys[n],
      v = k.join('')
    const hits = map.subarray(cursor, cursor + k.length).filter((p) => p >= 0)
    cursor += k.length
    if (!hits.length) continue
    const first = hits[0],
      last = hits[hits.length - 1]
    const ratio = hits.length / Math.max(k.length, last - first + 1)
    const front = points[first],
      back = points[last]
    if (ratio < 0.8 || (hits.length < 5 && ratio !== 1) || !front.start || !back.end) continue
    // A large gap inside one sentence usually indicates an omitted paragraph.
    if (back.e - front.s > Math.max(16, k.length * 1.4)) continue
    rows[n] = { s: front.s, e: back.e, body: lines[n] }
    found.set(v, (found.get(v) || 0) + 1)
  }
  for (let n = 0; n < rows.length; n++) {
    const v = keys[n].join(''),
      r = rows[n]
    if (!r.e || (counts.get(v)! > 1 && counts.get(v) !== found.get(v)) || (n && rows[n - 1].e > r.s)) {
      r.s = r.e = 0
      check.push(n)
    } else anchored++
  }
  // Keep gaps visible in the editor. Only confirmed timings can feed card audio.
  for (let i = 0; i < rows.length;) {
    if (rows[i].e) {
      i++
      continue
    }
    const begin = i
    let mass = 0
    while (i < rows.length && !rows[i].e) {
      mass += Math.max(1, keys[i].length)
      i++
    }
    const from = rows[begin - 1]?.e ?? points[0]?.s ?? 0
    const end = rows[i]?.s ?? points.at(-1)?.e ?? from
    let t = from
    for (let j = begin; j < i; j++) {
      const next = t + (Math.max(0, end - from) * Math.max(1, keys[j].length)) / mass
      rows[j] = { ...rows[j], s: t, e: next }
      t = next
    }
  }
  return { rows, check, anchored }
}
// A sentence can straddle several subtitles, or two turns can share a subtitle.
// Use the acoustic valley around the proposed cut. Ratios alone never validate it.
function valley(signal: Uint8Array, guess: number, left: number, right: number) {
  const a = Math.ceil(left * 100),
    z = Math.floor(right * 100)
  const at = Math.round(guess * 100)
  const radius = Math.min(145, Math.max(28, (z - a) * 0.25))
  let peak = 0
  for (let j = Math.max(a, at - 165); j < Math.min(z, at + 165, signal.length); j++)
    peak = Math.max(peak, signal[j])
  if (peak < 32) return
  const floor = Math.max(16, Math.min(44, peak - 23))
  let best = Infinity,
    cut: number | undefined
  for (
    let j = Math.max(a + 11, Math.floor(at - radius));
    j < Math.min(z - 11, signal.length, at + radius);
    j++
  ) {
    if (signal[j] > floor) continue
    const start = j
    while (j < z - 10 && j < signal.length && signal[j] <= floor) j++
    const mid = Math.round((start + j) / 2)
    if (j - start < 6 || Math.abs(mid - at) > radius) continue
    let before = 0,
      after = 0
    for (let b = Math.max(a, start - 65); b < start; b++) before = Math.max(before, signal[b])
    for (let b = j; b < Math.min(z, j + 65, signal.length); b++) after = Math.max(after, signal[b])
    if (Math.min(before, after) < floor + 7) continue
    const cost = Math.abs(mid - at) - Math.min(34, j - start) * 1.6
    if (cost < best) {
      best = cost
      cut = mid / 100
    }
  }
  return cut
}

type Aligned = ReturnType<typeof matchBook> & { engine: string; inferred?: number[] }
export function refineNarration(
  base: Aligned,
  reference: Reference[],
  signal: Uint8Array,
  speech: Reference[] = [],
): Aligned {
  if (!base.check.length || !base.anchored || !reference.length) return base
  const rows = base.rows.map((r) => ({ ...r })),
    pending = new Set(base.check)
  const keys = rows.map((r) => key(r.body)),
    flat = keys.flat()
  const starts: number[] = [0]
  for (const word of keys) starts.push(starts.at(-1)! + word.length)
  const { points, chars } = timeline(reference),
    map = correspond(flat, chars)
  const detected = timeline(speech),
    spoken = speech.length ? correspond(flat, detected.chars) : undefined
  const inferred = new Set<number>(base.inferred)
  const cut = new Map<number, number>()
  const toc = rows.findIndex((r, i) => i < 50 && /^目次$/.test(keys[i].join('')))
  const tail = rows.findIndex(
    (r, i) => i > rows.length * 0.9 && /^(この物語はフィクション|奥付|発行日|©|出版情報)/u.test(r.body),
  )
  const intro =
    toc >= 0 && keys[toc + 1]?.length
      ? keys.findIndex(
          (word, i) => i > toc + 1 && i < toc + 80 && word.join('') === keys[toc + 1].join(''),
        )
      : -1
  const skip = (i: number) => {
    rows[i] = { body: rows[i].body, s: 0, e: 0, skip: true }
    pending.delete(i)
  }
  const matched = (i: number, m: Int32Array) =>
    m.subarray(starts[i], starts[i + 1]).filter((x) => x >= 0)
  for (const i of base.check) {
    const word = keys[i]
    if (!word.length || /^[＊*]+$/.test(rows[i].body)) {
      skip(i)
      continue
    }
    if (
      i < intro &&
      (i >= toc || /レイアウト|表示|ご覧になる|漢字が簡略/.test(rows[i].body)) &&
      matched(i, map).length < word.length * 0.8
    ) {
      skip(i)
      continue
    }
    if (tail >= 0 && i >= tail) {
      const first = points[map[starts[tail]]]
      if (first && flat.length - starts[tail] > Math.max(1, points.at(-1)!.e - first.s) * 18) {
        skip(i)
        continue
      }
    }
  }
  function edge(j: number, bookIndex: number) {
    if (cut.has(j)) return cut.get(j)
    const p = points[j]
    if (!p || p.start) return p?.s
    const cue = reference[p.cue]
    const a = spoken?.[bookIndex],
      b = spoken?.[bookIndex - 1]
    const boundary =
      a !== undefined && a >= 0
        ? detected.points[a]?.s
        : b !== undefined && b >= 0
          ? detected.points[b]?.e
          : undefined
    if (boundary !== undefined && spoken) {
      const context = spoken.subarray(Math.max(0, bookIndex - 9), bookIndex + 9)
      if (
        context.filter((x) => x >= 0).length >= context.length * 0.55 &&
        boundary > cue.s + 0.12 &&
        boundary < cue.e - 0.12 &&
        Math.abs(p.s - boundary) < 1.1
      ) {
        const time =
          valley(signal, boundary, Math.max(cue.s, boundary - 0.37), Math.min(cue.e, boundary + 0.37)) ??
          boundary
        cut.set(j, time)
        return time
      }
    }
    const pause = valley(signal, p.s, cue.s, cue.e)
    if (pause !== undefined) cut.set(j, pause)
    return pause
  }
  const alternatives = new Map<number, { s: number; e: number; estimated: boolean }>()
  const suggestions = new Map<number, { s: number; e: number; estimated: boolean }>()
  for (const i of pending) {
    const hits = matched(i, map),
      first = hits[0],
      last = hits[hits.length - 1],
      l = points[first],
      r = points[last]
    const len = keys[i].length
    const ratio = hits.length / Math.max(len, last - first + 1)
    let s: number | undefined,
      e: number | undefined,
      estimated = false
    if (l && ratio >= (len < 6 ? 1 : 0.8)) {
      if (
        len < 5 &&
        ![i - 1, i + 1].some(
          (n) =>
            n >= 0 &&
            n < rows.length &&
            keys[n].length &&
            matched(n, map).length >= keys[n].length * 0.8,
        )
      )
        continue
      s = l.start ? l.s : edge(first, starts[i])
      e = r.end ? r.e : edge(last + 1, starts[i + 1])
      estimated = !l.start || !r.end
      // A publisher footer sometimes gets appended to the final spoken cue.
      if (tail === i + 1 && rows[tail]?.skip && reference[r.cue].body.length > 100)
        e = reference[r.cue].e
    }
    // One caption can contain a complete stutter with a spelling variation.
    if (
      l?.start &&
      r.end &&
      l.cue === r.cue &&
      len >= 3 &&
      ratio >= 0.6 &&
      last - first <= len &&
      keys[i].join('').replace(/(.)\1+/gu, '$1') ===
        chars
          .slice(first, last + 1)
          .join('')
          .replace(/(.)\1+/gu, '$1')
    ) {
      s = l.s
      e = r.e
    }
    const backup = s !== undefined && e !== undefined ? { s, e, estimated } : undefined
    if (spoken) {
      const h = matched(i, spoken),
        a = detected.points[h[0]],
        b = detected.points[h[h.length - 1]]
      const score = h.length / Math.max(len, h[h.length - 1] - h[0] + 1)
      const at = base.rows[i]
      const local = a && b && a.s < at.e + 3 && b.e > at.s - 3
      if (local && score >= (len <= 4 ? 1 : 0.65)) {
        const exact = a.start && b.end && score >= 0.8
        const drift = !l || !r || Math.abs(l.s - a.s) > 1.3 || Math.abs(r.e - b.e) > 1.3
        if (exact || (drift && len >= 6)) {
          s = a.s
          e = b.e
          estimated = !exact
        } else {
          if (a.start && (s === undefined || Math.abs(s - a.s) < 0.65)) s = a.s
          if (b.end && (e === undefined || Math.abs(e - b.e) < 0.65)) e = b.e
        }
      }
    }
    if (
      backup &&
      backup.e - backup.s >= Math.max(0.14, len / 14) &&
      backup.e - backup.s <= Math.max(13, len * 1.35)
    )
      alternatives.set(i, backup)
    if (
      s !== undefined &&
      e !== undefined &&
      e - s >= Math.max(0.14, len / 14) &&
      e - s <= Math.max(13, len * 1.35)
    )
      suggestions.set(i, { s, e, estimated })
  }
  // Resolve short repeated replies by their two local neighbours, independently
  // of missing occurrences in other chapters. Never shift confirmed timestamps.
  let prev = 0
  const right = new Float64Array(rows.length)
  let next = Infinity
  for (let i = rows.length - 1; i >= 0; i--) {
    right[i] = next
    if (!pending.has(i) && !rows[i].skip) next = rows[i].s
  }
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].skip) continue
    if (!pending.has(i)) {
      prev = rows[i].e
      continue
    }
    const choices = [suggestions.get(i), alternatives.get(i)]
    const hits = matched(i, map),
      l = points[hits[0]],
      last = points[hits.at(-1)!]
    for (const idx of new Set([l?.cue, last?.cue])) {
      const cue = reference[idx]
      if (cue && key(cue.body).join('') === keys[i].join(''))
        choices.unshift({ s: cue.s, e: cue.e, estimated: false })
    }
    for (const candidate of choices) {
      if (!candidate) continue
      const s = Math.max(candidate.s, prev),
        e = Math.min(candidate.e, right[i])
      if (s - candidate.s > 0.35 || candidate.e - e > 0.35 || e - s < 0.14) continue
      rows[i] = { ...rows[i], s, e }
      pending.delete(i)
      if (candidate.estimated) inferred.add(i)
      prev = e
      break
    }
  }
  // Look inside a single subtitle again when the transcript contains a pause
  // spelling or the ASR transcribed the surrounding words but missed a reply.
  for (const i of pending) {
    const left = rows[i - 1],
      next = rows[i + 1]
    const lo = left && !pending.has(i - 1) && !left.skip ? left.e : 0
    const hi = next && !pending.has(i + 1) && !next.skip ? next.s : Infinity
    const hits = matched(i, map),
      l = points[hits[0]],
      last = points[hits.at(-1)!]
    if (!spoken || !l || !last || hits.length !== keys[i].length || last.cue !== l.cue) continue
    const cue = reference[l.cue]
    let s = Math.max(lo, l.s),
      e = Math.min(hi, last.e)
    if (!l.start && Math.abs(lo - s) < 0.65) s = lo
    if (!last.end && Math.abs(hi - e) < 0.65) e = hi
    if (e - s < 0.14 || e - s < keys[i].length / 14 || e - s > Math.max(10, keys[i].length)) continue
    // A measured interval of voice is required on both sides of an internal cut.
    const voiced = (a: number, b: number) =>
      signal.subarray(Math.floor(a * 100), Math.floor(b * 100)).some((v) => v > 36)
    if (
      !voiced(s, e) ||
      (!l.start && s !== lo && !voiced(cue.s, s)) ||
      (!last.end && e !== hi && !voiced(e, cue.e))
    )
      continue
    rows[i] = { ...rows[i], s, e }
    pending.delete(i)
    inferred.add(i)
  }
  // If the editor placed two sentences in one cue but the reader paused,
  // a single isolated burst inside the gap can be a short reply (え？, はい).
  // Check the adjacent subtitle, never stretch a generic gap to fill it.
  for (const i of pending) {
    if (!spoken || !i || i + 1 >= rows.length || pending.has(i - 1) || pending.has(i + 1)) continue
    const before = rows[i - 1],
      after = rows[i + 1],
      lo = before.e,
      hi = after.s
    if (before.skip || after.skip || hi <= lo || hi - lo > 12) continue
    const hits = matched(i, map),
      l = points[hits[0]],
      last = points[hits.at(-1)!]
    const size = keys[i].length
    if (!l || hits.length !== size || l.s > hi + 1 || last.e < lo - 1) continue
    const bursts: { s: number; e: number }[] = []
    for (let j = Math.ceil(lo * 100); j < Math.min(signal.length, hi * 100); j++) {
      if (signal[j] <= 36) continue
      const t = j / 100,
        prior = bursts.at(-1)
      if (prior && t - prior.e < 0.16) prior.e = t
      else bursts.push({ s: t, e: t })
    }
    const voiced = bursts.filter((x) => x.e - x.s >= 0.065)
    if (!voiced.length) continue
    const a = voiced[0],
      z = voiced.at(-1)!
    if (voiced.length > 1 && (size < 5 || Math.abs(last.e - z.e) > 0.9)) continue
    if (
      (a.s - lo < 0.06 && z.e - a.s < 0.25) ||
      z.e - a.s > Math.max(0.6, size * 0.7) ||
      z.e - a.s < size / 15
    )
      continue
    const s = Math.max(lo, a.s - 0.1),
      e = Math.min(hi, z.e + 0.12)
    if (e - s < 0.15) continue
    rows[i] = { ...rows[i], s, e }
    pending.delete(i)
    inferred.add(i)
  }
  // Emission offsets sometimes precede the first phoneme. A cue with
  // no audible samples needs review even if the recognized text is exact.
  if (spoken)
    for (const i of base.check) {
      const r = rows[i]
      if (pending.has(i) || r.skip || r.e - r.s >= 1) continue
      let loud = 0
      for (const x of signal.subarray(Math.floor(r.s * 100), Math.ceil(r.e * 100))) if (x > 36) loud++
      if (loud < 6) {
        pending.add(i)
        inferred.delete(i)
      }
    }
  const check = [...pending].sort((a, b) => a - b)
  // Editable placeholders stay bounded by the updated neighbours. They never
  // drive highlighting or extraction while they remain in the review queue.
  for (let at = 0; at < check.length;) {
    const first = check[at]
    let last = first,
      left = first - 1
    while (check[++at] === last + 1) last++
    let right = last + 1
    while (left >= 0 && rows[left].skip) left--
    while (right < rows.length && rows[right].skip) right++
    const from = rows[left]?.e ?? 0,
      to = rows[right]?.s ?? Math.max(from, reference.at(-1)!.e)
    for (let n = first; n <= last; n++) {
      const delta = (to - from) / (last - first + 1)
      rows[n] = {
        ...rows[n],
        s: from + (n - first) * delta,
        e: n === last ? to : from + (n - first + 1) * delta,
      }
    }
  }
  return {
    rows,
    check,
    anchored: rows.filter((r, i) => !r.skip && !pending.has(i)).length,
    engine: base.engine.includes(' · Pausas') ? base.engine : base.engine + ' · Pausas',
    inferred: [...inferred].filter((i) => !pending.has(i) && !rows[i].skip).sort((a, b) => a - b),
  }
}
