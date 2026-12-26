import { collections, partOf } from './series'
import { seriesTitle, displayTitle } from './seasonTitle'
import { type Card, type Data } from './core'
import { eligible } from './reviewQueue'
import { tags } from './StudyTools'
import { deckGroups } from './deckGroups'

const lower = (text: string) => text.normalize('NFKC').toLowerCase()
// Subdecks may be the only records in the collection. Their parents still need
// to be available for filtering or moving a whole tree to the trash.
export function deckPaths(names: string[]) {
  const paths = new Set<string>()
  for (const name of names) {
    const parts = name.split('::')
    let path = ''
    for (const part of parts) {
      path = path ? path + '::' + part : part
      if (path) paths.add(path)
    }
  }
  return [...paths]
}

type WorkFilter = { title: string; key: string; ids: Set<string> }
const cachedFilters = new WeakMap<Data, WorkFilter[]>()
export function sourceGroups(db: Data) {
  const cached = cachedFilters.get(db)
  if (cached) return cached
  const linked = new Set(deckGroups(db).works.map(w => w.id))
  const bySeries = new Map<string, WorkFilter>()
  // Resolve provider and manual links against the entire library, even if
  // only one of the volumes has been mined. Keep work:ID for saved searches.
  for (const group of collections(db.works, db.settings)) {
    const works = group.items.filter(w => linked.has(w.id))
    if (!works.length) continue
    const first = works[0]
    const season = partOf(first).season
    const label = group.items.length===1 && !first.metadata && !first.series && !first.adaptationId &&
      !group.key.startsWith('custom:') ? first.title : group.title
    const title = seriesTitle(displayTitle(label).replace(/(?:\s*第\s*[0-9０-９]+\s*[期巻話章])+$/u, '').trim(),season) || first.title
    // Some anime catalogs assign a separate key to each season.
    const id = season && !first.adaptationId && !group.key.startsWith('custom:') && group.key!==first.id
      ? JSON.stringify([first.franchiseId,first.kind,title.normalize('NFKC')])
      : group.key
    const key = 'series:' + encodeURIComponent(id).toLowerCase()
    const entry = bySeries.get(key) ?? {title, key, ids:new Set<string>()}
    for (const w of works) entry.ids.add(lower(w.id))
    bySeries.set(key,entry)
  }
  const entries = [...bySeries.values()].sort((a,b)=>a.title.localeCompare(b.title,'ja',{numeric:true}))
  cachedFilters.set(db,entries)
  return entries
}

export function browserSearch(db: Data, query: string, now: number) {
  const terms = lower(query).match(/(?:[^\s"]|"[^"]*")+/g) ?? []
  const groups = deckGroups(db)
  const day = new Date(now).setHours(0, 0, 0, 0)
  const errors = new Set(db.reviews.filter((r) => r.stamp >= day && r.grade === 1).map((r) => r.card))
  const predicates = terms.map((t) => {
    const negate = t.startsWith('-')
    const raw = t.slice(negate ? 1 : 0).replaceAll('"', '')
    const at = raw.indexOf(':')
    const k = at < 0 ? '' : raw.slice(0, at),
      v = raw.slice(at + 1)
    const series = k==='series' ? sourceGroups(db).find(entry=>entry.key==='series:'+v) : undefined
    const recent = day - (Math.max(1, Number(v)) - 1) * 86400000
    function matches(c: Card) {
      switch (k) {
        case 'is':
          return v === 'suspended'
            ? !!c.suspended
            : v === 'due'
              ? eligible(c, db.instant, now)
              : v === 'new'
                ? !c.reps
                : v === 'learning'
                  ? !!c.reps && c.stability < 1
                  : v === 'review'
                    ? c.reps > 0 && c.stability >= 1
                    : v === 'error' && errors.has(c.id)
        case 'deck':
          return lower(c.deck) === v || lower(c.deck).startsWith(v + '::')
        case 'tag':
          return tags(c.labels).some((s) => lower(s) === v)
        case 'type':
          return c.kind === v
        case 'level':
          if(v==='estimated') return !!c.levelEstimated
          if(v==='none') return !c.level
          return (
            c.level?.toLowerCase() === v ||
            tags(c.labels).some((s) => lower(s) === v) ||
            lower(c.deck).endsWith('::' + v)
          )
        case 'card':
          return lower(c.id) === v
        case 'series':
          return !!series && groups.examples(c,'','').some(e=>series.ids.has(lower(e.work)))
        case 'work':
          return groups.examples(c, '', '').some((e) => lower(e.work) === v)
        case 'added':
          return c.created >= recent
        case 'rated':
          return c.last_review >= recent
        case 'term':
          return lower(c.term).includes(v)
        default:
          return (
            lower([c.term, c.reading, c.definition, c.labels, c.memo, c.related].join(' ')).includes(
              raw,
            ) || groups.examples(c, '', '').some((e) => lower(e.sentence).includes(raw))
          )
      }
    }
    return (c: Card) => negate !== matches(c)
  })
  return db.cards.filter((c) => predicates.every((test) => test(c)))
}
