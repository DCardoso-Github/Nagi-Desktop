import { BookOpen, BookmarkCheck, Undo2 } from 'lucide-react'
import type { PassageHit } from './readerContext'

export type Preview = { origin: number; audioAt?: number; hit?: PassageHit }

export function ReaderPreview({
  preview,
  location,
  restore,
  keep,
  lookup,
}: {
  preview: Preview
  location: string
  restore: () => void
  keep: () => void
  lookup: () => void
}) {
  const hit = preview.hit
  const term = hit?.start == null ? '' : hit.body.slice(hit.start, hit.end)
  return (
    <section className="passage-preview" aria-label="Prévia da busca">
      <div className="preview-descriptor">
        <span>Prévia</span>
        <strong>{location}</strong>
      </div>
      <div className="passage-actions">
        {term && (
          <button type="button" className="find-lookup" onClick={lookup} title={'Consultar ' + term}>
            <BookOpen />
            <span>
              Consultar <b lang="ja">{term}</b>
            </span>
          </button>
        )}
        <button type="button" onClick={restore} title="Voltar à leitura · Esc">
          <Undo2 />
          Voltar à leitura
        </button>
        <button type="button" className="primary" onClick={keep}>
          <BookmarkCheck />
          Continuar daqui
        </button>
      </div>
    </section>
  )
}
