import type { Data, Session } from './core'

// Re-reading the same passage during a session doesn't multiply its length.
// If OCR completes late, fill in the text of the page already seen.
export class ReadingMeter {
  private seen = new Map<number, number>()
  chars = 0
  pages = 0
  listening = 0
  visit(index: number, text: string, manga: boolean) {
    const previous = this.seen.get(index)
    if (previous) return
    if (previous === undefined && manga) this.pages++
    const length = Array.from(text.replace(/\s+/gu, '')).length
    this.seen.set(index, length)
    this.chars += length
  }
  snapshot() {
    return { chars: this.chars, pages: this.pages, listening: Math.round(this.listening) }
  }
}

export function rollup(sessions: Session[]) {
  const result = { seconds: 0, chars: 0, pages: 0, listening: 0, estimated: 0, tracked: 0, days: 0 }
  const days = new Set<number>()
  for (const s of sessions) {
    result.seconds += s.seconds || 0
    result.chars += s.chars || 0
    result.pages += s.pages || 0
    if (s.chars != null) result.tracked++
    if (s.listening != null) result.listening += s.listening
    else if (!s.manual && ['Vídeo', 'Escuta', 'Filme', 'Série', 'Anime'].includes(s.kind || '')) {
      result.listening += s.seconds || 0
      result.estimated += s.seconds || 0
    }
    days.add(new Date(s.stamp).setHours(0, 0, 0, 0))
  }
  result.days = days.size
  return result
}

export function historyByWork(db: Data, since: number, kind: string, query: string) {
  const works = new Map(db.works.map((w) => [w.id, w]))
  const groups = new Map<string, Session[]>()
  const sessions: Session[] = []
  const kinds = new Set<string>()
  for (const s of db.sessions) {
    if (s.stamp < since) continue
    const w = works.get(s.work)
    const type = w?.kind || s.kind || 'Outros'
    kinds.add(type)
    const title = w?.title || s.title || 'Obra indisponível'
    if ((kind && type !== kind) || !title.toLowerCase().includes(query.trim().toLowerCase())) continue
    const record = { ...s, kind: type, title }
    sessions.push(record)
    if (!groups.has(s.work)) groups.set(s.work, [])
    groups.get(s.work)!.push(record)
  }
  const rows = Array.from(groups, ([id, items]) => {
    items.sort((a, b) => b.stamp - a.stamp)
    return { id, work: works.get(id), items, ...rollup(items) }
  }).sort((a, b) => b.items[0].stamp - a.items[0].stamp)
  return { rows, kinds: [...kinds].sort(), count: sessions.length, ...rollup(sessions) }
}
