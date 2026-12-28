import { seriesTitle } from './seasonTitle'
import { resumeOf, storyIndex, type Story } from './franchises.js'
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
          : '第' + number + (['Anime', 'Série', 'Vídeo'].includes(w.kind) ? '話' : w.kind === 'Escuta' ? '章' : '巻')),
    parsed,
  }
}
// Labels on a shelf must use the same numbering as the list it opens.
// An imported copy may have a numeric storage name unrelated to its source.
export function shelfPart(w: Work, story?: Story) {
  const part = story?.parts.find(p => p.work.id === (w.linkedBook || w.id))
  if (story?.format === 'Filmes') return part?.title || w.title
  if (story && part?.number) {
    const episode = ['Vídeo','Anime','Série'].includes(story.format)
    const prefix = episode && part.season ? '第' + part.season + '期 ' : ''
    const unit = episode || story.axis === 'chapter' ? '話' : story.format === 'Escuta' ? '章' : '巻'
    return prefix + '第' + part.number + unit
  }
  const fallback = partOf(w)
  return fallback.number != null ? fallback.label : ''
}
export type Series = { key: string; title: string; items: Work[]; resume: Work; story?: Story }
// Keep the adaptation intact. Selecting an edition is only a view of its parts.
export function editionsOf(items: Work[]) {
  const editions = new Map<string, { label: string; items: Work[]; resume: Work }>()
  for (const work of items) {
    const key = work.editionId ? 'id:' + work.editionId : 'name:' + (work.edition || '')
    const edition = editions.get(key) ?? {
      label: work.edition || 'Sem edição identificada', items: [] as Work[], resume: work,
    }
    edition.items.push(work)
    if (work.changed > edition.resume.changed) edition.resume = work
    editions.set(key, edition)
  }
  const labels = new Map<string, number>()
  for (const { label } of editions.values()) labels.set(label, (labels.get(label) ?? 0) + 1)
  return [...editions].map(([value, edition]) => ({
    ...edition, value,
    label: (labels.get(edition.label) ?? 0) > 1
      ? edition.label + ' · ' + (edition.resume.path || edition.resume.title)
      : edition.label,
  }))
}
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
    if (w.adaptationId) {
      key = 'adaptation:' + w.adaptationId
      title = w.adaptationTitle || title
    }
    const group = groups.get(key) ?? ({ items: [], title, key, resume: w } as Series)
    group.items.push(w)
    if (w.linkedBook === w.id) group.title = title
    groups.set(key, group)
  }
  // A repeated volume number across editions may be a remake. Keep the
  // editions distinct unless an explicit catalog or user link resolves it.
  for (const g of [...groups.values()]) {
    if (!g.key.includes(':name:') || g.items.length < 2) continue
    const positions = new Map<string,string>()
    const byEdition = new Map<string,Work[]>()
    let ambiguous = false
    for (const item of g.items) {
      const edition = item.editionId || item.edition || ''
      const { season, number, chapter } = parts.get(item)!
      const slot = [season ?? 1, chapter != null ? 'chapter' : 'part', number].join('/')
      if (number != null && positions.has(slot) && positions.get(slot) !== edition) ambiguous = true
      if (number != null) positions.set(slot,edition)
      if (!byEdition.has(edition)) byEdition.set(edition,[])
      byEdition.get(edition)!.push(item)
    }
    if (!ambiguous) continue
    groups.delete(g.key)
    for (const [edition,items] of byEdition) {
      const key = g.key + ':edition:' + edition
      groups.set(key,{ key, items, title:g.title, resume:items[0] })
    }
  }
  // Even a matching title or catalog key cannot override different confirmed franchises.
  for (const group of [...groups.values()]) {
    const families = new Set(group.items.map(w => w.franchiseId).filter(Boolean))
    if (families.size < 2) continue
    groups.delete(group.key)
    for (const item of group.items) {
      const key = group.key + ':franchise:' + (item.franchiseId || '')
      const split = groups.get(key) ?? { key, items: [] as Work[], resume: item, title: titles.get(group.key) || group.title }
      split.items.push(item)
      groups.set(key, split)
    }
  }
  for (const g of groups.values()) {
    g.title = seriesTitle(titles.get(g.key) || g.title, parts.get(g.items[0])?.season)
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
// A shelf is a projection. Keep editing, deletion, and file management scoped
// to the original adaptation, even when several titles share a cover.
export function shelfCollections(works: Work[], settings: Settings, combine = true, index?:Map<string,Story>) {
  const original = collections(works, settings)
  if (!combine) return original
  const stories = index || storyIndex(works, settings)
  const byId = new Map(works.map(w=>[w.id,w]))
  const result = new Map<string, Series>()
  for (const series of original) {
    if (!series.items.some(w => {
      const s = stories.get(w.linkedBook || w.id) || stories.get(w.id)!
      return s.grouped || s.related.length || s.format === 'Filmes'
    })) {
      result.set(series.key, series)
      continue
    }
    for (const w of series.items) {
      const story = stories.get(w.linkedBook || w.id) || stories.get(w.id)!
      const key = 'story:' + story.key
      if (result.has(key)) continue
      const items = story.items.flatMap(item => {
        const audio = item.linkedAudio && byId.get(item.linkedAudio)
        return audio && audio.id !== item.id ? [item,audio] : [item]
      })
      result.set(key, { key, items, story, title:story.title, resume:resumeOf(story.items) })
    }
  }
  return [...result.values()]
}
export function groupSummary(items: Work[]) {
  const first = items[0]
  if (items.some((w) => w.linkedBook) && items.some((w) => w.kind === 'Escuta'))
    return 'Livro e narração'
  return (
    items.length +
    ' ' +
    (['Vídeo','Anime','Série'].includes(first.kind)
      ? 'episódios'
      : first.kind === 'Escuta' || items.every((w) => partOf(w).chapter != null)
        ? 'capítulos'
        : 'volumes')
  )
}
