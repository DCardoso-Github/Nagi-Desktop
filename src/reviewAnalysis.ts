import type { Card, Data } from './core'
export type Review = Data['reviews'][number]
// Mirrors the statistics projection of browser_history. Both retention and
// the retrospective simulation need the original schedule and full context.
export function unpackStatistics(rows: unknown[]): Review[] {
  return rows.map((row) => {
    if (!Array.isArray(row) || row.length !== 8) throw new Error('Histórico estatístico inválido.')
    const [id, card, stamp, grade, duration, due, stability, reviewMeta] = row
    if (
      typeof id !== 'string' ||
      typeof card !== 'string' ||
      typeof stamp !== 'number' ||
      typeof grade !== 'number' ||
      typeof duration !== 'number' ||
      typeof due !== 'number' ||
      typeof stability !== 'number' ||
      (reviewMeta !== null && typeof reviewMeta !== 'string')
    )
      throw new Error('Histórico estatístico inválido.')
    return { id, card, stamp, grade, duration, due, stability, reviewMeta: reviewMeta ?? undefined }
  })
}

export type Context = {
  reconstructed?: boolean
  previousId?: string
  policy?: string
  missing?: string
  previous: number
  previousDue: number
  target: number
  at: number
  targetAt: number
  fsrs?: number
  rwkv?: number
  new: boolean
  session: string
  offset: number
  deck: string
  model: string
  instant: string
}
export const dayKey = (stamp: number, offset?: number) => {
  const t = new Date(stamp)
  return new Date(stamp + (offset ?? -60 * t.getTimezoneOffset()) * 1000).toISOString().slice(0, 10)
}
export function context(r: Review): Context | undefined {
  try {
    const m = r.reviewMeta && JSON.parse(r.reviewMeta)
    return m &&
      typeof m === 'object' &&
      Number.isSafeInteger(m.previous) &&
      m.previous >= 0 &&
      m.previous <= r.stamp &&
      (m.previousDue == null || Number.isSafeInteger(m.previousDue)) &&
      Number.isFinite(m.offset) &&
      Math.abs(m.offset) <= 86400
      ? m
      : undefined
  } catch {
    return undefined
  }
}
export function median(a: number[]) {
  const b = [...a].sort((x, y) => x - y),
    n = b.length
  return n ? (b[(n - 1) >> 1] + b[n >> 1]) / 2 : 0
}
export type Pair = { f: number; w: number; y: number; id: string }
const probability = (p: unknown): p is number => typeof p === 'number' && p >= 0 && p <= 1
export function scoreModels(pairs: Pair[]) {
  return (['f', 'w'] as const).map((k) => {
    const groups = new Map<number, { n: number; sum: number; hits: number; ids: Set<string> }>()
    const disagreements = new Map<number, { n: number; res: number }>()
    let loss = 0
    for (const { f, w, y, id } of pairs) {
      const p = k === 'f' ? f : w
      const i = Math.min(19, Math.floor(Math.exp(Math.log(21) * p)) - 1)
      const g = groups.get(i) || { n: 0, sum: 0, hits: 0, ids: new Set<string>() }
      g.n++
      g.hits += y
      g.sum += p
      g.ids.add(id)
      groups.set(i, g)
      const key = Math.floor((w - f) * 20 + 0.5)
      const d = disagreements.get(key) || { n: 0, res: 0 }
      d.n++
      d.res += p - y
      disagreements.set(key, d)
      loss -= Math.log(Math.max(1e-15, y ? p : 1 - p))
    }
    const n = pairs.length
    const bins = [...groups.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, g]) => ({
        index,
        n: g.n,
        expected: g.sum / g.n,
        observed: g.hits / g.n,
        ids: [...g.ids],
      }))
    return {
      name: k === 'f' ? 'FSRS-7' : 'RWKV-Instant',
      bins,
      loss: n ? loss / n : null,
      rmse: n ? Math.sqrt(bins.reduce((a, g) => a + g.n * (g.expected - g.observed) ** 2, 0) / n) : null,
      um: n
        ? Math.sqrt([...disagreements.values()].reduce((a, d) => a + d.res ** 2 / d.n, 0) / n)
        : null,
    }
  })
}
export function analyze(cards: Card[], reviews: Review[], start: number, end: number) {
  const ids = new Set(cards.map((c) => c.id))
  // Empty windows need no sorting or metadata decoding. Otherwise keep
  // earlier reviews: the first valid review can precede the chosen window.
  const rows =
    start > 0 && !reviews.some((r) => r.stamp >= start && r.stamp <= end && ids.has(r.card))
      ? []
      : reviews
  const dates = new Map<number, string>()
  function localDay(stamp: number, offset?: number) {
    // Resolve the historical offset for each instant, including DST changes.
    const local = Math.trunc(stamp + (offset ?? -60 * new Date(stamp).getTimezoneOffset()) * 1000)
    const index = Math.floor(local / 86400000)
    let key = dates.get(index)
    if (!key) {
      key = new Date(local).toISOString().slice(0, 10)
      dates.set(index, key)
    }
    return key
  }
  const previousDays = new Map<string, string>()
  const latest = new Map<string, Review>(),
    first = new Map<string, Set<string>>(),
    events: Review[] = [],
    valid: Review[] = [],
    pairs: Pair[] = []
  const excluded = { reconstructed: 0, missing: 0, horizon: 0, version: 0, history: 0 }
  const phase: Record<'learning' | 'relearning' | 'review' | 'intro' | 'unknown', Set<string>> = {
    learning: new Set(),
    relearning: new Set(),
    review: new Set(),
    intro: new Set(),
    unknown: new Set(),
  }
  const expected = { sum: 0, n: 0, correct: 0 }
  const seen = new Set<string>(),
    errors = new Map<string, number>(),
    times = new Map<string, number>()
  const activity = new Map<string, number>(),
    hours = Array.from({ length: 24 }, () => [0, 0]),
    buttons = [0, 0, 0, 0]
  let mature = 0,
    matureOk = 0,
    young = 0,
    youngOk = 0,
    retries = 0,
    recovered = 0,
    newCount = 0,
    unknown = 0,
    desired = 0,
    targets = 0,
    eligible = 0
  for (const r of rows
    .filter(
      (r) =>
        ids.has(r.card) &&
        Number.isSafeInteger(r.stamp) &&
        r.stamp >= 0 &&
        r.stamp <= end &&
        Number.isInteger(r.grade) &&
        r.grade >= 1 &&
        r.grade <= 4,
    )
    .sort((a, b) => a.stamp - b.stamp || (a.id || '').localeCompare(b.id || ''))) {
    if (r.id && seen.has(r.id)) continue
    if (r.id) seen.add(r.id)
    const prev = latest.get(r.card),
      m = context(r),
      day = localDay(r.stamp, m?.offset)
    latest.set(r.card, r)
    const last = m?.previous ?? prev?.stamp,
      prevDue = m?.previousDue ?? prev?.due
    const isNew = m?.new === true
    const aligned = !!prev && prev.stamp === last && (!m?.previousId || prev.id === m.previousId)
    const previousDay = aligned ? previousDays.get(r.card)! : last ? localDay(last, m?.offset) : day
    previousDays.set(r.card, day)
    const interday = !!last && previousDay < day
    const known = !isNew && last != null && prevDue != null && prevDue > last
    const interval = known ? (prevDue! - last!) / 86400000 : 0
    const onDay = first.get(day)
    const qualifies = known && interday && interval >= 1 && !onDay?.has(r.card)
    if (qualifies) {
      if (onDay) onDay.add(r.card)
      else first.set(day, new Set([r.card]))
    }
    if (r.stamp < start) continue
    events.push(r)
    buttons[r.grade - 1]++
    const ok = Number(r.grade > 1)
    const hour =
      hours[m ? new Date(r.stamp + m.offset * 1000).getUTCHours() : new Date(r.stamp).getHours()]
    hour[0]++
    hour[1] += ok
    activity.set(day, (activity.get(day) || 0) + 1)
    times.set(r.card, (times.get(r.card) || 0) + (r.duration || 0))
    if (!ok) errors.set(r.card, (errors.get(r.card) || 0) + 1)
    phase[
      isNew
        ? 'intro'
        : !known
          ? 'unknown'
          : interval < 1
            ? prev?.grade === 1
              ? 'relearning'
              : 'learning'
            : 'review'
    ].add(r.card)
    if (isNew) newCount++
    else if (!known) unknown++
    if (!isNew && aligned && prev?.grade === 1) {
      retries++
      recovered += ok
    }
    if (qualifies) {
      valid.push(r)
      if (
        m?.at === r.stamp &&
        m.targetAt === m.at &&
        m.model === 'fsrs7' &&
        probability(m.fsrs) &&
        !m.reconstructed &&
        aligned &&
        (!m.policy || m.policy === 'windows-fsrs7-v1')
      ) {
        expected.n++
        expected.sum += m.fsrs
        expected.correct += ok
      }
      if (interval >= 21) {
        mature++
        matureOk += ok
      } else {
        young++
        youngOk += ok
      }
      if (m && Number.isFinite(m.target)) {
        desired += m.target
        targets++
      }
    }
    if (!isNew && interday) {
      eligible++
      if (m?.reconstructed) excluded.reconstructed++
      else if (!m || !probability(m.fsrs) || !probability(m.rwkv)) excluded.missing++
      else if (m.at !== r.stamp || m.targetAt !== m.at) excluded.horizon++
      else if (
        m.model !== 'fsrs7' ||
        m.instant !== 'sm113-int8' ||
        (m.policy && m.policy !== 'windows-fsrs7-v1')
      )
        excluded.version++
      else if (!aligned) excluded.history++
      else pairs.push({ f: m.fsrs, w: m.rwkv, y: ok, id: r.card })
    }
  }
  // Only the activity/simulation and algorithm tabs need these aggregates.
  // Reuse each result if a tab is revisited without changing the filters.
  let models: ReturnType<typeof scoreModels> | undefined
  let typical: number | undefined
  const total = events.length,
    correct = total - buttons[0]
  return {
    excluded,
    phase,
    expected,
    events,
    total,
    correct,
    buttons,
    activity,
    hours,
    valid,
    errors,
    times,
    mature,
    matureOk,
    young,
    youngOk,
    firstOk: matureOk + youngOk,
    newCount,
    retries,
    recovered,
    unknown,
    desired: targets ? desired / targets : null,
    targets,
    eligible,
    pairs,
    get models() {
      return (models ??= scoreModels(pairs))
    },
    ms: [...times.values()].reduce((s, x) => s + x, 0),
    get median() {
      return (typical ??= median(events.map((r) => r.duration || 0).filter((x) => x > 0)))
    },
    distinct: times.size,
  }
}
