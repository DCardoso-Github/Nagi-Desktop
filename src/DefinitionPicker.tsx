import { useEffect, useState } from 'react'
import {
  BookMarked,
  BookOpen,
  BookOpenCheck,
  Check,
  ChevronDown,
  Library,
  Search,
  SearchX,
  RefreshCw,
} from 'lucide-react'
import { call, notifyError, type Entry } from './core'
import {
  type Definition,
  type Word,
  definitionChoices,
  selectedArticle,
  senseLabel,
} from './definitionChoice'
import { shortName } from './senseNavigation'
import { GlossText } from './CardAppearance'
import { renderRich } from './RichText'
import { Modal } from './ui'
import './definitionPicker.css'

type Props = {
  word: Word
  current: Definition
  apply: (next: Definition) => void
  close: () => void
}

export function DefinitionPicker({ word, current, apply, close }: Props) {
  const initial = word.term.trim() || word.reading.trim()
  const [query, type] = useState(initial)
  const [attempt, retry] = useState(0)
  const [result, load] = useState<{ groups: ReturnType<typeof definitionChoices>; error?: string }>()
  const [active, pick] = useState(0)
  const [selection, select] = useState<number[]>([])
  const search = query.trim()
  const { term, reading, kind } = word

  useEffect(() => {
    if (!search) return
    let alive = true
    const timer = setTimeout(
      () => {
        call<Entry[]>('lookup', { query: search, prefix: false })
          .then((entries) => {
            if (alive)
              load({ groups: definitionChoices(entries, { term, reading, kind }, current.source) })
          })
          .catch((error) => {
            if (alive) load({ groups: [], error: notifyError(error) })
          })
      },
      search === initial ? 0 : 200,
    )
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [search, initial, term, reading, kind, current.source, attempt])

  function change(value: string) {
    if (value.trim() !== search) {
      load(undefined)
      pick(0)
      select([])
    }
    type(value)
  }
  const group = result?.groups[active]
  const rows = group?.source.items ?? []
  const chosen = group && selectedArticle(rows, selection)
  const same =
    chosen &&
    !current.definitionRich &&
    current.definition === chosen.definition &&
    current.source === chosen.source
  return (
    <Modal
      title="Trocar definição"
      wide
      close={close}
      heading={
        <span className="dialog-name">
          <BookOpenCheck />
          Trocar definição
        </span>
      }
    >
      <div className="def-picker">
        <div className="def-search">
          <div className="search grow">
            <Search />
            <input
              type="search"
              aria-label="Buscar no dicionário"
              lang="ja"
              value={query}
              placeholder="Pesquisar termo ou leitura"
              maxLength={120}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault()
              }}
              onChange={(e) => change(e.target.value)}
            />
          </div>
          {Array.from(new Set([term.trim(), reading.trim()]))
            .filter(Boolean)
            .map((label) => (
              <button
                key={label}
                type="button"
                lang="ja"
                aria-pressed={search === label}
                onClick={() => change(label)}
              >
                {label}
              </button>
            ))}
        </div>
        <details className="def-before">
          <summary>
            <ChevronDown />
            Definição atual <small>{current.source || 'Pessoal'}</small>
          </summary>
          <div className="card-gloss">
            {renderRich(current.definitionRich) ?? <GlossText value={current.definition} />}
          </div>
        </details>
        {group ? (
          <div className="def-results">
            <div className="def-choices">
              <h4>
                <Library />
                Dicionários
              </h4>
              <div className="def-books" role="group" aria-label="Verbetes por dicionário">
                {result!.groups.map(({ source, form }, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-pressed={active === index}
                    title={source.name}
                    onClick={() => {
                      if (index !== active) {
                        pick(index)
                        select([])
                      }
                    }}
                  >
                    <span>{shortName(source.name)}</span>
                    <small lang="ja">
                      {form.term}
                      {form.reading && form.reading !== form.term ? ' · ' + form.reading : ''}
                    </small>
                    {active === index && <Check />}
                  </button>
                ))}
              </div>
            </div>
            <div className="def-article" key={active}>
              <div className="def-heading">
                <strong lang="ja">{group.form.term}</strong>
                {group.form.reading !== group.form.term && <span lang="ja">{group.form.reading}</span>}
                <small>
                  {group.form.kind === 'kanji'
                    ? 'Kanji'
                    : group.form.kind === 'grammar'
                      ? 'Gramática'
                      : rows.length === 1
                        ? '1 acepção'
                        : rows.length + ' acepções'}
                </small>
              </div>
              <button
                className="def-all"
                type="button"
                aria-pressed={!selection.length}
                onClick={() => select([])}
              >
                <BookOpen />
                Verbete inteiro{!selection.length && <Check />}
              </button>
              {rows.length > 1 && <p>Ou selecione uma ou mais acepções.</p>}
              <div className="def-senses" role="group" aria-label="Acepções">
                {rows.map((row, i) => {
                  const on = selection.includes(i)
                  return (
                    <div key={row.ref}>
                      {row.heading && (
                        <div lang="ja" className="def-context">
                          {row.heading}
                        </div>
                      )}
                      <button
                        className="def-sense card-gloss"
                        type="button"
                        aria-label={'Acepção ' + (i + 1) + ' · ' + row.definition}
                        aria-pressed={on}
                        onClick={() => select(on ? selection.filter((n) => n !== i) : [...selection, i])}
                      >
                        <span className="def-tick">{on && <Check />}</span>
                        <GlossText value={senseLabel(row)} />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="def-empty" role="status">
            {result?.error ? (
              <>
                <SearchX />
                {result.error}
                <button
                  className="secondary"
                  type="button"
                  onClick={() => {
                    load(undefined)
                    retry((n) => n + 1)
                  }}
                >
                  <RefreshCw />
                  Tentar novamente
                </button>
              </>
            ) : !search ? (
              <>
                <Search />
                Digite um termo ou uma leitura.
              </>
            ) : !result ? (
              <>
                <BookMarked />
                Consultando os dicionários…
              </>
            ) : (
              <>
                <SearchX />
                <strong>Nenhum verbete encontrado</strong>Confira a grafia ou tente a leitura em kana.
              </>
            )}
          </div>
        )}
        <div className="def-actions">
          <div role="status">
            {chosen && (
              <strong>
                {selection.length
                  ? selection.length === 1
                    ? '1 acepção'
                    : selection.length + ' acepções'
                  : 'Verbete inteiro'}{' '}
                · {shortName(chosen.source)}
              </strong>
            )}
            <small>
              {same ? 'Esta já é a definição atual.' : 'A troca só é gravada ao salvar o cartão.'}
            </small>
          </div>
          <button type="button" className="secondary" onClick={close}>
            Cancelar
          </button>
          <button
            type="button"
            className="primary"
            disabled={!chosen || same}
            onClick={() => {
              if (chosen)
                apply({ definition: chosen.definition, definitionRich: '', source: chosen.source })
            }}
          >
            <Check />
            Aplicar definição
          </button>
        </div>
      </div>
    </Modal>
  )
}
