import { call, initial, type Data } from './core'
import { retentionTargets } from './deckTiming'

export type HomeSummary = Pick<Data, 'works' | 'settings' | 'sessions' | 'drafts' | 'libraryRevision'> &
  NonNullable<Data['homeTotals']>

export function dashboardView(raw: HomeSummary): Data {
  const { works, settings, sessions, drafts, due, fresh, answers } = raw
  if (
    ![works, settings, sessions, answers].every(Array.isArray) ||
    ![due, fresh].every((n) => Number.isSafeInteger(n) && n >= 0)
  )
    throw new Error('Resumo do Início incompleto.')
  return { ...initial, works, settings, sessions, drafts, libraryRevision: raw.libraryRevision, homeTotals: { due, fresh, answers, pending: raw.pending } }
}

export async function loadDashboard(progressive = false): Promise<Data> {
  try {
    return dashboardView(await call<HomeSummary>('homeSummary', { targets: retentionTargets(), progressive }))
  } catch {
    // An older bridge or an incomplete projection can still open the existing collection.
    return call<Data>('snapshot')
  }
}

export async function loadQueueCounts() {
  const { due, fresh } = await call<{ due: number; fresh: number }>('homeCounts', {
    targets: retentionTargets(),
  })
  if (![due, fresh].every((n) => Number.isSafeInteger(n) && n >= 0))
    throw new Error('Contagem de revisões incompleta.')
  return { due, fresh, pending: false }
}
