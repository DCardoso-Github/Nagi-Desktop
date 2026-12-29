import { useState, useDeferredValue, useMemo, useRef, useEffect } from 'react'
import { BookOpen, ChevronLeft, ChevronRight, History, Search, Undo2, ScanText } from 'lucide-react'
import { Modal } from './ui'
import { time } from './core'
import { findPassages, passageIndex, type Passage, type PassageHit } from './readerContext'

type Props = {
  selection: { query: string; result: number }
  select: (selection: Props['selection']) => void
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
  selection: { query, result },
  select,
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
  const perPage = 5
  const text = useDeferredValue(query)
  const index = useMemo(() => passageIndex(rows), [rows])
  const [pastOnly, setPastOnly] = useState(false)
  const matches = useMemo(() => {
    const hits = findPassages(index, text, current, position==null ? 2 : perPage)
    return pastOnly ? hits.filter(row=>row.index<=current) : hits
  }, [index,text,current,pastOnly,position,perPage])
  const browsing = !!text.trim()
  const active = Math.max(0, Math.min(result, matches.length - 1))
  const first = Math.floor(active / perPage) * perPage
  const highlight = (n: number) => select({ query, result: n })
  const selected = useRef<HTMLButtonElement>(null)
  const processed = useMemo(() => new Set(index.map((r) => r.index)).size, [index])
  const pending = pageCount != null ? Math.max(0, pageCount - processed) : 0
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [active, text])
  return (
    <Modal
      wide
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
        <label className="scene-find">
          <Search />
          <input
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
              select({ query: e.target.value, result: 0 })
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
                e.stopPropagation()
                return
              }
              if (text !== query || !matches.length) return
              if(e.key==='PageDown'||e.key==='PageUp'){
                e.preventDefault()
                highlight(Math.max(0,Math.min(matches.length-1,active+(e.key==='PageDown'?perPage:-perPage))))
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const next = Math.max(
                  0,
                  Math.min(matches.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)),
                )
                highlight(next)
              }
              if (e.key === 'Enter' && matches[active]) {
                e.preventDefault()
                jump(matches[active])
              }
            }}
          />
        </label>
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
          {browsing && <button className="scope-toggle" aria-pressed={pastOnly} onClick={()=>{
            setPastOnly(!pastOnly)
            highlight(0)
          }}>Até aqui</button>}
          {matches.length > perPage && (
            <nav className="passage-pages" aria-label="Páginas de resultados">
              <button
                className="icon"
                aria-label="Resultados anteriores"
                disabled={!first}
                onClick={() => highlight(first - perPage)}
              >
                <ChevronLeft />
              </button>
              <span>
                {first + 1}–{Math.min(matches.length, first + perPage)}
              </span>
              <button
                className="icon"
                aria-label="Próximos resultados"
                disabled={first + perPage >= matches.length}
                onClick={() => highlight(first + perPage)}
              >
                <ChevronRight />
              </button>
            </nav>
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
          {matches.slice(first, first + perPage).map((row, offset) => {
            const n = first + offset
            return (
              <button
                key={n}
                ref={n === active ? selected : null}
                id={'passage-' + n}
                role="option"
                aria-selected={n === active}
                onClick={() => {
                  highlight(n)
                  jump(row)
                }}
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
            )
          })}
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
