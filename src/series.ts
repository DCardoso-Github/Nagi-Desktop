import { decision, identityFor } from './partPlan'
import { identifyName, localInfo, partCounter, type Candidate } from './identity'
import type { Work, Data } from './core'

type Settings = Data['settings']
const canon = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]/gu, '')
export const seriesSetting = (w: Work) => 'series:' + w.id
export function partOf(w: Work) {
  const reviewed = decision(w)
  if (reviewed) {
    const parsed = identityFor(reviewed, w.kind)
    return {parsed, number:reviewed.number ?? undefined, season:parsed.season, chapter:parsed.chapter,
      label:partCounter(parsed) || w.kind}
  }
  const info = localInfo(w),
    parsed = identifyName({ ...w, path: w.path || w.title + '.file' }, {}, !!w.path)
  const season = info?.season ?? parsed.season
  const ep = info?.episode ?? parsed.episode
  const vol = info?.volume ?? parsed.volume
  const chapter = info?.chapter ?? parsed.chapter
  const number = ep ?? vol ?? chapter ?? w.part
  const label = partCounter({ kind: w.kind, season, episode: ep, volume: vol, chapter })
  return {
    season,
    number,
    chapter,
    label:
      label ||
      (number == null
        ? w.kind
        : '第' + number + (w.kind === 'Vídeo' ? '話' : w.kind === 'Escuta' ? '章' : '巻')),
    parsed,
  }
}
export type Series = { key: string; title: string; items: Work[]; resume: Work }
export function collections(works: Work[], settings: Settings) {
  const pref = new Map(settings.map((s) => [s.key, s.value]))
  const groups = new Map<string, Series>()
  const ids = new Set(works.map((w) => w.id))
  // A provider match on one volume can identify its local siblings. A
  // conflicting ID (for example a remake) disables name-based inference.
  const parts = new Map(works.map((w) => [w, partOf(w)]))
  const metadata = new Map(
    works.map((w) => [w, (w.metadata ? JSON.parse(w.metadata) : {}) as Partial<Candidate>]),
  )
  const typeOf = (w: Work) => (['Anime', 'Vídeo', 'Série', 'Filme'].includes(w.kind) ? 'video' : w.kind)
  const aliases = new Map<string, string>()
  for (const [w, m] of metadata) if (m.key && m.mal) aliases.set(typeOf(w) + ':' + m.key, 'mal:' + m.mal)
  const names = new Map<string, Set<string>>()
  for (const [w, m] of metadata) {
    const type = typeOf(w),
      id = m.alias || m.key
    if (!id || pref.get(seriesSetting(w))) continue
    const group = type + ':' + (aliases.get(type + ':' + id) || id)
    for (const label of [m.title, m.alt, m.english, parts.get(w)?.parsed.title]) {
      if (!label || !canon(label)) continue
      const name = type + ':name:' + canon(label)
      if (!names.has(name)) names.set(name, new Set())
      names.get(name)!.add(group)
    }
  }
  const titles = new Map<string, string>()
  for (const w of works) {
    const manual = pref.get(seriesSetting(w))
    const reviewed = decision(w)
    const { number, parsed } = parts.get(w)!
    const info = localInfo(w)
    const m = metadata.get(w)!
    let title = m.title || parsed.title || info?.title || w.title
    const type = typeOf(w)
    const explicit =
      w.series &&
      !/^(?:videos?|vídeos?|mangás?|manga|novels?|anime|downloads?|books?|season\s*\d+|temporada\s*\d+)$/i.test(
        w.series,
      )
        ? w.series
        : ''
    let key = w.id
    if (reviewed?.customTitle) {
      title = reviewed.title
      key = type + ':name:' + canon(title)
    } else if (m.key) key = type + ':' + (aliases.get(type + ':' + (m.alias || m.key)) || m.alias || m.key)
    else if (number != null && canon(title)) {
      if (!reviewed && explicit && (!w.path || /^\d+$/.test(parsed.title) || (w.kind === 'Mangá' && w.part != null)))
        title = explicit
      key = type + ':name:' + canon(title)
      const resolved = names.get(key)
      if (resolved?.size === 1) key = [...resolved][0]
    }
    if (m.title && !manual && !reviewed?.customTitle) titles.set(key, m.title)
    if (w.linkedBook && ids.has(w.linkedBook)) key = 'pair:' + w.linkedBook
    if (manual && manual !== '-') {
      title = manual
      key = 'custom:' + canon(manual)
    }
    if (manual === '-') key = w.id
    const group = groups.get(key) ?? ({ items: [], title, key, resume: w } as Series)
    group.items.push(w)
    if (w.linkedBook === w.id) group.title = title
    groups.set(key, group)
  }
  for (const g of groups.values()) {
    g.title = titles.get(g.key) || g.title
    g.items.sort((a, b) => {
      const x = parts.get(a)!,
        y = parts.get(b)!
      return (
        (x.season ?? 1) - (y.season ?? 1) ||
        (x.number ?? Infinity) - (y.number ?? Infinity) ||
        a.title.localeCompare(b.title, 'ja', { numeric: true }) ||
        (a.path || '').localeCompare(b.path || '', 'ja', {numeric: true}) || a.id.localeCompare(b.id)
      )
    })
    const recent = g.items
      .filter((w) => w.status === 'Em andamento')
      .sort((a, b) => b.changed - a.changed)
    const batch=g.items[0]?.importBatch
    const unopened=batch&&g.items.every(w=>w.importBatch===batch&&!w.position&&!w.progress&&w.status==='Em andamento')
    g.resume = unopened?g.items[0]:recent[0] ?? g.items.find((w) => w.path && w.status !== 'Concluída') ?? g.items[0]
  }
  return Array.from(groups.values())
}
export function groupSummary(items: Work[]) {
  const first = items[0]
  if (items.some((w) => w.linkedBook) && items.some((w) => w.kind === 'Escuta'))
    return 'Livro e narração'
  return (
    items.length +
    ' ' +
    (first.kind === 'Vídeo'
      ? 'episódios'
      : first.kind === 'Escuta' || items.every((w) => partOf(w).chapter != null)
        ? 'capítulos'
        : 'volumes')
  )
}
