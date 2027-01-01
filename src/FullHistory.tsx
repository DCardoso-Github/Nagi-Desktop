import { Activity, useEffect, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { notifyError, type Card, type Data } from './core'
import { Modal } from './ui'

type Result = {
  source: Data['reviews']
  scope: string
  reviews?: Data['reviews']
  error?: string
}

// The browser loads only the rows needed by the search and today's quota.
// Detailed views must never display the rolling window as a complete history.
export function FullHistory({
  db,
  cards,
  close,
  children,
}: {
  db: Data
  cards: Card[]
  close?: () => void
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
    set(previous => previous?.reviews && previous.scope === scope ? previous : undefined)
    const payload = scope ? { ids: JSON.parse(scope) } : {}
    void invoke<Data['reviews']>('browser_history', { payload })
      .then((reviews) => {
        if (!live) return
        if (!Array.isArray(reviews)) throw new Error('Histórico inválido.')
        set({ source, scope, reviews })
      })
      .catch((e) => {
        if (live) set({ source, scope, error: notifyError(e) })
      })
    return () => {
      live = false
    }
  }, [partial, source, scope, retry])
  if (!partial) return children(db)
  const current = result?.source === source && result.scope === scope ? result : undefined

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
      {result?.reviews && result.scope === scope && (
        <Activity mode={current?.reviews ? 'visible' : 'hidden'}>
          {children({ ...db, reviews: result.reviews, partialHistory: false })}
        </Activity>
      )}
      {!current?.reviews && (close ? (
        <Modal title="Histórico de revisão" close={close}>
          {status}
        </Modal>
      ) : status)}
    </>
  )
}
