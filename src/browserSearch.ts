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
          return (
            c.level?.toLowerCase() === v ||
            tags(c.labels).some((s) => lower(s) === v) ||
            lower(c.deck).endsWith('::' + v)
          )
        case 'card':
          return lower(c.id) === v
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
