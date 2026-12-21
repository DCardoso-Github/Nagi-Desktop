import { useEffect, useState } from 'react'
import { call, type Card, mastery } from './core'

export function standardVocabulary(card: Card) {
  return card.source === 'Anki · Ankidrone Essentials V9' || card.deck.startsWith('Nagi · Vocabulário::')
}
type Fields = Record<string, string>
const clean = (s: string) =>
  s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim()
const compact = (s: string) => clean(s).replace(/\s/g, '')
export function GrammarInfo({
  card,
  sentence,
  translate,
}: {
  card: Card
  sentence?: string
  translate: boolean
}) {
  const [notes, set] = useState<Fields[]>([])
  useEffect(() => {
    if (!card.anki) return
    let alive = true
    call<{ notes: { fields: string }[] }>('anki', { op: 'detail', card: card.id })
      .then(({ notes }) => {
        if (alive)
          set(
            notes.map((n) =>
              Object.fromEntries(
                (JSON.parse(n.fields) as [string, string][]).map(([k, v]) => [k, clean(v)]),
              ),
            ),
          )
      })
      .catch(() => {
        if (alive) set([])
      })
    return () => {
      alive = false
    }
  }, [card.id, card.anki])
  const f =
    notes.find(
      (n) =>
        sentence &&
        Object.keys(n).some((k) => /^例文\d+$/.test(k) && compact(n[k]) === compact(sentence)),
    ) ??
    notes[0] ??
    {}
  const form = f['文型']?.replace(/^[・\s]+/, '') || card.term
  const level = f['JLPTレベル'] || card.level || card.deck.match(/::(N[1-5])$/)?.[1]
  const note = f['備考']?.split(/\s+(?=[①-⑳])/)
  return (
    <section className="grammar-info">
      <header>
        <small>文型　 Gramática {level && ' · ' + level}</small>
        <strong lang="ja">{form}</strong>
        {f['接続'] && (
          <div className="construction" lang="ja">
            {f['接続'].split(/\s*[／/]\s*/).map((s, i) => (
              <span key={i}>{s}</span>
            ))}
          </div>
        )}
      </header>
      <div className="grammar-body">
        <div className="line spread">
          <b>Sentido</b>
          <small>{mastery(card)}</small>
        </div>
        <p lang="ja">{card.definition || f['意味']}</p>
        {translate && f['英訳'] && <p lang="en">{f['英訳']}</p>}
        {note?.length > 0 && (
          <details>
            <summary>Uso e restrições</summary>
            {note.map((n, i) => (
              <p key={i}>{n}</p>
            ))}
          </details>
        )}
      </div>
    </section>
  )
}
