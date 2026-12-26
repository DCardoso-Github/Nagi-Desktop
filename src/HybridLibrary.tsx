import { useMemo, useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  BookOpen,
  CheckSquare,
  ChevronRight,
  Ellipsis,
  FolderPlus,
  GalleryVerticalEnd,
  Headphones,
  Layers3,
  LayoutGrid,
  LibraryBig,
  List,
  NotebookPen,
  Play,
  Search,
  SlidersHorizontal,
  Trash2,
  Tv,
  Unplug,
  X,
} from 'lucide-react'
import { RailHeading } from './RailHeading'
import { paintStills } from './episodes.js'
import { stillOf } from './WorkDossier'
import { available, studyReady } from './collectionV2.js'
import { Artwork } from './Artwork'
import { Routes, useProfiles } from './StudyFit'
import { percent } from './immersion'
import { type Work, kinds, statuses } from './core'
import { Picker } from './design/Picker'
import { foldersOf } from './Folders'
import type { GroupTarget } from './GroupDialog'
import { IdentityButton } from './Identification'
import { localInfo } from './identity'
import { workAuthor } from './WorkInfo'
import { meta as catalogInfo } from './Catalog'
import {
  franchiseOf,
  libraryDefaults,
  libraryIndex,
  libraryRows,
  queryLibrary,
  sectionCount,
} from './libraryIndex'
import { matchesSection } from './navigation'
import { usePreference } from './preferences'
import { groupSummary, partOf, type Series } from './series'
import { titleOf } from './Shelves'
import { iconOf, type Services } from './ui'
import { mediaSections } from './Workspace'

type Query = typeof libraryDefaults
type Props = {
  api: Services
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
  log: (w: Work) => void
}
type Row = ReturnType<typeof libraryRows>[number]
const idsOf = (r: Row) => r.entries.flatMap((s) => s.matchingIds ?? s.items.map((w) => w.id))
const icons = [LibraryBig, Tv, GalleryVerticalEnd, BookOpen, Headphones]
const sort = ['Recentes', 'Adição', 'Título', 'Nota','Adequação ao meu nível'].map((value) => ({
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
function display(s: Series) {
  const w = s.resume
  const info = localInfo(w)
  const meta = catalogInfo(w)
  const part = partOf(w)
  const place = [part.number != null ? part.label : '', w.progress || w.status]
    .filter(Boolean)
    .join(' · ')
  return {
    title: w.adaptationTitle || (s.items.length > 1 ? s.title : titleOf(w)),
    place,
    credit: [workAuthor(meta,info) || meta.studios?.[0]?.name, meta.year || info?.year, w.edition]
      .filter(Boolean)
      .join(' · '),
  }
}

function ContinueShelf({ list, play }: {list: Series[]; play: (w: Work) => void}) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (strip.current) return paintStills(strip.current, list.map(s => s.resume), stillOf)
  }, [list])
  return (
    <section className="stream-band">
      <RailHeading list={strip} count={list.length} title="Continuar de onde parou"/>
      <div className="stream-playing" ref={strip}>
        {list.map((series, index) => {
          const w = series.resume
          const { title, place } = display(series)
          const duration = w.playback?.duration
          const time = Math.min(85, Math.floor(w.position / 2))
          return <button key={w.id} onClick={() => play(w)} title={title}>
            <Artwork work={w}/>
            {w.kind === 'Vídeo' && time > 0 && <img data-still={index} data-time={time} alt="" />}
            <span className="stream-caption">
              <Play fill="currentColor"/>
              <span><b lang="ja">{title}</b><small>{place || w.kind}</small></span>
            </span>
            {!!duration && <i className="stream-position" style={{width:Math.min(100,w.position*100/duration)+'%'}}/>}
          </button>
        })}
      </div>
    </section>
  )
}

function Result({
  coverage,
  row,
  grid,
  actions,
  select,
  checked,
}: {
  coverage?:number
  row: Row
  grid: boolean
  actions: Props
  select?: () => void
  checked: boolean
}) {
  const series = row.entries[0]
  const w = series.resume
  const family = row.entries.length > 1 && !!row.franchise
  const { title, place, credit } = display(series)
  const name = family ? row.title : title
  const heading = family ? name : name + ' · ' + w.kind + ' · ' + place
  const familyTile = !!actions.family && grid
  const origin = family ? row.key : 'adaptation:' + series.key
  const label = family
    ? row.entries.length + ' adaptações'
    : series.items.length > 1
      ? w.kind + ' · ' + groupSummary(series.items)
      : w.kind
  const Icon = family ? Layers3 : iconOf(w.kind)
  const unavailable = !w.path || w.fileOnline === 0
  const cover = w.cover || w.autoCover ? w : series.items.find((x) => x.cover || x.autoCover) || w
  const open = () => (family ? actions.visit(row.franchise!) : actions.detail(w))
  const quick = () => (family || unavailable ? open() : actions.stage(w))
  const context = () => (family ? actions.group({ work: w, scope: 'franchise' }) : actions.menu(w))
  const Action = family ? ChevronRight : unavailable ? Unplug : Play
  return (
    <article
      className={'hy-item' + (family ? ' hy-cluster' : '')}
      data-work-id={family || select ? undefined : w.id}
      data-chosen={checked || undefined}
      onContextMenu={
        family && !select
          ? (e) => {
              e.preventDefault()
              e.stopPropagation()
              context()
            }
          : undefined
      }
    >
      <button
        type="button"
        data-origin={origin}
        className="hy-main workbtn"
        onClick={select || open}
        title={name}
        aria-pressed={select ? checked : undefined}
        aria-label={(select ? 'Selecionar ' : family ? 'Ver franquia ' : 'Abrir ficha ') + heading}
      >
        <span className="hy-cover">
          {familyTile && (cover.cover || cover.autoCover) && (
            <span aria-hidden="true" className="hy-blur">
              <Artwork work={cover} />
            </span>
          )}
          <Artwork work={cover} />
          <span className="hy-count">
            <Icon />
            {label}
          </span>
          {!family && unavailable && (
            <span className="hy-offline">
              <Unplug />
              Indisponível
            </span>
          )}
          {!family && !unavailable && (w.status==='Concluída' || w.position>0 && !!w.playback?.duration) &&
            <i className="stream-position" style={{width:(w.status==='Concluída'?100:Math.min(100,100*w.position/(w.playback?.duration||1)))+'%'}}/>}
        </span>
        <span className="hy-meta">
          <b lang="ja">{name}</b>
          {coverage!==undefined && <small className="profile-rate">{percent(coverage)} de cobertura</small>}
          {familyTile && credit && <small className="hy-credit">{credit}</small>}
          {family ? (
            <span className="hy-formats">
              {[...new Set(row.entries.map((e) => e.resume.kind))].map((k) => (
                <span key={k}>{k}</span>
              ))}
            </span>
          ) : (
            <small>{[place,studyReady(w)?'Pronta para estudar':w.processingState==='running'?'Preparando':''].filter(Boolean).join(' · ')}</small>
          )}
          {!grid && !familyTile && !family && credit && <small className="hy-credit">{credit}</small>}
          {!grid && !family && (
            <small>
              {[
                label,
                w.fileOnline === 0
                  ? 'Indisponível'
                  : w.external
                    ? 'Na origem'
                    : w.originalPath
                      ? 'Cópia local'
                      : '',
                w.rating ? '★ ' + w.rating + '/10' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          )}
          {!grid && w.chapterWarning && <small className="error">{w.chapterWarning}</small>}
        </span>
      </button>
      {select ? (
        <span className="hy-check" aria-hidden="true">
          <CheckSquare />
        </span>
      ) : (
        <div className="hy-tools">
          {!grid && !family && (
            <>
              <IdentityButton api={actions.api} w={w} />
              <button className="icon" title="Registrar progresso" onClick={() => actions.log(w)}>
                <NotebookPen />
              </button>
            </>
          )}
          <button
            className="icon hy-menu"
            aria-label={(family ? 'Organizar franquia ' : 'Opções de ') + name}
            onClick={context}
          >
            <Ellipsis />
          </button>
          {(family || w.path) && (
            <button
              className="icon hy-quick"
              data-origin={'quick:' + origin}
              title={family ? 'Ver adaptações' : unavailable ? 'Reconectar arquivo' : 'Continuar'}
              aria-label={
                (family ? 'Ver adaptações de ' : unavailable ? 'Reconectar ' : 'Continuar ') + heading
              }
              onClick={quick}
            >
              <Action />
              {familyTile && (unavailable ? 'Reconectar arquivo' : 'Continuar')}
            </button>
          )}
        </div>
      )}
    </article>
  )
}

export function HybridLibrary(props: Props) {
  const {
    api: { db },
    folder,
    family,
    query,
    change,
  } = props
  const [grid, showGrid] = usePreference(db, 'grid', true)
  const [byFamily, toggle] = usePreference(db, 'library-franchises', true)
  const [filters, show] = usePreference(db, 'library-pin', false)
  const [savedLimit, more] = usePreference(db, 'library-limit', 48)
  const limit = Number.isSafeInteger(savedLimit) && savedLimit >= 48 ? savedLimit : 48
  const [selection, choose] = useState<Set<string> | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const input = { ...libraryDefaults, ...query }
  const patch = (next: Partial<Query>) => {
    choose(null)
    more(48)
    change({ ...input, ...next })
  }
  const index = useMemo(
    () => libraryIndex(db.works, db.settings, family ? '' : folder),
    [db.works, db.settings, folder, family],
  )
  const complete = useMemo(() => index.map((g) => g.series), [index])
  const filtered = useMemo(
    () =>
      family
        ? complete.filter((s) => franchiseOf(s)?.id === family)
        : queryLibrary(index, { ...libraryDefaults, ...query, shelf: folder ? '' : query.shelf }),
    [index, complete, folder, family, query],
  )
  const canCombine = !family && input.section === 'Todas' && !input.filter
  const personal=input.sort==='Adequação ao meu nível'
  const combine = canCombine && byFamily && !personal
  const base = useMemo(() => libraryRows(filtered, combine), [filtered, combine])
  const sources = useMemo(()=>base.map(row=>row.entries[0].resume),[base])
  const {result,failed}=useProfiles(props.api.db,sources,personal)
  const rows = useMemo(()=>{
    if(!personal || !sources.every(w=>result.has(w.id)))return base
    const effort=(row:Row)=>result.get(row.entries[0].resume.id)?.effort??Infinity
    return [...base].sort((a,b)=>effort(a)-effort(b))
  },[base,sources,personal,result])
  const visible = rows.slice(0, limit)
  const isChecked = (row: Row) => !!selection && idsOf(row).every((id) => selection.has(id))
  const selectedIds = selection ? visible.filter(isChecked).flatMap(idsOf) : []
  function toggleRow(row: Row) {
    const next = new Set(selection)
    const checked = isChecked(row)
    for (const id of idsOf(row))
      if (checked) next.delete(id)
      else next.add(id)
    choose(next)
  }
  const totals = useMemo(
    () =>
      mediaSections.map((name, i) =>
        !i && byFamily ? libraryRows(complete, true).length : sectionCount(index, name),
      ),
    [index, complete, byFamily],
  )
  const shelves = useMemo(() => foldersOf(db.works), [db.works])
  const filterChoices: [keyof Query, string, readonly string[]][] = [
    [
      'filter',
      'Tipo de obra',
      kinds.filter(
        (k) =>
          input.section === 'Todas' ||
          db.works.some((w) => w.kind === k && matchesSection(w, input.section)),
      ),
    ],
    ...(!folder
      ? [['shelf', 'Pasta', shelves.map((s) => '@' + s)] as [keyof Query, string, string[]]]
      : []),
    ...fields.map(
      ([k, label, values]) => [k, label, values] as [keyof Query, string, readonly string[]],
    ),
  ]
  const active = filterChoices.filter(([key]) => input[key])
  const browse = grid && !family && !folder && !filters && !active.length && !input.q &&
    !selection && input.section === mediaSections[0] && input.sort === 'Recentes'
  const continuing = useMemo(() => browse ? rows.map(row => row.entries.find(s =>
    available(s.resume, 'continue') && (s.resume.position > 0 || s.resume.status === 'Em andamento')
  )).filter((s): s is Series => !!s).slice(0, 8) : [], [rows, browse])
  const first = filtered[0]
  const countFamily = rows.filter((row) => row.entries.length > 1).length
  const countSolo = rows.length - countFamily
  useEffect(() => {
    function key(e: KeyboardEvent) {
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
        search.current.focus()
        search.current.select()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [selection])
  return (
    <section className="hy-library" aria-label="Acervo" data-family={!!family}>
      {family ? (
        <div className="hy-family">
          <button className="icon" aria-label="Voltar à coleção" onClick={props.back}>
            <ArrowLeft />
          </button>
          {first ? (
            <>
              <div>
                <small>
                  Franquia · {filtered.length} {filtered.length === 1 ? 'adaptação' : 'adaptações'}
                </small>
                <h2 lang="ja">{franchiseOf(first)?.title}</h2>
              </div>
              <button
                className="secondary"
                onClick={() => props.group({ scope: 'franchise', work: first.resume })}
              >
                <Layers3 />
                Editar vínculos
              </button>
            </>
          ) : (
            <b>Esta franquia foi desvinculada.</b>
          )}
        </div>
      ) : (
        <>
          <div className="hy-bar">
            <div className="hy-types" role="group" aria-label="Seções da biblioteca">
              {mediaSections.map((name, i) => {
                const Icon = icons[i]
                return (
                  <button
                    key={name}
                    aria-pressed={input.section === name}
                    onClick={() => patch({ section: name, filter: '' })}
                  >
                    <Icon />
                    {name}
                    <small>{totals[i]}</small>
                  </button>
                )
              })}
            </div>
            <div className="hy-right">
              {props.scopeControl}
              <label className="hy-search">
                <Search />
                <input
                  type="search"
                  value={input.q}
                  ref={search}
                  onChange={(e) => patch({ q: e.target.value })}
                  placeholder="Buscar título ou volume"
                  aria-label="Buscar na biblioteca"
                />
                {!input.q && <kbd>Ctrl F</kbd>}
              </label>
              <button className="icon" aria-label="Importar em lote" title="Importar em lote" onClick={() => props.add('batch')}><FolderPlus/></button>
              <button
                className="secondary hy-filters"
                aria-expanded={filters}
                onClick={() => show(!filters)}
                aria-label="Filtros e ordenação"
              >
                <SlidersHorizontal />
                Filtros e exibição{active.length > 0 && <b>{active.length}</b>}
              </button>
            </div>
          </div>
          {filters && (
            <>
            {props.manage && <div className="stream-organize">{props.manage}</div>}
            <div className="hy-panel">
              {filterChoices.map(([key, label, values]) => (
                <div key={key}>
                  <Picker
                    label={label}
                    value={input[key]}
                    onChoose={(v) => patch({ [key]: v })}
                    items={['', ...new Set([...values, ...(input[key] ? [input[key]] : [])])].map(
                      (value) => ({ value, label: value.replace(/^@/, '') || 'Qualquer' }),
                    )}
                  />
                </div>
              ))}
            </div></>
          )}
          {!!active.length && (
            <div className="hy-chips">
              {active.map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => patch({ [key]: '' })}
                  aria-label={'Remover filtro ' + label}
                >
                  {input[key].replace(/^@/, '')}
                  <X />
                </button>
              ))}
              <button
                className="textbtn"
                onClick={() =>
                  patch({ ...libraryDefaults, section: input.section, q: input.q, sort: input.sort })
                }
              >
                Limpar filtros
              </button>
            </div>
          )}
          {(filters || selection) && <div className="hy-toolbar">
            {selection ? (
              <div className="hy-selection">
                <button
                  className="secondary"
                  onClick={() => choose(new Set(visible.every(isChecked) ? [] : visible.flatMap(idsOf)))}
                >
                  <CheckSquare />
                  {visible.every(isChecked) ? 'Desmarcar' : 'Selecionar visíveis'}
                </button>
                <small role="status">
                  {selectedIds.length}{' '}
                  {selectedIds.length === 1 ? 'item selecionado' : 'itens selecionados'}
                </small>
                <button className="textbtn" onClick={() => choose(null)}>
                  Cancelar
                </button>
                <button
                  className="primary"
                  disabled={!selectedIds.length}
                  onClick={() => props.organize(selectedIds)}
                >
                  <FolderPlus />
                  Adicionar à pasta
                </button>
              </div>
            ) : (
              <>
                <div className="hy-left">
                  {canCombine && (
                    <div className="hy-switch" role="group" aria-label="Agrupar coleção">
                      <button aria-pressed={byFamily} onClick={() => toggle(true)}>
                        <Layers3 />
                        Franquias
                      </button>
                      <button aria-pressed={!byFamily} onClick={() => toggle(false)}>
                        <LibraryBig />
                        Adaptações
                      </button>
                    </div>
                  )}
                  <small role="status">
                    {[
                      countFamily ? countFamily + (countFamily === 1 ? ' franquia' : ' franquias') : '',
                      countSolo || !rows.length
                        ? countSolo +
                          (combine
                            ? countSolo === 1
                              ? ' obra'
                              : ' obras'
                            : countSolo === 1
                              ? ' adaptação'
                              : ' adaptações')
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <div className="hy-right">
                  <button
                    className="icon"
                    disabled={!rows.length}
                    onClick={() => choose(new Set())}
                    title="Selecionar obras"
                    aria-label="Selecionar obras"
                  >
                    <CheckSquare />
                  </button>

                  <Picker
                    label="Ordenar por"
                    value={input.sort}
                    items={sort}
                    onChoose={(v) => patch({ sort: v })}
                  />
                  <div className="hy-switch" role="group" aria-label="Exibição">
                    {[LayoutGrid, List].map((Icon, i) => (
                      <button
                        key={i}
                        title={i ? 'Lista' : 'Capas'}
                        aria-label={i ? 'Lista' : 'Capas'}
                        aria-pressed={grid === !i}
                        onClick={() => showGrid(!i)}
                      >
                        <Icon />
                      </button>
                    ))}
                  </div>
                  <button className="icon" title="Lixeira da coleção" onClick={props.trash}>
                    <Trash2 />
                  </button>
                </div>
              </>
            )}
          </div>}
        </>
      )}
      {!!continuing.length && <ContinueShelf list={continuing} play={props.stage}/>}
      {!!continuing.length && visible.length<=8 && <div className="stream-band stream-heading"><h2>Minha coleção</h2></div>}
      {personal && !!rows.length && !selection && <Routes works={sources} table={result} failed={failed} open={props.detail}/>}
      {!rows.length && !family ? (
        <div className="hy-empty">
          <LibraryBig />
          <h2>{db.works.length ? 'Nenhuma obra encontrada' : 'Sua biblioteca começa aqui'}</h2>
          <p>
            {db.works.length
              ? 'Experimente outro título ou remova os filtros.'
              : 'Adicione livros, mangás, vídeos e áudios do computador.'}
          </p>
          {db.works.length ? (
            <button
              className="secondary"
              onClick={() => {
                change(libraryDefaults)
                search.current?.focus()
              }}
            >
              Limpar busca e filtros
            </button>
          ) : (
            <button className="primary" onClick={() => props.add(true)}>
              <FolderPlus />
              Abrir arquivos
            </button>
          )}
        </div>
      ) : (
        (browse && visible.length>8
          ? [...new Set(visible.map(row=>row.entries[0].resume.kind))] : ['']).map(category=>{
          const items=category?visible.filter(row=>(row.entries[0].resume.kind)===category):visible
          return <div key={category} className={category?'stream-band':'stream-full'}>
          {!!category && <h2>{({Vídeo:'Vídeos',Novel:'Novels',Mangá:'Mangás',Escuta:'Áudios'} as Record<string,string>)[category]||category} <small>{items.length}</small></h2>}
          <div className={grid ? 'hy-grid' : 'hy-list collection-list'}>
          {items.map((row) => (
            <Result
              coverage={personal ? result.get(row.entries[0].resume.id)?.rate : undefined}
              key={row.key}
              row={row}
              grid={grid}
              actions={props}
              checked={isChecked(row)}
              select={selection ? () => toggleRow(row) : undefined}
            />
          ))}
        </div></div>})
      )}
      {rows.length > limit && (
        <button className="secondary hy-more" onClick={() => more(limit + 48)}>
          Mostrar mais · {rows.length - limit}
        </button>
      )}
    </section>
  )
}
