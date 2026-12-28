import { useMemo, useState, useEffect, useRef, useLayoutEffect } from 'react'
import {
  ArrowLeft,
  CheckSquare,
  Ellipsis,
  FolderPlus,
  Layers3,
  LayoutGrid,
  List,
  Play,
  Search,
  SlidersHorizontal,
  Trash2,
  Unplug,
  Plus,
  X,
} from 'lucide-react'
import { available } from './collectionV2.js'
import { Artwork, coverOf } from './Artwork'
import { Routes, useProfiles } from './StudyFit'
import { percent } from './immersion'
import { type Work, kinds, statuses } from './core'
import { Picker } from './design/Picker'
import { foldersOf } from './Folders'
import type { GroupTarget } from './GroupDialog'
import { libraryDefaults, libraryIndex, queryLibrary } from './libraryIndex'
import { usePreference } from './preferences'
import { Modal, type Services } from './ui'
import { mediaSections } from './Workspace'
import { catalogGrid, layoutFor, pager, progressOf, rangeFor, type Tile } from './catalogGrid.js'
import './design/catalogGrid.css'

export type ShelfState = { page?: number; format?: string; anchor?: string }
type Query = typeof libraryDefaults
type Props = {
  api: Services
  scope: string
  state: ShelfState
  scopeControl?: React.ReactNode
  manage?: React.ReactNode
  query: Query
  change: (v: Query) => void
  folder: string
  family: string
  visit: (id: string) => void
  back: () => void
  menu: (w: Work) => void
  detail: (w: Work) => void
  stage: (w: Work) => void
  group: (v: GroupTarget) => void
  organize: (ids: string[]) => void
  trash: () => void
  add: (v: boolean | 'batch') => void
}
const sort = ['Recentes', 'Adição', 'Título', 'Nota', 'Adequação ao meu nível'].map((value) => ({
  value,
  label: value === 'Recentes' ? 'Atividade recente' : value === 'Adição' ? 'Adição recente' : value,
}))
const fields = [
  ['status', 'Situação', statuses],
  ['media', 'Disponibilidade', ['Disponíveis', 'Indisponíveis', 'Sem arquivo']],
  ['storage', 'Armazenamento', ['Cópias', 'Na origem']],
  ['processing', 'Processamento', ['Em processamento', 'Processadas', 'Com erro']],
  ['narration', 'Narração', ['Com narração']],
] as const
function Result({
  tile,
  actions,
  select,
  checked,
  coverage,
}: {
  tile: Tile
  actions: Props
  select?: () => void
  checked: boolean
  coverage?: number
}) {
  const { work: w, title, drill, badge, origin, place } = tile
  const unavailable = !w.path || w.fileOnline === 0
  const action = unavailable ? (w.path ? 'Reconectar' : 'Ver ficha') : w.position ? 'Continuar' : 'Abrir'
  const point = [
    place && place !== badge ? place : '',
    w.status === 'Concluída'
      ? 'Concluída'
      : w.progress || (unavailable ? 'Sem arquivo local' : tile.format),
  ]
    .filter(Boolean)
    .join(' · ')
  const play = () => {
    actions.state.anchor = origin
    if (w.path) actions.stage(w)
    else actions.detail(w)
  }
  const open = () => {
    actions.state.anchor = origin
    if (drill) actions.visit(w.id)
    else actions.detail(w)
  }
  return (
    <article
      className="ng-tile-work hy-item"
      data-work-id={select ? undefined : w.id}
      data-chosen={checked || undefined}
    >
      <button
        className="ng-pick hy-main"
        data-origin={origin}
        title={title}
        aria-label={
          (select ? 'Selecionar ' : drill ? 'Abrir franquia ' : 'Abrir ficha ') + title + ' · ' + badge
        }
        aria-pressed={select ? checked : undefined}
        onClick={select || open}
      >
        <span className="ng-cover">
          <Artwork work={tile.cover} />
          <span className="ng-tag">
            {drill && <Layers3 />}
            {badge}
          </span>
          {!!progressOf(w) && <i style={{ width: progressOf(w) + '%' }} />}
        </span>
        <span className="ng-caption">
          <b lang="ja">{title}</b>
          <small>{coverage != null ? percent(coverage) + ' de cobertura' : point}</small>
        </span>
      </button>
      {select ? (
        <span className="ng-check">{checked ? '✓' : '○'}</span>
      ) : (
        <>
          <button
            className="ng-options"
            aria-label={'Opções de ' + title}
            onClick={() => actions.menu(w)}
          >
            <Ellipsis />
          </button>
          <button
            className="ng-play"
            data-origin={'quick-' + origin}
            title={action + ' · ' + w.title}
            aria-label={action + ' · ' + w.title}
            onClick={play}
          >
            {unavailable ? <Unplug /> : <Play fill="currentColor" />}
          </button>
        </>
      )}
    </article>
  )
}

export function HybridLibrary(props: Props) {
  const {
    api: { db },
    query,
    change,
    folder,
    family,
    state,
  } = props
  const [grid, showGrid] = usePreference(db, 'grid', true)
  const [combine, toggle] = usePreference(db, 'library-franchises', true)
  const [filters, show] = useState(false)
  const [selection, choose] = useState<Set<string> | null>(null)
  const [format, setFormat] = useState(state.format || '')
  const [page, turn] = useState(state.page || 0)
  const [size, resize] = useState(() => layoutFor(innerWidth, innerHeight))
  const bar = useRef<HTMLDivElement>(null)
  const shelf = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const input = { ...libraryDefaults, ...query }
  const patch = (next: Partial<Query>) => {
    choose(null)
    state.anchor = ''
    state.page = 0
    turn(0)
    change({ ...input, ...next })
  }
  const works = useMemo(() => db.works.filter((w) => !w.archived && w.kind !== 'Estudo'), [db.works])
  const model = useMemo(
    () => catalogGrid(works, db.sessions, db.settings),
    [works, db.sessions, db.settings],
  )
  const scoped = useMemo(
    () => works.filter((w) => folder || input.media || available(w, props.scope)),
    [works, folder, input.media, props.scope],
  )
  const index = useMemo(() => libraryIndex(scoped, db.settings, folder), [scoped, db.settings, folder])
  const editions = useMemo(() => (family ? model.editions(family) : []), [model, family])
  const formats = [...new Set(editions.map((t) => t.format))]
  const personal = !family && input.sort === 'Adequação ao meu nível'
  const base = useMemo(() => {
    if (family) return formats.includes(format) ? editions.filter((t) => t.format === format) : editions
    const filtered = queryLibrary(index, { ...input, shelf: folder ? '' : input.shelf })
    const matches = new Set(filtered.flatMap((s) => s.matchingIds || []))
    const tiles = model.collection(
      scoped.filter((w) => matches.has(w.id)),
      combine,
    )
    if (input.sort === 'Título')
      tiles.sort((a, b) => a.title.localeCompare(b.title, 'ja', { numeric: true }))
    else if (input.sort === 'Nota') tiles.sort((a, b) => (b.work.rating || 0) - (a.work.rating || 0))
    else if (input.sort === 'Adição') tiles.sort((a, b) => (b.work.added || 0) - (a.work.added || 0))
    else tiles.sort((a, b) => b.stamp - a.stamp || b.work.changed - a.work.changed)
    return tiles
  }, [index, model, editions, scoped, combine, format, folder, family, JSON.stringify(input)])
  const sources = useMemo(() => base.map((t) => t.work), [base])
  const { result, failed } = useProfiles(db, sources, personal)
  const rows = useMemo(() => {
    if (!personal || !sources.every((w) => result.has(w.id))) return base
    const effort = (row: Tile) => result.get(row.work.id)?.effort ?? Infinity
    return [...base].sort((a, b) => effort(a) - effort(b))
  }, [base, personal, result, sources])
  const cap = grid ? size.capacity : Math.max(2, Math.floor((innerHeight - 310) / 98))
  const anchor = state.anchor ? rows.findIndex((t) => t.origin === state.anchor) : -1
  const range = rangeFor(rows.length, anchor >= 0 ? Math.floor(anchor / cap) : page, cap)
  const visible = rows.slice(range.start, range.end)
  const selectedIds = selection ? [...selection] : []
  const checked = (row: Tile) => row.ids.every((id) => selection?.has(id))
  function pick(items: Tile[], remove: boolean) {
    const next = new Set(selection)
    for (const row of items) for (const id of row.ids) remove ? next.delete(id) : next.add(id)
    choose(next)
  }
  const shelves = useMemo(() => foldersOf(works), [works])
  const filterChoices: [keyof Query, string, readonly string[]][] = [
    ['filter', 'Tipo de obra', kinds],
    ...fields.map(([k, l, v]) => [k, l, v] as [keyof Query, string, readonly string[]]),
  ]
  const active = filterChoices.filter(([k]) => input[k])
  useLayoutEffect(() => {
    if (!bar.current) return
    pager(bar.current, range, (n) => {
      state.page = n
      state.anchor = ''
      turn(n)
      requestAnimationFrame(() => shelf.current?.querySelector<HTMLElement>('.ng-pick')?.focus())
    })
  }, [range.page, range.pages, cap])
  useLayoutEffect(() => {
    if (!state.anchor || document.activeElement?.matches('input,select,textarea')) return
    shelf.current
      ?.querySelector<HTMLElement>('[data-origin="' + CSS.escape(state.anchor) + '"]')
      ?.focus({ preventScroll: true })
  }, [state])
  useEffect(() => {
    // Capacity depends on the available shelf, never on the current filter.
    const adapt = () => {
      const bounds = layoutFor(shelf.current?.clientWidth || innerWidth, innerHeight)
      resize(old => old.columns === bounds.columns && old.rows === bounds.rows ? old : bounds)
    }
    const observer = new ResizeObserver(adapt)
    if (shelf.current) observer.observe(shelf.current)
    adapt()
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('[role=dialog],[role=listbox],[role=menu]')
      )
        return
      if (e.key === 'Escape' && selection) {
        e.preventDefault()
        choose(null)
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'f' && search.current) {
        e.preventDefault()
        search.current.select()
      }
    }
    window.addEventListener('resize', adapt)
    window.addEventListener('keydown', key, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', adapt)
      window.removeEventListener('keydown', key, true)
    }
  }, [selection])
  const first = editions[0]
  const heading = family
    ? model.get(family)?.family.title || first?.title || 'Franquia'
    : folder || 'Biblioteca'
  return (
    <section
      className="ng-catalog"
      aria-label="Acervo"
      ref={shelf}
      style={
        {
          '--shelf-cols': size.columns,
          '--shelf-rows': size.rows,
        } as React.CSSProperties
      }
    >
      <div className="ng-sky">
        {visible[0] && coverOf(visible[0].cover) && <img src={coverOf(visible[0].cover)} alt="" />}
      </div>
      <header className="ng-shelf-head">
        {family && (
          <button aria-label="Voltar à coleção" onClick={props.back}>
            <ArrowLeft />
          </button>
        )}
        <h1 title={heading}>{heading}</h1>
        <small>
          {rows.length} {family ? 'partes' : rows.length === 1 ? 'obra' : 'obras'}
        </small>
        <span className="ng-spacer" />
        {family && first ? (
          <button onClick={() => props.group({ scope: 'franchise', work: first.work })}>
            <Layers3 /> Editar vínculos
          </button>
        ) : (
          <>
            <label className="ng-search">
              <Search />
              <input
                ref={search}
                type="search"
                placeholder="Título ou parte"
                aria-label="Buscar na biblioteca"
                value={input.q}
                onChange={(e) => patch({ q: e.target.value })}
              />
            </label>
            <button
              onClick={() => show(true)}
              aria-label="Filtros e ordenação"
              title="Filtros e ordenação"
            >
              <SlidersHorizontal />
              {active.length || ''}
            </button>
            <button className="ng-white" onClick={() => props.add(true)}>
              <Plus /> Adicionar obra
            </button>
          </>
        )}
      </header>
      <div className="ng-shelf-line">
        {selection ? (
          <>
            <strong>{selectedIds.length} selecionados</strong>
            <button onClick={() => pick(visible, visible.every(checked))}>
              {visible.every(checked) ? 'Desmarcar página' : 'Selecionar página'}
            </button>
            <span className="ng-spacer" />
            <button onClick={() => choose(null)}>Cancelar</button>
            <button
              className="ng-white"
              disabled={!selectedIds.length}
              onClick={() => props.organize(selectedIds)}
            >
              <FolderPlus /> Organizar em pastas
            </button>
          </>
        ) : (
          <>
            <div className="ng-formats" role="group" aria-label="Formato">
              {(family ? ['', ...formats] : mediaSections).map((name) => (
                <button
                  key={name}
                  aria-pressed={
                    family ? name === (formats.includes(format) ? format : '') : name === input.section
                  }
                  onClick={() => {
                    if (!family) return patch({ section: name, filter: '' })
                    state.format = name
                    state.page = 0
                    state.anchor = ''
                    turn(0)
                    setFormat(name)
                  }}
                >
                  {!name || name === 'Todas' ? 'Tudo' : name}
                </button>
              ))}
            </div>
            <span className="ng-spacer" />
            {!family && (
              <>
                {!folder && !!shelves.length && (
                  <select
                    aria-label="Pasta"
                    value={input.shelf}
                    onChange={(e) => patch({ shelf: e.target.value })}
                  >
                    <option value="">Todas as pastas</option>
                    {shelves.map((s) => (
                      <option key={s} value={'@' + s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
                {props.scopeControl}
              </>
            )}
            <button
              disabled={!rows.length}
              onClick={() => choose(new Set())}
              aria-label="Selecionar obras"
              title="Selecionar obras"
            >
              <CheckSquare />
            </button>
          </>
        )}
      </div>
      {filters && (
        <Modal wide title="Filtros e ordenação" close={() => show(false)}>
          <div className="ng-filter-options">
            <Picker
              label="Ordenar por"
              value={input.sort}
              items={sort}
              onChoose={(v) => patch({ sort: v })}
            />
            {filterChoices.map(([key, label, values]) => (
              <Picker
                key={key}
                label={label}
                value={input[key]}
                onChoose={(v) => patch({ [key]: v })}
                items={['', ...values].map((value) => ({ value, label: value || 'Qualquer' }))}
              />
            ))}
          </div>
          <div className="line wrap">
            <button
              className="secondary"
              aria-pressed={combine}
              onClick={() => {
                toggle(!combine)
                patch({})
              }}
            >
              <Layers3 /> {combine ? 'Por franquia' : 'Por parte'}
            </button>
            <button className="secondary" onClick={() => showGrid(!grid)}>
              {grid ? <List /> : <LayoutGrid />}
              {grid ? 'Lista' : 'Capas'}
            </button>
            <button
              className="textbtn"
              onClick={() => {
                show(false)
                props.add('batch')
              }}
            >
              <FolderPlus /> Importar em lote
            </button>
            <button
              className="textbtn"
              onClick={() => {
                show(false)
                props.trash()
              }}
            >
              <Trash2 /> Lixeira
            </button>
            {props.manage}
          </div>
          <footer className="line spread">
            <button className="textbtn" onClick={() => patch(libraryDefaults)}>
              <X /> Limpar filtros
            </button>
            <button className="primary" onClick={() => show(false)}>
              Ver resultados
            </button>
          </footer>
        </Modal>
      )}
      {!selection && personal && !!rows.length && (
        <details>
          <summary>Adequação ao meu nível</summary>
          <Routes works={sources} table={result} failed={failed} open={props.detail} />
        </details>
      )}
      {!rows.length ? (
        <div className="ng-empty">
          <h2>{works.length ? 'Nenhuma obra encontrada' : 'Sua biblioteca começa aqui'}</h2>
          {works.length ? (
            <button onClick={() => (family ? props.back() : patch(libraryDefaults))}>
              {family ? 'Voltar à coleção' : 'Limpar busca e filtros'}
            </button>
          ) : (
            <button onClick={() => props.add(true)}>Abrir arquivos</button>
          )}
        </div>
      ) : (
        <div className={grid ? 'ng-shelf-grid' : 'ng-shelf-list'}>
          {visible.map((tile) => (
            <Result
              key={tile.origin}
              tile={tile}
              actions={props}
              checked={checked(tile)}
              select={selection ? () => pick([tile], checked(tile)) : undefined}
              coverage={personal ? result.get(tile.work.id)?.rate : undefined}
            />
          ))}
        </div>
      )}
      <div className="ng-pagination" ref={bar} />
    </section>
  )
}
