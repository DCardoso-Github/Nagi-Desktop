import { useDeferredValue, useMemo, useState, useRef, useEffect } from 'react'
import { BookOpen, ChevronRight, History, Search, Undo2, ScanText } from 'lucide-react'
import { Modal } from './ui'
import { time } from './core'
import { findPassages, passageIndex, type Passage, type PassageHit } from './readerContext'

type Props = {
  title: string
  unit: string
  rows: Passage[]
  current: number
  position?: number
  close: () => void
  jump: (row: PassageHit) => void
  pageCount?: number
  replay: () => void
}
export function ReaderSearch({
  title,
  unit,
  rows,
  current,
  position,
  pageCount,
  close,
  jump,
  replay,
}: Props) {
  const [query, set] = useState('')
  const [limit, show] = useState(50)
  const text = useDeferredValue(query)
  const index = useMemo(() => passageIndex(rows), [rows])
  const matches = useMemo(() => findPassages(index, text, current), [index, text, current])
  const browsing = !!text.trim()
  const [active, highlight] = useState(0)
  const selected = useRef<HTMLButtonElement>(null)
  const processed = useMemo(() => new Set(index.map((r) => r.index)).size, [index])
  const pending = pageCount != null ? Math.max(0, pageCount - processed) : 0
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [active, text])
  return (
    <Modal
      title="Buscar na obra"
      close={close}
      heading={
        <span className="dialog-name">
          <Search />
          Buscar na obra
        </span>
      }
    >
      <div className="reader-search">
        <div className="find-source">
          <strong title={title}>{title}</strong>
          <span>
            {unit} {current + 1}
          </span>
        </div>
        <label className="scene-find"><Search/><input
          autoFocus
          type="search"
          value={query}
          lang="ja"
          aria-label="Texto da busca"
          placeholder="Pesquisar palavra ou frase"
          aria-controls="passage-options"
          aria-activedescendant={matches[active] ? 'passage-' + active : undefined}
          role="combobox"
          aria-expanded={!!matches.length}
          onChange={(e) => {
            set(e.target.value)
            highlight(0)
            show(50)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
              e.stopPropagation()
              return
            }
            if (text !== query || !matches.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = Math.max(
                0,
                Math.min(matches.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)),
              )
              highlight(next)
              show((n) => Math.max(n, next + 1))
            }
            if (e.key === 'Enter' && matches[active]) {
              e.preventDefault()
              jump(matches[active])
            }
          }}
        /></label>
        <div className="reader-search-meta">
          {browsing ? (
            <span role="status">
              {matches.length} {matches.length === 1 ? 'resultado' : 'resultados'}
            </span>
          ) : (
            <span>
              <History />
              Trechos anteriores
            </span>
          )}
          {position != null && position > 0 && (
            <button className="textbtn" onClick={replay}>
              <Undo2 />
              Rever {Math.min(30, Math.ceil(position))} s
            </button>
          )}
        </div>
        {pageCount != null && (
          <div className="find-ocr">
            <ScanText />
            Texto disponível em {processed} de {pageCount} páginas
            <progress value={processed} max={Math.max(1, pageCount)} />
          </div>
        )}
        <div className="reader-results" id="passage-options" role="listbox" aria-label="Ocorrências">
          {matches.slice(0, limit).map((row, n) => (
            <button
              key={n}
              ref={n === active ? selected : null}
              id={'passage-' + n}
              role="option"
              aria-selected={n === active}
              onClick={() => jump(row)}
            >
              <small>
                {unit} {row.index + 1}
                {row.time != null ? ' · ' + time(row.time) : ''}
              </small>
              <span lang="ja">
                {row.start == null ? (
                  row.body
                ) : (
                  <>
                    {row.body.slice(0, row.start)}
                    <mark>{row.body.slice(row.start, row.end)}</mark>
                    {row.body.slice(row.end)}
                  </>
                )}
              </span>
              <ChevronRight />
            </button>
          ))}
          {limit < matches.length && (
            <button className="textbtn" onClick={() => show(limit + 50)}>
              Mostrar mais
            </button>
          )}
          {!matches.length && (
            <p>
              {pending && browsing
                ? 'Nenhuma ocorrência no texto disponível. Ainda há páginas sem texto ou OCR.'
                : !index.length
                  ? 'Ainda não há texto disponível para esta obra.'
                  : browsing
                    ? 'Nenhuma ocorrência encontrada.'
                    : 'Você está no início da obra.'}
            </p>
          )}
        </div>
        <small>
          <BookOpen /> ↑ ↓ Selecionar　 Enter Ver trecho　 Esc Voltar
        </small>
      </div>
    </Modal>
  )
}
