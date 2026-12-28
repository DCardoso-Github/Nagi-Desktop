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
  return { ...initial, works, settings, sessions, drafts, libraryRevision: raw.libraryRevision, homeTotals: { due, fresh, answers } }
}

export async function loadDashboard(): Promise<Data> {
  try {
    return dashboardView(await call<HomeSummary>('homeSummary', { targets: retentionTargets() }))
  } catch {
    // An older bridge or an incomplete projection can still open the existing collection.
    return call<Data>('snapshot')
  }
}
