import { Activity, useEffect, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { notifyError, type Card, type Data } from './core'
import { unpackStatistics } from './reviewAnalysis'
import { Modal } from './ui'

type Result = {
  source: Data['reviews']
  scope: string
  statistics: boolean
  reviews?: Data['reviews']
  error?: string
}

// The browser loads only the rows needed by the search and today's quota.
// Detailed views must never display the rolling window as a complete history.
export function FullHistory({
  db,
  cards,
  close,
  statistics = false,
  children,
}: {
  db: Data
  cards: Card[]
  close?: () => void
  statistics?: boolean
  children: (complete: Data) => ReactNode
}) {
  const [result, set] = useState<Result>()
  const [retry, again] = useState(0)
  const source = db.reviews
  const partial = db.partialHistory
  // All callers pass a subset of the visible collection. Avoid shipping all
  // IDs back over IPC for an unfiltered search.
  const scope =
    !partial || cards.length === db.cards.length ? '' : JSON.stringify(cards.map((c) => c.id))
  useEffect(() => {
    if (!partial) return
    let live = true
    set((previous) =>
      previous?.reviews && previous.scope === scope && previous.statistics === statistics
        ? previous
        : undefined,
    )
    const payload = { statistics, ...(scope ? { ids: JSON.parse(scope) } : {}) }
    void invoke<unknown>('browser_history', { payload })
      .then((reviews) => {
        if (!live) return
        if (!Array.isArray(reviews)) throw new Error('Histórico inválido.')
        set({ source, scope, statistics, reviews: statistics ? unpackStatistics(reviews) : reviews })
      })
      .catch((e) => {
        if (live) set({ source, scope, statistics, error: notifyError(e) })
      })
    return () => {
      live = false
    }
  }, [partial, source, scope, retry, statistics])
  if (!partial) return children(db)
  const matching = result?.scope === scope && result.statistics === statistics ? result : undefined
  const current = matching?.source === source ? matching : undefined

  const status = current?.error ? (
    <div role="alert">
      {current.error}{' '}
      <button className="secondary" onClick={() => again(retry + 1)}>
        Tentar novamente
      </button>
    </div>
  ) : (
    <p role="status">Carregando histórico…</p>
  )
  // Preserve filters and unsaved form state on focus. Hide the old report
  // while revalidating, and never reuse it for a different selection.
  return (
    <>
      {matching?.reviews && (
        <Activity mode={current?.reviews ? 'visible' : 'hidden'}>
          {children({ ...db, reviews: matching.reviews, partialHistory: false })}
        </Activity>
      )}
      {!current?.reviews &&
        (close ? (
          <Modal title="Histórico de revisão" close={close}>
            {status}
          </Modal>
        ) : (
          status
        ))}
    </>
  )
}
