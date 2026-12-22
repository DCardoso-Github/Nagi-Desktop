import { CardAudio } from './CardAudio'
import { useEffect, useState } from 'react'
import { call, url, type Card, type Example, notifyError } from './core'
type Extra = {
  notes: { model: string; fields: string }[]
  media: { label: string; path: string; kind: string }[]
}
export function AnkiDetail({ card, example }: { card: Card; example: Example }) {
  const [extra, load] = useState<Extra>()
  const [error, warn] = useState('')
  useEffect(() => {
    let active = true
    call<Extra>('anki', { op: 'detail', card: card.id })
      .then((r) => {
        if (active) load(r)
      })
      .catch((e) => {
        if (active) warn(notifyError(e))
      })
    return () => {
      active = false
    }
  }, [card.id])
  if (!extra) return error ? <small>{error}</small> : null
  const other = extra.media.filter(
    (v) => ![example.image, example.voice, card.word_audio].includes(v.path),
  )
  const diagrams = other.filter((v) => v.kind === 'image' && v.label === 'Diagram')
  return (
    <>
      {!!diagrams.length && (
        <div className="anki-diagrams">
          {diagrams.map((d) => (
            <img key={d.path} src={url(d.path)} alt={'Ordem dos traços de ' + card.term} />
          ))}
        </div>
      )}
      <details className="anki-fields">
        <summary>Campos e anexos do Anki</summary>
        {other
          .filter((v) => !diagrams.includes(v))
          .map((m, i) => (
            <div key={i}>
              <b>{m.label}</b>
              {m.kind === 'audio' ? (
                <CardAudio file={m.path} label={m.label || 'Áudio do Anki'}/>
              ) : (
                <img loading="lazy" src={url(m.path)} alt={m.label} />
              )}
            </div>
          ))}
        {extra.notes.map((n, i) => (
          <div key={i}>
            <h4>{n.model}</h4>
            <dl>
              {(JSON.parse(n.fields) as [string, string][]).map(([label, content], j) => (
                <div key={j}>
                  <dt>{label}</dt>
                  <dd>{content}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </details>
    </>
  )
}
