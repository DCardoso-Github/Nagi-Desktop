import type { Data } from './core'
const day = 86400000
function localDate(stamp: number) {
  const d = new Date(stamp)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
}
export function planPace(missing: number, deadline: string, now = Date.now()) {
  if (!/^\d{4}-\d\d-\d\d$/.test(deadline)) return
  const days = (Date.parse(deadline) - localDate(now)) / day
  if (!Number.isFinite(days) || days < 0) return
  return { days: Math.max(1, days), pace: Math.ceil(missing / Math.max(1, days)) }
}
export function studyTrend(db: Pick<Data, 'sessions' | 'reviews'>, period: number, now = Date.now()) {
  const first = localDate(now) - (2 * period - 1) * day
  const buckets = Array.from({ length: period * 2 }, (_, i) => ({
    day: new Date(first + i * day).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'UTC',
    }),
    reviews: 0,
    hits: 0,
    seconds: 0,
    pages: 0,
    chars: 0,
  }))
  const at = (stamp: number) => (stamp <= now ? buckets[(localDate(stamp) - first) / day] : undefined)
  for (const r of db.reviews) {
    const d = at(r.stamp)
    if (d && r.grade >= 1 && r.grade <= 4) {
      d.reviews++
      if (r.grade > 1) d.hits++
    }
  }
  for (const s of db.sessions) {
    const d = at(s.stamp)
    if (!d) continue
    d.seconds += Math.max(0, s.seconds ?? 0)
    d.pages += Math.max(0, s.pages ?? 0)
    d.chars += Math.max(0, s.chars ?? 0)
  }
  const total = (rows: typeof buckets) => {
    const reviews = rows.reduce((sum, r) => sum + r.reviews, 0)
    const hits = rows.reduce((sum, r) => sum + r.hits, 0)
    return {
      reviews,
      hits,
      accuracy: reviews ? Math.round((100 * hits) / reviews) : null,
      minutes: Math.round(rows.reduce((sum, r) => sum + r.seconds, 0) / 60),
      pages: rows.reduce((sum, r) => sum + r.pages, 0),
      chars: rows.reduce((sum, r) => sum + r.chars, 0),
      active: rows.filter((r) => r.seconds || r.reviews || r.pages || r.chars).length,
    }
  }
  const rows = buckets.slice(period)
  return { rows, current: total(rows), previous: total(buckets.slice(0, period)) }
}
