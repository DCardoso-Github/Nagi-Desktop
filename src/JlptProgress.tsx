import { TopicArticle, ExampleText } from './TopicArticle'
import { Pace, StudyTrend } from './StudyDashboard'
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
import { areas, course, levels, setting, states, type Area, type Syllabus, type Topic } from './jlpt'
import { Listen, Modal, type Services } from './ui'
import { eligible } from './reviewQueue'

const status = (t: Topic) => (t.status === states[2] ? 3 : t.status === states[1] ? 2 : t.cards ? 1 : 0)
const statusNames = ['Faltam', 'No baralho', 'Aprendendo', 'Dominados']
const legends = ['Sem cartão', 'No baralho', 'Aprendendo', 'Dominado']
const icons = [BookMarked, Languages, Grid3X3]
const percent = (n: number, total: number) =>
  total ? ((100 * n) / total).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—'
const norm = (v: string) =>
  v
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
function StudyStats({ db }: { db: Data }) {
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

export function JlptProgress({ api }: { api: Services }) {
  const { db } = api
  const [index, setIndex] = useState<Syllabus>()
  const [error, fail] = useState('')
  const [area, choose] = useState<Area>('Vocabulário')
  const [level, select] = useState(() =>
    levels.includes(setting(db, 'jlpt.target')) ? setting(db, 'jlpt.target') : 'N1',
  )
  const [filter, by] = useState(-1)
  const [q, search] = useState('')
  const [sorted, sort] = useState('source')
  const [page, turn] = useState(0)
  const saved = setting(db, 'jlpt.saved', '[]')
  const pinned = useMemo(() => {
    try {
      const values: unknown = JSON.parse(saved)
      if (Array.isArray(values)) return new Set<string>(values.filter((v) => typeof v === 'string'))
    } catch {}
    return new Set<string>()
  }, [saved])
  const [favorites, prioritize] = useState(false)
  const [key, open] = useState('')
  const [related, link] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    let alive = true
    void call<Syllabus>('jlpt')
      .then((data) => {
        if (alive) setIndex(data)
      })
      .catch((e) => {
        if (alive) fail(notifyError(e))
      })
    return () => {
      alive = false
    }
  }, [])
  const topics = useMemo(() => (index ? course(db, index) : []), [db, index])
  const groups = useMemo(
    () =>
      levels.map((n) => {
        const items = topics.filter((t) => t.level === n && t.area === area)
        const counts = statusNames.map((_, i) => items.filter((t) => status(t) === i).length)
        return { n, items, counts }
      }),
    [topics, area],
  )
  const { items, counts } = groups.find((g) => g.n === level)!
  const priority = useMemo(() => topics.filter((t) => pinned.has(t.key)), [topics, pinned])
  const sample = useMemo(
    () => (favorites ? priority.filter((t) => t.area === area) : items),
    [favorites, priority, area, items],
  )
  const corpus = useMemo(() => db.examples.map((e) => e.sentence).join('\n'), [db])
  const sightings = useMemo(() => {
    const found = new Set<string>()
    if (area === 'Gramática')
      for (const t of sample) {
        const phrase = t.term.replace(/[〜～~…]/gu, '').trim()
        if (phrase.length >= 2 && corpus.includes(phrase)) found.add(t.key)
      }
    return found
  }, [corpus, area, sample])
  const query = norm(q)
  const results = useMemo(
    () =>
      sample.filter(
        (t) =>
          (filter === -1 || (filter === 4 ? sightings.has(t.key) : status(t) === filter)) &&
          (!query ||
            norm([t.term, t.reading, t.meaning, t.example, ...(t.related || [])].join(' ')).includes(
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
  const active = related ? (topics.find((t) => t.key === related) ?? selected) : selected
  const position = selected ? list.indexOf(selected) : -1
  const pages = Math.ceil(list.length / size)
  function visit(i: number) {
    if (!list[i]) return
    open(list[i].key)
    link('')
    turn(Math.floor(i / size))
  }
  function follow(word: string) {
    const found = topics.find((t) => t.area === 'Vocabulário' && t.term === word)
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
  if (!index)
    return <section className="panel">{error || 'Cruzando os cartões com as listas do JLPT…'}</section>
  const dateKey = 'jlpt.deadline.' + level
  return (
    <div className="jlpt-dash stack">
      <section className="jlpt-overview panel">
        <div className="study-goal">
          <header>
            <h3>
              <GraduationCap /> Preparação para o JLPT
            </h3>
            <button
              className="textbtn"
              disabled={busy || level === target}
              onClick={() => void persist('jlpt.target', level)}
            >
              <Target />
              {target === level ? 'Minha meta' : 'Definir como meta'}
            </button>
          </header>
          <div className="study-big">
            <strong>{level}</strong>
            <div>
              <b>
                {num(counts[3])} de {num(items.length)}
              </b>
              <small>{area} · domínio estimado</small>
            </div>
            <span>{percent(counts[3], items.length)}</span>
          </div>
          <div className="study-areas">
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
          </div>
          <div className="study-counts">
            {statusNames.map((name, i) => (
              <button
                key={name}
                aria-pressed={filter === i}
                data-step={i}
                onClick={() => {
                  prioritize(false)
                  by(i === filter ? -1 : i)
                  reset()
                }}
              >
                <small>
                  <i />
                  {name}
                </small>
                <b>{num(counts[i])}</b>
              </button>
            ))}
          </div>
          <Pace
            key={level}
            count={counts[0]}
            area={area}
            level={level}
            date={setting(db, dateKey)}
            save={(date) => void persist(dateKey, date)}
            focus={() => {
              prioritize(false)
              search('')
              by(0)
              reset()
              document.querySelector('.study-explorer')?.scrollIntoView({ block: 'start' })
            }}
          />
        </div>
        <div className="study-levels">
          <header>
            <h3>
              <Library /> Cobertura por nível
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
      <section className="study-explorer panel" aria-label="Explorar o JLPT">
        <div className="catalog-controls">
          <div className="catalog-areas" role="group" aria-label="Área de estudo">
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
          </div>
          <div className="catalog-level" role="group" aria-label="Nível do JLPT">
            {levels.map((n) => (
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
            {favorites ? 'Prioridades de N5 a N1' : area + ' · ' + level} · {num(list.length)}{' '}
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
              aria-label="Buscar no JLPT"
              value={q}
              placeholder={kanji ? 'Kanji ou palavra' : 'Termo, leitura ou explicação'}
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
            O Nagi usa os níveis dos dicionários e das lições disponíveis.{' '}
            {index.words.length ? '' : 'Sem lista de vocabulário, usamos apenas as lições iniciais. '}A
            cobertura é uma estimativa de estudo, sem equivalência com a nota do exame. O filtro de
            gramática procura sequências literais de pelo menos dois caracteres nos exemplos. Uma
            ocorrência pode ter outro sentido e não concede domínio.
          </p>
          <p>
            O melhor cartão do termo e leitura conta uma vez. Domínio automático exige 3 revisões,
            estabilidade de 21 dias e revisão em dia. A marcação manual tem prioridade. O nível do kanji
            vem da palavra mais básica. Duas palavras distintas dominadas indicam domínio estimado do
            kanji.
          </p>
        </details>
      </section>
      <StudyTrend db={db} />
      <StudyStats db={db} />
    </div>
  )
}
