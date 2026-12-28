import type { Data, Work } from './core'
import { matchesSection } from './navigation'
import { shelfCollections, partOf, type Series } from './series'
import { decision, normalizeTitle } from './partPlan'
import { localInfo, type Candidate } from './identity'

export const libraryDefaults = {
  section: 'Todas',
  filter: '',
  shelf: '',
  sort: 'Recentes',
  q: '',
  status: '',
  media: '',
  storage: '',
  processing: '',
  narration: '',
}
type Options = Pick<typeof libraryDefaults, 'section' | 'filter' | 'shelf' | 'sort' | 'q'> &
  Partial<typeof libraryDefaults>
export function matchesMedia(w: Work, media?: string) {
  switch (media) {
    case 'Com narração':
      return matchesSection(w, 'Áudio')
    case 'Cópias':
      return !!w.originalPath && !w.external
    case 'Na origem':
      return !!w.external
    case 'Indisponíveis':
      return w.fileOnline === 0
    case 'Disponíveis':
      return !!w.path && w.fileOnline !== 0
    case 'Processadas':
      return w.processingState === 'done'
    case 'Com erro':
      return w.processingState === 'error' || w.processingState === 'failed'
    case 'Em processamento':
      return w.processingState === 'queued' || w.processingState === 'running'
    case 'Sem arquivo':
      return !w.path
    default:
      return true
  }
}
export function searchKey(text: string) {
  return normalizeTitle(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
}

// Group once, before filtering. Searching for a single episode should not turn
// it into a new series or hide the other volumes in its detail page.
export function libraryIndex(works: Work[], settings: Data['settings'], folder: string, combine = true) {
  const complete = shelfCollections(works, settings, combine)
  const names = new Map(complete.flatMap(s => s.story?.parts.map(p => [p.work.id,p.title] as const) || []))
  const scope = folder ? complete.flatMap(s => {
    const items = s.items.filter(w => w.shelves?.split('\n').includes(folder))
    return items.length ? [{...s,items,resume:items.includes(s.resume)?s.resume:items[0]}] : []
  }) : complete
  return scope.map((series) => ({
    series,
    entries: series.items.map((work) => {
      const meta: Partial<Candidate> = work.metadata ? JSON.parse(work.metadata) : {}
      const part = partOf(work)
      const unit =
        decision(work)?.axis ||
        (part.chapter != null || work.kind === 'Escuta'
          ? 'chapter'
          : ['Anime', 'Vídeo', 'Série'].includes(work.kind)
            ? 'episode'
            : 'volume')
      const label = unit === 'episode' ? 'episódio' : unit === 'chapter' ? 'capítulo' : 'volume'
      const terms = [
        series.title,
        series.story?.format,
        names.get(work.id),
        work.title,
        work.franchiseTitle,
        decision(work)?.title,
        localInfo(work)?.title,
        part.label,
        part.number == null ? '' : label + ' ' + part.number,
        work.series,
        work.edition,
        work.shelves,
        meta.title,
        meta.english,
        meta.alt,
        ...(meta.synonyms || []),
      ]
      return { work, search: searchKey(terms.join(' ')) }
    }),
  }))
}
type Index = ReturnType<typeof libraryIndex>
type LibrarySeries = Series & { matchingIds?: string[] }
export function sectionCount(index: Index, name: string) {
  return index.filter((g) => g.entries.some((e) => matchesSection(e.work, name))).length
}
export function queryLibrary(
  index: Index,
  { section, filter, shelf, sort, q, status, media, storage, processing, narration }: Options,
): LibrarySeries[] {
  const query = searchKey(q).split(/\s+/).filter(Boolean)
  const results: LibrarySeries[] = []
  for (const { series, entries } of index) {
    const matches = entries.filter(
      ({ work: w, search }) =>
        matchesSection(w, section) &&
        (!filter || w.kind === filter) &&
        matchesMedia(w, media) &&
        (!status || status === w.status) &&
        (!shelf ||
          w.status === shelf ||
          (shelf.startsWith('@') && w.shelves?.split('\n').includes(shelf.slice(1)))) &&
        matchesMedia(w, storage) &&
        matchesMedia(w, processing) &&
        matchesMedia(w, narration) &&
        query.every((token) =>
          /^\d+$/.test(token)
            ? search.match(/\d+/g)?.some((n) => Number(n) === Number(token))
            : search.includes(token),
        ),
    )
    if (!matches.length) continue
    const resume =
      matches.find((x) => x.work.id === series.resume.id)?.work ??
      matches.reduce((a, b) => (b.work.changed > a.work.changed ? b : a)).work
    results.push({ ...series, resume, matchingIds: matches.map((m) => m.work.id) })
  }
  if (sort === 'Adição') {
    const added = new Map(
      results.map((s) => [s, s.items.reduce((last, w) => Math.max(last, w.added ?? 0), 0)]),
    )
    results.sort((a, b) => added.get(b)! - added.get(a)!)
  }
  if (sort === 'Recentes')
    results.sort((a, b) => b.resume.changed - a.resume.changed || a.key.localeCompare(b.key))
  if (sort === 'Título')
    results.sort(
      (a, b) => a.title.localeCompare(b.title, 'ja', { numeric: true }) || a.key.localeCompare(b.key),
    )
  if (sort === 'Nota') results.sort((a, b) => (b.resume.rating || 0) - (a.resume.rating || 0))
  return results
}

export function franchiseOf(s: Series) {
  const member = s.items.find((w) => w.franchiseId)
  if (!member || s.items.some((w) => w.franchiseId && w.franchiseId !== member.franchiseId)) return
  return { id: member.franchiseId!, title: member.franchiseTitle || s.title }
}

export function libraryRows(series: LibrarySeries[], combine: boolean) {
  const seen = new Set<string>()
  return series.map(item => {
    const family = combine ? franchiseOf(item) : undefined
    const shortcut = !!family && !seen.has(family.id)
    if (family) seen.add(family.id)
    return { key:'work:' + item.key, title:family?.title || item.title,
      entries:[item], franchise:family?.id, shortcut }
  })
}
