import type { Work } from './core'
import { decision } from './partPlan'
import { matchTitle, type Identity, type Candidate } from './identity'

const canon = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]/gu, '')
export const credits = (candidate: Candidate) =>
  candidate.author ||
  candidate.staff?.find((x) => /Original|Story|Author|Director/i.test(x.role))?.node?.name?.full ||
  candidate.studios?.[0]?.name

// Keep MAL and AniList references typed. Anime and manga IDs have separate namespaces.
export function importMatch(local: Identity, filename: string, results: Candidate[]) {
  const compatible = results.filter((c) => matchTitle(local, [c]).choices.length)
  const unique = new Map<string, Candidate>()
  for (const candidate of compatible) {
    const key = candidate.kind + ':' + (candidate.mal ? 'mal:' + candidate.mal : candidate.key)
    const old = unique.get(key)
    if (!old || (!credits(old) && credits(candidate))) unique.set(key, candidate)
  }
  const all = [...unique.values()]
  const { selected, choices } = matchTitle(local, all)
  const ids = [
    ...filename.normalize('NFKC').matchAll(/\[(mal|anilist)(?:[-: ](anime|manga))?[-: #]+(\d+)\]/gi),
  ]
  if (ids.length) {
    const codes = new Set(ids.map((m) => m[0].toLowerCase()))
    const [, provider, kind, id] = ids[0]
    const medium = local.kind === 'Vídeo' ? 'anime' : 'manga'
    const found = compatible.find((x) =>
      provider.toLowerCase() === 'mal' ? x.mal === Number(id) : x.key === 'anilist:' + id,
    )
    if (
      codes.size === 1 &&
      found &&
      (!kind || kind.toLowerCase() === medium) &&
      (medium !== 'anime' || found.kind === 'Anime') &&
      (!local.year || !found.year || String(found.year) === local.year)
    )
      return {
        selected: found,
        choices,
        evidence: 'Código e formato compatíveis · ' + found.provider + ' #' + id,
      }
  } else if (
    selected &&
    local.year &&
    local.year === String(selected.year) &&
    local.author &&
    credits(selected) &&
    canon(local.author) === canon(credits(selected)!)
  ) {
    return { selected, choices, evidence: 'Título, formato, autoria e ano coincidem' }
  }
  return {
    choices,
    evidence: choices.length ? 'Confira a edição antes de vincular' : 'Sem correspondência segura',
    selected: undefined,
  }
}

export function applicableParts(works: Work[], source: Work) {
  const first = decision(source)
  if (!first || !source.importBatch) return []
  return works.filter((w) => {
    const p = decision(w)
    return (
      w.id !== source.id &&
      w.kind === source.kind &&
      w.importBatch === source.importBatch &&
      !w.metadata &&
      !['manual', 'ignored'].includes(w.identification ?? '') &&
      p &&
      p.title === first.title &&
      p.axis === first.axis &&
      (p.season ?? 1) === (first.season ?? 1) &&
      (p.edition || '') === (first.edition || '')
    )
  })
}

// Only offer a review. A shared title is not permission to link two adaptations.
export function relatedImports(works: Work[], source: Work) {
  if (!source.importBatch || source.franchiseId) return []
  const names = (item: Work) => {
    const meta: Partial<Candidate> = item.metadata ? JSON.parse(item.metadata) : {}
    return [decision(item)?.title, meta.title, meta.alt, meta.english, ...(meta.synonyms || [])]
      .filter((name): name is string => !!name)
      .map(canon)
      .filter((s) => s.length >= 2)
  }
  const key = new Set(names(source))
  return works
    .filter(
      (w) =>
        w.importBatch === source.importBatch &&
        w.kind !== source.kind &&
        !w.franchiseId &&
        names(w).some((n) => key.has(n)),
    )
    .map((w) => w.id)
}

/** One confirmation per compatible part group, restricted to the new receipts. */
export function pendingCatalogGroups(works: Work[], ids: string[]) {
  const byId = new Map(works.map(w => [w.id, w]))
  const pending = new Set(ids)
  const groups: Work[][] = []
  for (const id of ids) {
    const work = byId.get(id)
    if (!pending.delete(id) || !work || work.metadata || ['manual','ignored'].includes(work.identification ?? '')) continue
    const parts = applicableParts(works, work).filter(part => pending.delete(part.id))
    groups.push([work, ...parts])
  }
  return groups
}
