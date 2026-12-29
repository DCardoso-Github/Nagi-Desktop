import { TopicArticle, ExampleText } from './TopicArticle'
import { Pace } from './StudyDashboard'
import { progressPanel } from './plannerPanels'
import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookMarked,
  CalendarRange,
  CheckCheck,
  ChevronRight,
  CircleHelp,
  BookOpenText,
  MessageSquareText,
  GraduationCap,
  Grid3X3,
  Languages,
  Library,
  Search,
  Target,
  TrendingUp,
} from 'lucide-react'
import { call, num, notifyError, type Data } from './core'
import { areas, wordKnowledge, course, gradeNames, gradeLabel, searchForm, levels, setting, states, type Area, type Syllabus, type Topic } from './jlpt'
import { Listen, Modal, type Services } from './ui'
import { eligible } from './reviewQueue'
import { grammarSightings } from './language'

const status = (t: Topic) => (t.status === states[2] ? 3 : t.status === states[1] ? 2 : t.cards ? 1 : 0)
const statusNames = ['Faltam', 'No baralho', 'Aprendendo', 'Dominados']
const legends = ['Sem cartão', 'No baralho', 'Aprendendo', 'Dominado']
const icons = [BookMarked, Languages, Grid3X3]
const percent = (n: number, total: number) =>
  total ? ((100 * n) / total).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—'
const norm = (v:string) => searchForm(v).toLowerCase()
export function StudyStats({ db }: { db: Data }) {
  const [period, range] = useState(30)
  const now = new Date()
  const midnight = (i: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + i).getTime()
  const from = midnight(1 - period)
  const reviews = db.reviews.filter((r) => r.stamp >= from && r.stamp <= now.getTime())
  const correct = reviews.filter((r) => r.grade > 1).length
  const due = db.cards.filter((c) => c.reps && !c.suspended)
  const future = Array.from({ length: 7 }, (_, i) => ({
    label: i ? new Date(midnight(i)).toLocaleDateString('pt-BR', { weekday: 'short' }) : 'Hoje',
    count: 0,
    end: midnight(i + 1),
  }))
  for (const c of due) {
    const i = future.findIndex((d) => d.end > c.due)
    if (i >= 0) future[i].count++
  }
  const max = Math.max(1, ...future.map((d) => d.count))
  const weak = new Map<string, number>()
  for (const r of reviews) if (r.grade === 1) weak.set(r.card, (weak.get(r.card) || 0) + 1)
  const trouble = due
    .filter((c) => weak.has(c.id))
    .sort((a, b) => weak.get(b.id)! - weak.get(a.id)!)
    .slice(0, 8)
  return (
    <div className="study-metrics">
      <section className="panel">
        <header>
          <h3>
            <TrendingUp /> Respostas
          </h3>
          <select
            aria-label="Período das respostas"
            value={period}
            onChange={(e) => range(+e.target.value)}
          >
            {[7, 30, 90, 365].map((v) => (
              <option key={v} value={v}>
                {v} dias
              </option>
            ))}
          </select>
        </header>
        <div className="study-score">
          <strong>{percent(correct, reviews.length)}</strong>
          <small>
            {num(correct)} acertos em {num(reviews.length)} respostas
          </small>
        </div>
        <div className="grade-counts">
          {['Errei', 'Difícil', 'Bom', 'Fácil'].map((g, i) => (
            <div key={g}>
              <small>{g}</small>
              <b>{num(reviews.filter((r) => r.grade === i + 1).length)}</b>
            </div>
          ))}
        </div>
        {trouble.length > 0 && (
          <div className="struggle">
            <small>Mais erros</small>
            {trouble.map((c) => (
              <b key={c.id} title={c.reading}>
                {c.term} ×{weak.get(c.id)}
              </b>
            ))}
          </div>
        )}
      </section>
      <section className="panel">
        <header>
          <h3>
            <CalendarRange /> Próximos 7 dias
          </h3>
          <small>
            {num(due.filter((c) => eligible(c, db.instant, now.getTime())).length)} para revisar agora
          </small>
        </header>
        <div className="forecast">
          {future.map((d, i) => (
            <div key={i}>
              <b>{num(d.count)}</b>
              <i style={{ height: (d.count / max) * 55 + 3 + 'px' }} />
              <small>{d.label}</small>
            </div>
          ))}
        </div>
        <small>Previsão do FSRS com atrasados em hoje. A fila pode mudar com o Instant.</small>
      </section>
    </div>
  )
}

type ProgressView = {
  area:Area; level:string; filter:number; q:string; sorted:string; page:number; favorites:boolean; browsing:boolean
}
// Per window, never write search terms to the collection.
const views = new Map<boolean,ProgressView>()

export function JlptProgress({ api, joyo=false, lookup }: { api: Services; joyo?:boolean; lookup:(term:string)=>void }) {
  const { db } = api
  const [index, setIndex] = useState<Syllabus>()
  const bands = joyo ? gradeNames : levels
  const previous=views.get(joyo)
  const [area, choose] = useState<Area>(previous?.area ?? (joyo ? 'Kanji' : 'Vocabulário'))
  const [level, select] = useState(() =>
    previous?.level ?? (joyo ? 'Todos' : levels.includes(setting(db, 'jlpt.target')) ? setting(db, 'jlpt.target') : 'N1'),
  )
  const [filter, by] = useState(previous?.filter ?? -1)
  const [q, search] = useState(previous?.q ?? '')
  const [sorted, sort] = useState(previous?.sorted ?? 'source')
  const [page, turn] = useState(previous?.page ?? 0)
  const [browsing,browse] = useState(previous?.browsing ?? false)
  const saved = setting(db, 'jlpt.saved', '[]')
  const pinned = useMemo(() => {
    try {
      const values: unknown = JSON.parse(saved)
      if (Array.isArray(values)) return new Set<string>(values.filter((v) => typeof v === 'string'))
    } catch {}
    return new Set<string>()
  }, [saved])
  const [favorites, prioritize] = useState(previous?.favorites ?? false)
  useEffect(()=>{
    views.set(joyo,{area,level,filter,q,sorted,page,favorites,browsing})
  },[joyo,area,level,filter,q,sorted,page,favorites,browsing])
  const [key, open] = useState('')
  const [related, link] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    if (joyo) return
    let alive = true
    void call<Syllabus>('jlpt')
      .then((data) => {
        if (alive) setIndex(data)
      })
      .catch(() => { /* The bundled reference works offline without a dictionary DB. */ })
    return () => {
      alive = false
    }
  }, [joyo])
  const catalog = useMemo(() => course(db, index), [db, index])
  const topics = useMemo(() => joyo ? catalog.filter(t=>t.grade) : catalog, [catalog,joyo])
  const groups = useMemo(
    () =>
      bands.map((n) => {
        const items = topics.filter((t) => t.area === area && (joyo ? n === 'Todos' || gradeLabel(t.grade) === n : t.level === n))
        const counts = statusNames.map((_, i) => items.filter((t) => status(t) === i).length)
        return { n, items, counts }
      }),
    [topics, area, bands, joyo],
  )
  const [analyzing,analyze]=useState(false)
  const [report,setReport]=useState<HTMLDivElement|null>(null)
  useEffect(()=>{
    if(report)progressPanel(report,{
      lookup:term=>{analyze(false);lookup(term)},selected:level,groups:groups.map(g=>({name:g.n,items:g.items})),
      visit:t=>{analyze(false);openList();sort('source');open(t.key);turn(Math.floor(items.indexOf(t)/size))},
      data:()=>({
        cards:db.cards,examples:db.examples,reviews:db.reviews,reference:catalog,
        lex:wordKnowledge(db),rank:status,grammar:grammarSightings(catalog.filter(t=>t.area==='Gramática'),db.examples)
      })
    })
  },[groups,level,db,catalog,report])
  const { items, counts } = groups.find((g) => g.n === level)!
  const priority = useMemo(() => topics.filter((t) => pinned.has(t.key)), [topics, pinned])
  const sample = useMemo(
    () => (favorites ? priority.filter((t) => t.area === area) : items),
    [favorites, priority, area, items],
  )
  const sightings = useMemo(
    () => area === 'Gramática' ? grammarSightings(sample,db.examples) : new Set<string>(),
    [db.examples,area,sample],
  )
  const query = norm(q)
  const results = useMemo(
    () =>
      sample.filter(
        (t) =>
          (filter === -1 || (filter === 4 ? sightings.has(t.key) : status(t) === filter)) &&
          (!query ||
            norm([t.term, t.reading, t.on, t.kun, t.meaning, t.example, ...(t.related || [])].join(' ')).includes(
              query,
            )),
      ),
    [sample, query, filter, sightings],
  )
  const kanji = area === 'Kanji'
  const list = useMemo(() => {
    if (sorted === 'source') return results
    if (sorted === 'status') return [...results].sort((a, b) => status(a) - status(b))
    const collator = new Intl.Collator('ja', { numeric: true })
    return [...results].sort((a, b) => collator.compare(a.reading || a.term, b.reading || b.term))
  }, [results, sorted])
  const size = kanji ? 72 : 18
  const current = Math.min(page, Math.max(0, Math.ceil(list.length / size) - 1))
  const visible = list.slice(current * size, (current + 1) * size)
  // Looking up a related word should not replace the user's list, filters or page.
  const selected = key ? topics.find((t) => t.key === key) : undefined
  const active = related ? (catalog.find((t) => t.key === related) ?? selected) : selected
  const position = selected ? list.indexOf(selected) : -1
  const pages = Math.ceil(list.length / size)
  function visit(i: number) {
    if (!list[i]) return
    open(list[i].key)
    link('')
    turn(Math.floor(i / size))
  }
  function follow(word: string) {
    const found = catalog.find((t) => t.area === 'Vocabulário' && t.term === word)
    if (found) link(found.key)
  }
  const examples = useMemo(() => {
    const phrase = active?.term.replace(/[〜～~…]/gu, '').trim()
    return phrase ? db.examples.filter((e) => e.sentence.includes(phrase)) : []
  }, [active, db])
  function reset() {
    turn(0)
    open('')
    link('')
  }
  function clear() {
    reset()
    by(-1)
    search('')
  }
  async function persist(key: string, value: string) {
    wait(true)
    try {
      await call('setting', { key, value })
      await api.refresh()
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      wait(false)
    }
  }
  const target = setting(db, 'jlpt.target', 'N1')
  const dateKey = 'jlpt.deadline.' + level
  const nextItems = useMemo(() => items.filter(t => status(t)<3)
    .sort((a,b)=>Number(pinned.has(b.key))-Number(pinned.has(a.key)) || status(b)-status(a))
    .slice(0,5),[items,pinned])
  function openList(stage=-1){
    prioritize(false)
    clear()
    by(stage)
    browse(true)
  }
  return (
    <div className={'jlpt-dash ng-study stack' + (joyo?' joyo-dash':'')}>
      {browsing && <div className="progress-back">
        <button className="secondary" onClick={()=>browse(false)}><ArrowLeft/> Voltar ao plano</button>
        <strong>{area} · {favorites?'Prioridades':level}</strong>
      </div>}
      <section className="jlpt-overview learning-plan" hidden={browsing}>
        <div className="study-goal">
          <header>
            <h3>
              {joyo ? <><Languages /> Jōyō Kanji</> : <><GraduationCap /> Preparação para o JLPT</>}
            </h3>
            {joyo ? <small lang="ja">常用漢字表</small> : <button
              className="textbtn"
              disabled={busy || level === target}
              onClick={() => void persist('jlpt.target', level)}
            >
              <Target />
              {target === level ? 'Minha meta' : 'Definir como meta'}
            </button>}
          </header>
          <div className="plan-target">
            <div className="goal-orbit" style={{background:'conic-gradient(#97f2db '+(100*counts[3]/Math.max(1,items.length))+'%,#ffffff27 0)'}}>
              <strong>{joyo?'常用':level}</strong>
            </div>
            <div>
              <small>{joyo?level:area} · domínio estimado</small>
              <b>{percent(counts[3],items.length)}</b>
              <span>{num(counts[3])} de {num(items.length)} itens</span>
            </div>
            <button onClick={()=>openList()}>Explorar lista <ArrowRight/></button>
          </div>
          {joyo ? <div className="joyo-summary">
            <span><b>{num(groups[0].counts[3])} / {num(topics.length)}</b> no total</span>
            <span><b>{num(groups.slice(1,7).reduce((acc,g)=>acc+g.counts[3],0))} / {num(topics.length-groups[7].items.length)}</b> do 1º ao 6º ano</span>
          </div> : <div className="study-areas">
            {areas.map((a, i) => {
              const Icon = icons[i]
              return (
                <button
                  key={a}
                  aria-pressed={a === area}
                  onClick={() => {
                    choose(a)
                    clear()
                  }}
                >
                  <Icon />
                  {a}
                  <small>{num(topics.filter((t) => t.level === level && t.area === a).length)}</small>
                </button>
              )
            })}
          </div>}
          <div className="study-counts">
            {statusNames.map((name, i) => (
              <button
                key={name}
                aria-pressed={filter === i}
                data-step={i}
                onClick={() => openList(i)}
              >
                <small>
                  <i />
                  {name}
                </small>
                <b>{num(counts[i])}</b>
              </button>
            ))}
          </div>
          {joyo ? <small className="joyo-note">Selecione um ano escolar ou explore a lista completa. As marcações de cada kanji valem também para o JLPT.</small> : <Pace
            key={level}
            count={counts[0]}
            area={area}
            level={level}
            date={setting(db, dateKey)}
            save={(date) => void persist(dateKey, date)}
            focus={() => openList(0)}
          />}
        </div>
        <div className="study-levels">
          <header>
            <h3>
              <Library /> {joyo ? 'Cobertura por etapa' : 'Cobertura por nível'}
            </h3>
            <small>Domínio</small>
          </header>
          {groups.map(({ n, counts, items }) => (
            <button
              key={n}
              onClick={() => {
                select(n)
                prioritize(false)
                clear()
              }}
              aria-pressed={n === level}
            >
              <b>
                {n}
                {target === n && <Target />}
              </b>
              <span className="level-track">
                {[3, 2, 1, 0].map((i) => (
                  <i
                    key={i}
                    data-step={i}
                    title={num(counts[i]) + ' · ' + statusNames[i]}
                    style={{ flex: counts[i] }}
                  />
                ))}
              </span>
              <small>
                {num(counts[3])} / {num(items.length)}
              </small>
              <b>{percent(counts[3], items.length)}</b>
              <ChevronRight />
            </button>
          ))}
        </div>
      </section>
      {!browsing && <section className="plan-steps">
        <header>
          <h3><BookOpenText/> Próximos itens</h3>
          <button className="secondary" onClick={()=>analyze(true)}><TrendingUp/> Analisar progresso</button>
          <button className="textbtn" onClick={()=>{clear();prioritize(true);browse(true)}}><Bookmark/> Prioridades · {num(priority.length)}</button>
        </header>
        <div>
          {nextItems.map(t=><button key={t.key} onClick={()=>{openList();sort('source');open(t.key);turn(Math.floor(items.indexOf(t)/size))}}>
            <strong lang="ja">{t.term}</strong>
            <small>{pinned.has(t.key)?'Prioridade · ':''}{legends[status(t)]}</small>
            <ChevronRight/>
          </button>)}
          {!nextItems.length && <small>{items.length?'Etapa concluída. Escolha outra na cobertura.':'Nenhum item nesta etapa.'}</small>}
        </div>
      </section>}
      {analyzing && <Modal wide title={'Progresso em '+area.toLowerCase()+' · '+level} close={()=>analyze(false)}>
        <div className="study-report" ref={setReport}/>
      </Modal>}
      <section hidden={!browsing} className="study-explorer panel" aria-label={joyo?'Explorar Jōyō Kanji':'Explorar o JLPT'}>
        <div className="catalog-controls">
          {joyo ? <h3><Grid3X3/> 常用漢字</h3> : <div className="catalog-areas" role="group" aria-label="Área de estudo">
            {areas.map((a, i) => {
              const Icon = icons[i]
              return (
                <button
                  key={a}
                  aria-pressed={area === a}
                  onClick={() => {
                    choose(a)
                    clear()
                  }}
                >
                  <Icon />
                  {a}
                </button>
              )
            })}
          </div>}
          <div className="catalog-level" role="group" aria-label={joyo?'Etapa escolar':'Nível do JLPT'}>
            {bands.map((n) => (
              <button
                key={n}
                aria-pressed={!favorites && n === level}
                onClick={() => {
                  select(n)
                  prioritize(false)
                  clear()
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="study-bookmarks">
          <button
            aria-pressed={favorites}
            onClick={() => {
              prioritize(!favorites)
              clear()
            }}
          >
            <Bookmark /> Prioridades · {num(priority.length)}
          </button>
          {!!priority.length && (
            <>
              <progress
                aria-label="Domínio das prioridades"
                max={priority.length}
                value={priority.filter((t) => status(t) === 3).length}
              />
              <small>
                {num(priority.filter((t) => status(t) === 3).length)} de {num(priority.length)} em
                domínio
              </small>
            </>
          )}
          <small>
            {favorites ? (joyo ? 'Prioridades de todas as etapas' : 'Prioridades de N5 a N1') : area + ' · ' + level} · {num(list.length)}{' '}
            {list.length === 1 ? 'item' : 'itens'}
          </small>
          {area === 'Gramática' && (
            <button
              aria-pressed={filter === 4}
              onClick={() => {
                by(filter === 4 ? -1 : 4)
                reset()
              }}
            >
              Nos exemplos · {num(sightings.size)}
            </button>
          )}
        </div>
        <header className="catalog-filters">
          <label className="study-query">
            <Search />
            <input
              type="search"
              aria-label={joyo?'Buscar no Jōyō':'Buscar no JLPT'}
              value={q}
              placeholder={kanji ? 'Kanji, leitura ou palavra' : 'Termo, leitura ou explicação'}
              onChange={(e) => {
                search(e.target.value)
                reset()
              }}
            />
          </label>
          <select
            aria-label="Ordem dos itens"
            value={sorted}
            onChange={(e) => {
              sort(e.target.value)
              reset()
            }}
          >
            <option value="source">Ordem da lista</option>
            <option value="kana">{kanji ? 'Ordem japonesa' : 'Por leitura'}</option>
            <option value="status">Menor domínio</option>
          </select>
          <select
            aria-label="Estado de estudo"
            value={filter}
            onChange={(e) => {
              by(+e.target.value)
              reset()
            }}
          >
            <option value={-1}>Todos os estados</option>
            {area === 'Gramática' && <option value={4}>Nos exemplos</option>}
            {statusNames.map((s, i) => (
              <option key={i} value={i}>
                {s}
              </option>
            ))}
          </select>
        </header>
        <div className="study-inspector">
          <div className="catalog-items">
            {pages > 1 && (
              <div className="catalog-pages">
                <small>
                  {num(current * size + 1)}–{num(current * size + visible.length)} de {num(list.length)}
                </small>
                <button
                  className="icon"
                  aria-label="Página anterior"
                  disabled={!current}
                  onClick={() => turn(current - 1)}
                >
                  <ArrowLeft />
                </button>
                <select
                  aria-label="Ir para a página"
                  value={current}
                  onChange={(e) => turn(Number(e.target.value))}
                >
                  {Array.from({ length: pages }, (_, i) => (
                    <option key={i} value={i}>
                      Página {i + 1} de {pages}
                    </option>
                  ))}
                </select>
                <button
                  className="icon"
                  aria-label="Próxima página"
                  disabled={current + 1 >= pages}
                  onClick={() => turn(current + 1)}
                >
                  <ArrowRight />
                </button>
              </div>
            )}
            <div className={kanji ? 'kanji-matrix' : 'topic-cells'}>
              {visible.map((t) => (
                <button
                  lang="ja"
                  key={t.key}
                  title={t.term + ' · ' + legends[status(t)]}
                  data-step={status(t)}
                  aria-haspopup="dialog"
                  aria-expanded={t === selected}
                  data-topic={t.key}
                  onClick={() => open(t.key)}
                >
                  {!kanji && <i />}
                  <b>
                    {t.term}
                    {pinned.has(t.key) && <Bookmark />}
                  </b>
                  {!kanji && t.reading !== t.term && <small>{t.reading}</small>}
                </button>
              ))}
            </div>
            {!list.length && (
              <p>
                Nenhum item neste filtro.{' '}
                <button
                  className="textbtn"
                  onClick={() => {
                    prioritize(false)
                    clear()
                  }}
                >
                  Limpar filtros
                </button>
              </p>
            )}
          </div>
          {active && (
            <Modal
              wide
              title={'Dicionário · ' + active.area}
              heading={
                <span className="dialog-name">
                  <BookOpenText />
                  Dicionário · {active.area}
                </span>
              }
              close={() => {
                open('')
                link('')
                requestAnimationFrame(() => {
                  // A fast return to the search box must not lose focus to the old result.
                  const focused = document.activeElement
                  if (focused && focused !== document.body && !focused.matches('.catalog-items [data-topic]')) return
                  const tile = Array.from(
                    document.querySelectorAll<HTMLElement>('.catalog-items [data-topic]'),
                  ).find((el) => el.dataset.topic === key)
                  tile?.focus({ preventScroll: true })
                  tile?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
                })
              }}
            >
              <div className="topic-popup">
                <div className="topic-heading">
                  <div className="topic-nav">
                    {related && (
                      <button className="textbtn" onClick={() => link('')}>
                        <ArrowLeft />
                        Voltar a {selected?.term}
                      </button>
                    )}
                    <small>
                      <b>{active.level}</b> {legends[status(active)]}
                      {active.cards > 0 &&
                        ' · ' + num(active.cards) + (active.cards === 1 ? ' cartão' : ' cartões')}
                    </small>
                    {!related && position >= 0 && (
                      <>
                        <span>
                          {num(position + 1)} de {num(list.length)}
                        </span>
                        <button
                          className="icon"
                          aria-label="Item anterior"
                          disabled={position <= 0}
                          onClick={() => visit(position - 1)}
                        >
                          <ArrowLeft />
                        </button>
                        <button
                          className="icon"
                          aria-label="Próximo item"
                          disabled={position + 1 >= list.length}
                          onClick={() => visit(position + 1)}
                        >
                          <ArrowRight />
                        </button>
                      </>
                    )}
                  </div>
                  <div className="topic-word" aria-live="polite">
                    <strong lang="ja">{active.term}</strong>
                    {active.reading && active.reading !== active.term && (
                      <span lang="ja">{active.reading}</span>
                    )}
                    {active.area === 'Vocabulário' && (
                      <Listen
                        key={active.key}
                        file=""
                        iconOnly
                        term={active.term}
                        label="pronúncia"
                        phrase={active.reading || active.term}
                        msg={api.msg}
                      />
                    )}
                  </div>
                  {active.source && <small>{active.source}</small>}
                </div>
                <div
                  key={active.key}
                  className="topic-pages"
                  tabIndex={0}
                  role="region"
                  aria-label="Conteúdo do verbete"
                >
                  <TopicArticle topic={active} follow={follow} />
                  {!!examples.length && (
                    <section className="topic-article collection-examples">
                      <h4>
                        <MessageSquareText />
                        Na coleção · {num(examples.length)}{' '}
                        {examples.length === 1 ? 'ocorrência literal' : 'ocorrências literais'}
                      </h4>
                      {examples.slice(0, 3).map((e) => (
                        <ExampleText key={e.id} text={e.sentence} term={active.term} />
                      ))}
                    </section>
                  )}
                </div>
                <div className="topic-actions">
                  <button
                    className="secondary"
                    disabled={busy}
                    aria-pressed={pinned.has(active.key)}
                    onClick={() => {
                      const values = new Set(pinned)
                      if (values.has(active.key)) values.delete(active.key)
                      else values.add(active.key)
                      void persist('jlpt.saved', JSON.stringify([...values]))
                    }}
                  >
                    <Bookmark />
                    {pinned.has(active.key) ? 'Remover das prioridades' : 'Priorizar estudo'}
                  </button>
                  <label>
                    <CheckCheck /> Domínio
                    <select
                      disabled={busy}
                      value={active.manual ? active.status : ''}
                      onChange={(e) => void persist('study:' + active.key, e.target.value)}
                    >
                      <option value="">Automático</option>
                      {states.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </Modal>
          )}
        </div>
        <details>
          <summary>
            <CircleHelp /> Como o Nagi calcula o domínio
          </summary>
          <p>
            O catálogo incorporado é fixo. Os cartões e dicionários só acrescentam evidências de estudo e verbetes.
            A lista por nível é uma referência de preparação. O JLPT não divulga uma lista oficial fechada.
            A cobertura é uma estimativa de estudo, sem equivalência com a nota do exame. O filtro de
            gramática procura sequências literais de pelo menos dois caracteres nos exemplos. Uma
            ocorrência pode ter outro sentido e não concede domínio.
          </p>
          <p>
            O melhor cartão do termo e leitura conta uma vez. Domínio automático exige 3 revisões,
            estabilidade de 21 dias e revisão em dia. A marcação manual tem prioridade. Duas palavras distintas dominadas indicam domínio estimado do
            kanji.
          </p>
          <p>常用漢字表 · Agência de Assuntos Culturais do Japão, 2010. Distribuição escolar do MEXT, 2017.</p>
          <p>Dados adaptados de <a href="https://github.com/evanclan/OpenJLPT" target="_blank" rel="noreferrer">OpenJLPT</a> · Jonathan Waller · JMdict e KANJIDIC2 (EDRDG) · Tatoeba · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.</p>
        </details>
      </section>

    </div>
  )
}
