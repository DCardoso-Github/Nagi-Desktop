import { FullHistory } from './FullHistory'
import {BrowserActions} from './ReviewExtras'
import {optionsFor, orderNew} from './deckOptions'
import { BrowserDivider } from './BrowserDivider'
import './storyShelf.css'
import { cardCitation } from './partPlan'
import { AudioBatch } from './AudioBatch'
import {CareReport} from './CareReport'
import type {Repair} from './cardCare'
import { AudioLines } from 'lucide-react'
import { useEffect } from 'react'
import { useCardTrash } from './CardTrash'
import { CardFields, editPayload, fields } from './CardFields'
import { Trash2, RotateCcw, Maximize2, Minimize2, CalendarDays, Activity, Library, GraduationCap, BookOpen, CalendarPlus, CircleCheck, CircleX, CalendarClock, Sparkles, Brain, ListChecks, PencilLine } from 'lucide-react'
import { useState, useMemo, useRef, useDeferredValue } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  Layers3,
  PanelRight,
  Search,
  Tags,
  Ellipsis,
  ChevronDown,
  X,
  Check,
  SquareStack,
  Pause,
  Play,
} from 'lucide-react'
import { type Card, call, num, notifyError, mastery } from './core'
import { Modal, type Services } from './ui'
import { CardExplorer } from './CardExplorer'
import { usePreference } from './preferences'
import { deckGroups } from './deckGroups'
import { groupTerms } from './cardWeb'
import { tags } from './StudyTools'
import { browserSearch, deckPaths, sourceGroups } from './browserSearch'
import { openMenu } from './ContextMenu'
import { eligible } from './reviewQueue'

const columns = {
  term: 'Termo',
  reading: 'Leitura',
  due: 'Situação',
  deck: 'Baralho',
  created: 'Criado',
  reps: 'Revisões',
  kind: 'Tipo',
  level:'JLPT',frequency:'Frequência',position:'Posição',s90:'S90 (dias)',difficulty:'Dificuldade',recall:'Lembrança',flag:'Sinalizador',favorite:'Favorito',
  last_review: 'Última revisão',
}
const actions = {
  move: 'Mover para baralho',
  addTag: 'Adicionar etiqueta',
  removeTag: 'Remover etiqueta',
  suspend: 'Suspender',
  resume: 'Reativar',
  reset: 'Zerar aprendizado',
}
type Operation = keyof typeof actions
type Column = keyof typeof columns
const columnNames = Object.keys(columns) as Column[]
const defaultColumns:Column[]=['term','reading','due','deck','frequency','created','reps','kind','last_review']
const date = (n: number) => (n ? new Date(n).toLocaleDateString('pt-BR') : '—')
const filterIcons:Record<string,typeof Tags> = {
  Hoje:CalendarDays,Estado:Activity,Baralhos:Layers3,Tipo:BookOpen,JLPT:GraduationCap,Etiquetas:Tags,Obras:Library,
  'Pesquisas salvas':Bookmark,Adicionados:CalendarPlus,Estudados:CircleCheck,Erros:CircleX,
  'A revisar':CalendarClock,Novos:Sparkles,Aprendendo:Brain,'Em revisão':ListChecks,Suspensos:Pause,
}
function FilterIcon({name}:{name:string}) {
  const Icon=filterIcons[name] || SquareStack
  return <Icon aria-hidden />
}
const size = 80
import { CardSources } from './CardSources'
import { FolderInput as ManageIcon } from 'lucide-react'

export function CardBrowser({
  api,
  seed,
  review,
}: {
  api: Services
  seed: string
  review: (id: string) => void
}) {
  const { db, refresh, msg } = api
  const [sourcesOpen, sources] = useState(false)
  const [health,openHealth]=useState(false),[undoCare,rememberCare]=useState<Repair[]>([])
  // A new score map changes due status but leaves the collection indexes intact.
  const groups = useMemo(() => deckGroups(db), [db.cards, db.examples, db.works, db.settings])
  const workFilters = useMemo(() => sourceGroups(db), [groups])
  const [openSource, expandSource] = useState('')
  const citations = useMemo(() => [
    ...workFilters.flatMap(g=>[[g.title,g.key],...g.children.map(c=>[g.title+' · '+c.title,c.key])]),
    ...groups.works.map(w => [cardCitation(w), 'work:' + w.id])
  ], [groups, workFilters])
  const deckFilters = useMemo(
    () =>
      deckPaths(groups.names).map((name) => [
        name.split('::').at(-1) || name,
        'deck:"' + name + '"',
        name,
      ]),
    [groups],
  )
  const [query,set]=useState('')
  const [scope,setScope]=useState<Set<string>|null>(null)
  useEffect(()=>{
    select(new Set());move(0);choose('')
    if(seed.startsWith('ids:[')){
      try{setScope(new Set(JSON.parse(seed.slice(4))));set('');return}catch{}
    }
    setScope(null)
    set(seed.startsWith('deck:')?'deck:"'+seed.slice(5)+'"':seed)
  },[seed])
  const [configured,configure]=usePreference<Column[]>(db,'browser.columns',defaultColumns)
  const keys=configured.filter(k=>columnNames.includes(k))
  const [widths,resize]=usePreference<Partial<Record<Column,number>>>(db,'browser.widths',{})
  const [favorites,star]=usePreference<string[]>(db,'browser.favorites',[])
  function stretch(e:React.PointerEvent,k:Column){
    e.preventDefault();e.stopPropagation()
    const th=e.currentTarget.parentElement as HTMLElement
    const width=th.offsetWidth,origin=e.clientX
    const move=(p:PointerEvent)=>{const w=Math.min(640,Math.max(72,width+p.clientX-origin));th.style.width=w+'px';th.style.minWidth=w+'px'}
    const stop=()=>{resize({...widths,[k]:th.offsetWidth});window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop)}
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop)
  }
  const source = citations.find(([,key]) => query===key || query.startsWith(key+' '))
  const text = source ? query.slice(source[1].length).trimStart() : query
  const q = useDeferredValue(query)
  const [saved, save] = usePreference<string[]>(db, 'explorer.search', [])
  const [grouped, group] = usePreference(db, 'groupTerms', true)
  const [sidebar, show] = usePreference(db, 'explorer.filters', innerWidth > 1130)
  const [right, toggle] = usePreference(db, 'explorer.editor', true)
  const [sort, order] = useState<Column>('created'),
    [desc, reverse] = useState(true)
  const [offset, move] = useState(0),
    [focus, choose] = useState(''),
    [picked, select] = useState(new Set<string>())
  const [preview, view] = useState<Card[]>()
  const [expandedEditor, enlarge] = useState(false)
  const [targets,audio]=useState<Card[]>()
  const [revision,renew]=useState(0)
  const [drafts, edit] = useState<Record<string, ReturnType<typeof fields>>>({})
  const [batch, act] = useState<{ op: Operation; ids: string[] }>(),
    [value, write] = useState('')
  const [busy, lock] = useState(false)
  const { openTrash, removeCards, removeDeck, modal } = useCardTrash(api, () => {
    select(new Set())
    choose('')
  })
  const scroll = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const update = () => setNow(Date.now())
    const id = setInterval(update, 30000)
    window.addEventListener('focus', update)
    return () => {clearInterval(id);window.removeEventListener('focus',update)}
  }, [])
  const tagList = useMemo(() => [...new Set(db.cards.flatMap((c) => tags(c.labels)))].sort(), [db.cards])
  const awaitingQueue = db.queuePending && /is:due\b/i.test(q.normalize('NFKC').replaceAll('"', ''))
  const list=useMemo(()=>{
    if(awaitingQueue) return []
    const matches = browserSearch(db,q,now)
    return scope ? matches.filter(c=>scope.has(c.id)) : matches
  },[db,q,now,scope,awaitingQueue])
  const needsPositions = sort==='position' || keys.includes('position')
  const positionTime = needsPositions ? now : 0
  const positions=useMemo(()=>{
    const index=new Map<string,number>()
    if (!needsPositions) return index
    for(const [deck,items] of groups.groups)orderNew([...items].filter(c=>!c.reps&&!c.suspended&&(c.deferred||0)<=now),optionsFor(db,deck),now).forEach((c,i)=>index.set(c.id,i+1))
    return index
  },[groups,db.settings,positionTime,needsPositions])
  const sortValue=(c:Card,k:Column)=>k==='position'?positions.get(c.id):c[k]
  const rows = useMemo(() => {
    const compare = new Intl.Collator('ja', { numeric: true })
    return groupTerms(list, grouped).sort(([a], [b]) => {
      const x=sortValue(a,sort),y=sortValue(b,sort)
      if(x==null||y==null)return Number(x==null)-Number(y==null)
      return (
        (desc ? -1 : 1) *
        (typeof x === 'number' && typeof y === 'number' ? x - y : compare.compare(String(x), String(y)))
      )
    })
  }, [list, sort, desc, grouped, positions])
  const start = Math.min(offset, Math.max(0, Math.floor((rows.length - 1) / size) * size))
  const page = rows.slice(start, start + size)
  const active = page.find((g) => g[0].id === focus) || page[0]
  const card = active?.[0]
  const selected = useMemo(() => picked.size ? list.filter(c => picked.has(c.id)) : [], [list,picked])
  const pageIds = page.flat().map((c) => c.id)
  const all = pageIds.length > 0 && pageIds.every((id) => picked.has(id))
  const form = card && (drafts[card.id] ?? fields(card))
  const previewDb = useMemo(() => {
    if (!preview) return db
    const changes = new Map(preview.flatMap(c=>drafts[c.id]?.exampleEdits??[]).map(e=>[e.id,e]))
    if(!changes.size)return db
    return {...db,examples:db.examples.map(ex=>{
      const patch=changes.get(ex.id)
      if(!patch||patch.offset16<0)return ex
      const {variant,...text}=patch
      return {...ex,...text,voice:variant?.file??ex.voice}
    })}
  }, [db,preview,drafts])
  function reset(n = 0) {
    move(n)
    choose('')
    scroll.current?.scrollTo(0, 0)
  }
  function search(t: string) {
    set(t)
    reset()
    select(new Set())
  }
  function check(ids: string[], add: boolean) {
    const s = new Set(picked)
    for (const id of ids) add ? s.add(id) : s.delete(id)
    select(s)
  }
  function startBatch(op: Operation, ids = selected.map((c) => c.id)) {
    if(ids.some(id=>drafts[id]))return msg('Salve ou desfaça as edições pendentes antes de alterar a seleção.')
    act({ op, ids })
    write('')
  }
  async function apply(fn: () => Promise<unknown>, done: () => void) {
    if (busy) return
    lock(true)
    try {
      await fn()
      await refresh()
      done()
      msg('Alterações salvas.')
    } catch (e) {
      msg(notifyError(e))
    } finally {
      lock(false)
    }
  }
  function discard(id: string) {
    renew(n=>n+1)
    edit((prev) => {
      const changed = { ...prev }
      delete changed[id]
      return changed
    })
  }
  const filters = (name: string, items: string[][], expanded = false) => (
    <details open={expanded}>
      <summary><FilterIcon name={name}/>{name}<ChevronDown/></summary>
      {items.map(([label, key, deck]) => (
        <div
          className="filter-item"
          key={key}
          onContextMenu={
            deck
              ? (e) =>
                  openMenu(e, [
                    { name: 'Filtrar por baralho', Icon: Filter, run: () => search(key) },
                    removeDeck(deck),
                  ])
              : undefined
          }
        >
          <button
            title={deck || label}
            aria-label={deck || label}
            style={
              deck
                ? { paddingInlineStart: 12 + Math.min(5, deck.split('::').length - 1) * 14 }
                : undefined
            }
            aria-pressed={q === key}
            onClick={() => search(key)}
          >
            <FilterIcon name={filterIcons[label]?label:name}/><span>{label}</span>
          </button>
          {name === 'Pesquisas salvas' && (
            <button aria-label="Excluir pesquisa" onClick={() => save(saved.filter((s) => s !== key))}>
              <X />
            </button>
          )}
        </div>
      ))}
    </details>
  )
  const status = (c: Card) =>
    c.suspended
      ? 'Suspenso'
      : !c.reps
        ? 'Novo'
        : db.queuePending ? 'Calculando…'
        : eligible(c, db.instant, now)
          ? 'A revisar'
          : date(c.due)
  const display = (c: Card, k: Column) =>
    k==='position'? String(positions.get(c.id)??'—') :
    k==='favorite'? (c.favorite?'★':'') :
    k==='flag'? ({red:'🔴',green:'🟢',blue:'🔵',yellow:'🟡',purple:'🟣'} as Record<string,string>)[c.flag||'']||'':
    k==='recall'?c.recall==null?'—':Math.round(100*c.recall)+'%':
    k==='level'?(c.levelEstimated?'≈':'')+(c.level||'—'):
    k==='frequency'?c.frequency?'#'+num(c.frequency):'—':
    k==='difficulty'||k==='s90'? c[k]==null?'—':c[k]!.toFixed(2):
    k==='due'&&(c.deferred||0)>now?'Adiado':
    k === 'due'
      ? status(c)
      : k === 'kind'
        ? c.kind === 'grammar'
          ? 'Gramática'
          : 'Vocabulário'
        : k === 'created' || k === 'last_review'
          ? date(c[k])
          : String(c[k] ?? '')
  function trashCards(ids:string[]) {
    if(ids.some(id=>drafts[id]))return msg('Salve ou desfaça as edições pendentes antes de excluir a seleção.')
    removeCards(ids)
  }
  const operations = (ids: string[]) => [
    ...(Object.keys(actions) as Operation[]).map((op) => ({
      name: actions[op],
      Icon:
        op === 'reset'
          ? RotateCcw
          : op === 'move'
            ? Layers3
            : op === 'suspend'
              ? Pause
              : op === 'resume'
                ? Play
                : Tags,
      run: () => startBatch(op, ids),
    })),
    {
      name: ids.length === 1 ? 'Excluir cartão' : 'Excluir cartões',
      Icon: Trash2,
      danger: true,
      run: () => trashCards(ids),
    },
  ]
  const filtersVisible = sidebar
  return (
    <section className="browser-shell">
      {modal}
      {sourcesOpen && <CardSources api={api} close={()=>sources(false)}/>}
      <div className="browser-toolbar">
        <button className="icon" aria-label="Gerenciar cartões" title="Importar e exportar cartões" onClick={()=>sources(true)}><ManageIcon/></button>
        <button
          className="icon"
          aria-label="Filtros"
          title="Filtros"
          aria-pressed={filtersVisible}
          onClick={() => show(!sidebar)}
        >
          <Filter />
        </button>
        <div className="search grow">
          <Search />
          {source && <button className="work-chip" title={source[0]} aria-label={'Remover filtro de ' + source[0]}
            onClick={()=>search(text)}><Library/><span>{source[0]}</span><X/></button>}
          <input
            aria-label="Buscar cartão"
            placeholder={source?'Buscar nesta obra…':'Buscar termo, frase, deck:"Imersão", tag:…'}
            value={text}
            onKeyDown={e=>{if(e.key==='Backspace'&&!text&&source)search('')}}
            onChange={e => search((source ? source[1]+' ' : '') + e.target.value)}
          />
          {query && (
            <button className="icon" title="Limpar pesquisa" onClick={() => search('')}>
              <X />
            </button>
          )}
        </div>
        <button
          className="icon"
          title="Salvar pesquisa"
          aria-label="Salvar pesquisa"
          aria-pressed={saved.includes(query)}
          disabled={!query.trim()}
          onClick={() =>
            save(saved.includes(query) ? saved.filter((s) => s !== query) : [query, ...saved])
          }
        >
          <Bookmark />
        </button>

        <button className="icon" aria-label="Manutenção de cartões" title="Manutenção de cartões" disabled={!list.length} onClick={()=>{
          if((selected.length?selected:list).some(c=>drafts[c.id]))return msg("Salve as edições pendentes antes da manutenção.")
          openHealth(true)
        }}><ListChecks/></button>
        <button
          className="secondary"
          aria-pressed={grouped}
          onClick={() => {
            group(!grouped)
            reset()
            select(new Set())
          }}
          title="Agrupar por termo no mesmo baralho"
        >
          <Layers3 />
          Agrupar
        </button>
        <button
          className="icon"
          title="Lixeira de cartões e baralhos"
          aria-label="Lixeira"
          onClick={openTrash}
        >
          <Trash2 />
        </button>
        <button className="secondary audio-action" aria-label="Adicionar áudio" title="Adicionar áudio aos cartões selecionados" disabled={!selected.length&&!card} onClick={()=>{
          const batch=selected.length?selected:card?[card]:[]
          if(batch.some(c=>drafts[c.id]))return msg('Salve as alterações nos cartões antes de adicionar áudio.')
          audio(batch)
        }}><AudioLines/><span>Adicionar áudio</span></button>
        <button className="secondary" disabled={!card} onClick={() => view(active)}>
          <Eye />
          Prévia
        </button>
        <button
          className="icon"
          aria-label="Editor"
          title="Editor"
          aria-pressed={right}
          onClick={() => toggle(!right)}
        >
          <PanelRight />
        </button>
      </div>
      <datalist id="browser-decks">
        {groups.names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div className="browser-body">
        {filtersVisible && (
          <aside className="browser-side">
            <button aria-pressed={!q} onClick={() => search('')}>
              <SquareStack />
              Todos <small>{num(db.cards.length)}</small>
            </button>
            {!!saved.length &&
              filters(
                'Pesquisas salvas',
                [...saved].sort((a,b)=>Number(favorites.includes(b))-Number(favorites.includes(a))).map((s) => {
                  const work = citations.find(([,key])=>s===key || s.startsWith(key+' '))
                  return [work ? work[0]+s.slice(work[1].length) : s, s]
                }),
                true,
              )}
            {filters(
              'Hoje',
              [
                ['Adicionados', 'added:1'],
                ['Estudados', 'rated:1'],
                ['Erros', 'is:error'],
              ],
              true,
            )}
            {filters(
              'Estado',
              [
                ['A revisar', 'is:due'],
                ['Novos', 'is:new'],
                ['Aprendendo', 'is:learning'],
                ['Em revisão', 'is:review'],
                ['Suspensos', 'is:suspended'],
              ],
              true,
            )}
            {filters('Baralhos', deckFilters, true)}
            {filters('Tipo', [
              ['Gramática', 'type:grammar'],
              ['Vocabulário', 'type:term'],
            ])}
            {filters(
              'JLPT',
              [...['N5', 'N4', 'N3', 'N2', 'N1'].map((n) => [n, 'level:' + n]), ['Nível estimado', 'level:estimated'], ['Sem nível', 'level:none']],
            )}
            {!!tagList.length &&
              filters(
                'Etiquetas',
                tagList.map((n) => [n, 'tag:"' + n + '"']),
              )}
            {!!workFilters.length && <details>
              <summary><FilterIcon name="Obras"/>Obras<ChevronDown/></summary>
              {workFilters.map(g=><div key={g.key}>
                <div className="filter-item">
                  <button title={g.title} aria-pressed={source?.[1]===g.key}
                    onClick={()=>{search(g.key+(source && text?' '+text:''));expandSource(g.key)}}>
                    <Library/><span>{g.title}</span>
                  </button>
                  {!!g.children.length && <button className="source-toggle" aria-expanded={openSource===g.key}
                    title={'Partes de '+g.title} aria-label="Mostrar partes da obra"
                    onClick={()=>expandSource(openSource===g.key?'':g.key)}><ChevronDown/></button>}
                </div>
                {openSource===g.key && g.children.map(part=><div key={part.key} className="filter-item">
                  <button className="source-part" title={part.title} aria-pressed={source?.[1]===part.key}
                    onClick={()=>search(part.key+(source && text?' '+text:''))}><span>{part.title}</span></button>
                </div>)}
              </div>)}
            </details>}
          </aside>
        )}
        {filtersVisible && <BrowserDivider side="filters"/>}
        <section className="browser-results">
          <div className="browser-summary">
            <BrowserActions api={api} cards={selected.length?selected:list} current={card} review={review}
              filter={t=>{setScope(null);search(t)}} selectIds={ids=>{setScope(new Set(ids));search('')}} columns={columns} visible={keys}
              configure={v=>configure(v as Column[])} fav={favorites.includes(query)} query={query}
              toggleFav={()=>{if(!saved.includes(query))save([query,...saved]);star(favorites.includes(query)?favorites.filter(x=>x!==query):[query,...favorites])}}/>
            {scope&&<button className="textbtn" onClick={()=>{setScope(null);search('')}}>Recorte ×</button>}
            {selected.length ? (
              <>
                <button className="textbtn" onClick={() => select(new Set())}>
                  <X />
                  {num(selected.length)} selecionados
                </button>
                <button className="textbtn" onClick={() => select(new Set(list.map((c) => c.id)))}>
                  Todos os resultados ({num(list.length)})
                </button>
                <button
                  className="secondary"
                  onClick={(e) => openMenu(e, operations(selected.map((c) => c.id)))}
                >
                  Ações <ChevronDown />
                </button>
                <button
                  className="icon"
                  title="Mover seleção para a lixeira"
                  aria-label="Mover seleção para a lixeira"
                  onClick={() => trashCards(selected.map((c) => c.id))}
                >
                  <Trash2 />
                </button>
              </>
            ) : (
              <>
                <strong>{num(list.length)} {list.length===1?'cartão':'cartões'}</strong>
                <small>{grouped ? num(rows.length) + (rows.length===1?' termo':' termos') : 'Sem agrupamento'}</small>
              </>
            )}
          </div>
          <div
            className="browser-scroll"
            ref={scroll}
            tabIndex={0}
            onKeyDown={(e) => {
              if (!active) return
              if (e.key === 'Delete' && !e.repeat) {
                e.preventDefault()
                trashCards((selected.length ? selected : active).map((c) => c.id))
                return
              }
              if (e.target instanceof HTMLInputElement) return
              if (e.key === 'Enter') {
                view(active)
                return
              }
              if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
              e.preventDefault()
              const index = rows.indexOf(active) + (e.key === 'ArrowDown' ? 1 : -1)
              if (!rows[index]) return
              move(Math.floor(index / size) * size)
              choose(rows[index][0].id)
              requestAnimationFrame(() =>
                scroll.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest' }),
              )
            }}
          >
            <table className="ng-grid" style={{tableLayout:'fixed',width:48+keys.reduce((sum,k)=>sum+(widths[k]||(k==='term'?210:145)),0)}}>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Selecionar página"
                      title={'Selecionar somente esta página · '+num(pageIds.length)+' cartões'}
                      checked={all}
                      onChange={() => check(pageIds, !all)}
                    />
                  </th>
                  {keys.map((k) => (
                    <th key={k} style={{width:widths[k]||(k==='term'?210:145),minWidth:widths[k]||(k==='term'?210:145)}} aria-sort={sort === k ? (desc ? 'descending' : 'ascending') : 'none'}>
                      <button
                        onClick={() => {
                          order(k)
                          reverse(k === sort ? !desc : false)
                          reset()
                        }}
                      >
                        {columns[k]}
                        {sort === k && (desc ? <ArrowDown /> : <ArrowUp />)}
                      </button>
                      <span role="separator" aria-label={'Redimensionar '+columns[k]} className="ng-resizer" onPointerDown={e=>stretch(e,k)}/>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.map((g, i) => {
                  const c = g[0],
                    ids = g.map((x) => x.id),
                    checked = ids.every((id) => picked.has(id))
                  return (
                    <tr
                      key={c.id}
                      className={active === g ? 'current' : checked ? 'checked' : ''}
                      onClick={(e) => {
                        if (e.shiftKey && active)
                          check(
                            page
                              .slice(
                                Math.min(page.indexOf(active), i),
                                Math.max(page.indexOf(active), i) + 1,
                              )
                              .flat()
                              .map((c) => c.id),
                            true,
                          )
                        else if (e.ctrlKey || e.metaKey) check(ids, !checked)
                        choose(c.id)
                        scroll.current?.focus({ preventScroll: true })
                      }}
                      onDoubleClick={() => view(g)}
                      onContextMenu={(e) => {
                        choose(c.id)
                        openMenu(e, [
                          { name: 'Pré-visualizar', Icon: Eye, run: () => view(g) },
                          { name: 'Revisar cartão', Icon: Play, run: () => review(c.id) },
                          { name: 'Copiar termo', run: () => navigator.clipboard.writeText(c.term) },
                          ...operations(checked ? selected.map((c) => c.id) : ids),
                        ])
                      }}
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={'Selecionar ' + c.term}
                          checked={checked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => check(ids, !checked)}
                        />
                      </td>
                      {keys.map((k) => (
                        <td
                          key={k}
                          title={display(c, k)}
                          lang={k === 'term' || k === 'reading' ? 'ja' : undefined}
                        >
                          {k === 'term' && drafts[c.id] ? '• ' : ''}
                          {k==='due'?<span className="card-status" data-state={status(c)}>{display(c,k)}</span>:display(c,k)}
                          {k==='term' && c.level && <small className="jlpt-pill" title={c.levelEstimated?'Dificuldade estimada pela frequência ou pelos kanji':'Referência de estudo JLPT'}>{c.levelEstimated?'≈':''}{c.level}</small>}
                          {k === 'term' && g.length > 1 && <small> ×{g.length}</small>}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!page.length && <p className="empty">{awaitingQueue ? 'Calculando a fila de revisão…' : 'Nenhum cartão encontrado.'}</p>}
          </div>
          <footer>
            <small>
              {rows.length ? start + 1 : 0}–{start + page.length} de {num(rows.length)}
            </small>
            <button
              className="icon"
              aria-label="Cartões anteriores"
              disabled={!start}
              onClick={() => reset(start - size)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon"
              aria-label="Próximos cartões"
              disabled={start + size >= rows.length}
              onClick={() => reset(start + size)}
            >
              <ChevronRight />
            </button>
          </footer>
        </section>
        {right && card && !expandedEditor && <BrowserDivider side="editor"/>}
        {right && card && (
          <form
            className={'browser-editor'+(expandedEditor?' expanded':'')}
            onSubmit={(e) => {
              e.preventDefault()
              apply(
                () => call('edit', { card: card.id, ...editPayload(form) }),
                () => discard(card.id),
              )
            }}
          >
            <header>
              <b><PencilLine/> Editar cartão</b>
              <small>{mastery(card)}</small>
              <button className="icon" type="button" title={expandedEditor?'Recolher editor':'Ampliar editor'} onClick={()=>enlarge(!expandedEditor)}>{expandedEditor?<Minimize2/>:<Maximize2/>}</button>
              <button
                type="button"
                className="icon"
                title="Ações do cartão"
                onClick={(e) => openMenu(e, operations([card.id]))}
              >
                <Ellipsis />
              </button>
            </header>
            <div key={card.id} className="browser-fields">
              {active.length > 1 && (
                <button type="button" className="textbtn" onClick={() => view(active)}>
                  Ver os {active.length} cartões deste termo
                </button>
              )}
              <CardFields key={card.id+revision} db={db} card={card} form={form} change={v=>{
                const initial=fields(card)
                const clean=!v.exampleEdits.length && Object.entries(initial).every(([key,value])=>
                  key==='exampleEdits'||v[key as keyof typeof v]===value)
                edit(previous=>{
                  const changed={...previous}
                  if(clean)delete changed[card.id]
                  else changed[card.id]=v
                  return changed
                })
              }}/>
            </div>
            <footer>
              {drafts[card.id]&&<small className="example-pending">Alterações pendentes</small>}
              <button
                className="textbtn"
                type="button"
                disabled={!drafts[card.id]}
                onClick={() => discard(card.id)}
              >
                Desfazer
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  !drafts[card.id] ||
                  !form.deck.trim() ||
                  !form.term.trim() ||
                  form.exampleEdits.some(v=>v.offset16<0) ||
                  !form.definition.trim()
                }
              >
                <Check />
                Salvar
              </button>
            </footer>
          </form>
        )}
      </div>
      {health&&<FullHistory db={db} cards={selected.length?selected:list} close={()=>openHealth(false)}>{complete =>
        <CareReport api={{...api,db:complete}} cards={selected.length?selected:list} close={()=>openHealth(false)}
        undo={undoCare} remember={rememberCare} open={c=>{
          openHealth(false)
          const i=rows.findIndex(g=>g.some(x=>x.id===c.id))
          if(i>=0&&rows[i][0].id===c.id){move(Math.floor(i/size)*size);choose(c.id);toggle(true)}
          else view([c])
        }}/> }</FullHistory>}
      {targets && <AudioBatch api={api} cards={targets} close={()=>audio(undefined)}/>}
      {preview && (
        <CardExplorer
          api={{...api,db:previewDb}}
          entry={{ card: {...preview[0],...drafts[preview[0].id]} }}
          grouped={grouped}
          selection={preview.map(c=>({...c,...drafts[c.id]}))}
          close={() => view(undefined)}
        />
      )}
      {batch && (
        <Modal title={actions[batch.op]} close={() => act(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              apply(
                () => call('cardBatch', { ...batch, value }),
                () => {
                  act(undefined)
                  select(new Set())
                  if (batch.op === 'move')
                    edit((old) =>
                      Object.fromEntries(
                        Object.entries(old).map(([id, d]) => [
                          id,
                          batch.ids.includes(id) ? { ...d, deck: value } : d,
                        ]),
                      ),
                    )
                },
              )
            }}
          >
            <p>
              {num(batch.ids.length)}{' '}
              {batch.ids.length === 1 ? 'cartão selecionado' : 'cartões selecionados'}
            </p>
            {batch.op === 'reset' && (
              <p>
                O histórico de respostas e as estatísticas destes cartões serão apagados. Eles voltarão a
                ser novos. O conteúdo, os exemplos e a suspensão serão mantidos. Esta ação não pode ser
                desfeita.
              </p>
            )}
            {!['suspend', 'resume', 'reset'].includes(batch.op) && (
              <input
                required
                pattern=".*\S.*"
                aria-label={batch.op === 'move' ? 'Baralho' : 'Etiqueta'}
                list={batch.op === 'move' ? 'browser-decks' : undefined}
                value={value}
                onChange={(e) => write(e.target.value)}
              />
            )}
            <footer>
              <button type="button" className="secondary" onClick={() => act(undefined)}>
                Cancelar
              </button>
              <button className="primary" disabled={busy}>
                {batch.op === 'reset' ? 'Zerar aprendizado' : 'Aplicar'}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </section>
  )
}
