import { useState, useRef, useEffect, useMemo } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronRight,
  ChevronLeft,
  Clock3,
  Flame,
  Layers3,
  CheckCheck,
  Play,
  SlidersHorizontal,
  Sparkles,
  ArrowRight,
  Headphones,
  FolderSync,
  Plus,
  FileStack,
  BookOpenCheck,
} from 'lucide-react'
import { usePreference } from './preferences'
import {
  defaultMetrics,
  indicators,
  shiftItem,
  dashboardLists,
  reviewTotals,
  type Indicator,
} from './navigation'
import { type Services, Modal, iconOf } from './ui'
import { type Work, num } from './core'
import { activity, setting } from './jlpt'
import { Goals } from './StudyPath'
import { Artwork } from './Artwork'
import { partOf } from './series'
import { titleOf, type Go } from './Shelves'

function duration(minutes: number) {
  if (minutes < 60) return minutes + ' min'
  return Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + (minutes % 60) + ' min' : '')
}

type Actions = { api: Services; go: Go; open: (w: Work) => void; stage: (w: Work) => void }
function Summary({ api, go, now }: Pick<Actions, 'api' | 'go'> & { now: number }) {
  const { db } = api
  const [metrics, update] = usePreference<Indicator[]>(db, 'metrics', defaultMetrics)
  const [custom, set] = useState(false),
    [goal, edit] = useState(false)
  const { today, streak, week } = useMemo(() => activity(db), [db, new Date(now).toDateString()])
  const { due, fresh } = useMemo(() => db.homeTotals ?? reviewTotals(db, now), [db, now])
  const minutes = Number(setting(db, 'minutes', '30')) || 30
  const max = Math.max(1, ...week.map((d) => d.minutes))
  const items = [...metrics, ...indicators.filter((m) => !metrics.includes(m))]
  const meta = [
    [<Clock3 />, today.minutes + ' / ' + minutes + ' min', () => edit(true)],
    [<Flame />, streak + (streak === 1 ? ' dia' : ' dias'), () => go('Progresso')],
    [<Layers3 />, due ? num(due) + ' pendente' + (due === 1 ? '' : 's') : 'Em dia', () => go('Revisão')],
    [null, duration(week.reduce((s, d) => s + d.minutes, 0)), () => go('Progresso')],
    [<CheckCheck />, num(today.answers), () => go('Progresso')],
    [<Sparkles />, num(fresh), () => go('Cartões', 'new-only')],
  ] as const
  return (
    <>
      <section className="summary-strip" aria-label="Atividade de hoje">
        <div className="today-top">
          <h2>Seu dia</h2>
          <button
            className="icon"
            aria-label="Personalizar atividade"
            title="Personalizar atividade"
            onClick={() => set(true)}
          >
            <SlidersHorizontal />
          </button>
        </div>
        {metrics.map((m) => {
          const i = indicators.indexOf(m)
          if (i < 0) return null
          const [icon, value, run] = meta[i]
          return (
            <button className="summary-unit" key={m} onClick={run}>
              {i === 3 ? (
                <span className="summary-bars" aria-hidden>
                  {week.map((d, j) => (
                    <i
                      key={j}
                      title={d.minutes + ' min'}
                      style={{ height: Math.max(9, (d.minutes / max) * 100) + '%' }}
                    />
                  ))}
                </span>
              ) : (
                <span
                  className={'metric-icon metric-' + i}
                  style={
                    i === 0
                      ? {
                          background:
                            'conic-gradient(var(--accent) ' +
                            Math.min(100, (today.minutes / minutes) * 100) +
                            '%,var(--line) 0)',
                        }
                      : {}
                  }
                >
                  {icon}
                </span>
              )}
              <span>
                <small>{m}</small>
                <b>{value}</b>
              </span>
            </button>
          )
        })}
        {!metrics.length && (
          <button className="secondary" onClick={() => set(true)}>
            Escolher indicadores
          </button>
        )}
        {metrics.includes('Meta de imersão') && (
          <div className="today-goal">
            <progress aria-label="Meta de hoje" max={minutes} value={Math.min(minutes, today.minutes)} />
            <small>
              {today.minutes >= minutes
                ? 'Meta de hoje concluída'
                : minutes - today.minutes + ' min para completar a meta'}
            </small>
          </div>
        )}
      </section>
      {custom && (
        <Modal title="Atividade no Início" close={() => set(false)}>
          <div className="metric-edit">
            {items.map((m) => {
              const i = metrics.indexOf(m)
              return (
                <div className="line" key={m}>
                  <label className="line grow">
                    <input
                      type="checkbox"
                      checked={i >= 0}
                      onChange={() => update(i < 0 ? [...metrics, m] : metrics.filter((x) => x !== m))}
                    />
                    {m}
                  </label>
                  {i >= 0 && (
                    <>
                      <button
                        className="icon"
                        aria-label={'Subir ' + m}
                        disabled={!i}
                        onClick={() => update(shiftItem(metrics, i, -1))}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        className="icon"
                        aria-label={'Descer ' + m}
                        disabled={i === metrics.length - 1}
                        onClick={() => update(shiftItem(metrics, i, 1))}
                      >
                        <ArrowDown />
                      </button>
                    </>
                  )}
                </div>
              )
            })}
          </div>
          <div className="line spread">
            <button className="textbtn" onClick={() => update(defaultMetrics)}>
              Restaurar padrão
            </button>
            <button className="primary" onClick={() => set(false)}>
              Concluir
            </button>
          </div>
        </Modal>
      )}
      {goal && <Goals api={api} close={() => edit(false)} />}
    </>
  )
}

type Row = ReturnType<typeof dashboardLists>['recent'][number]
type HomeActions = Omit<Actions, 'api'> & { add: (value: true | 'batch') => void }

function ResumeCard({
  row,
  layout,
  open,
  stage,
  go,
}: Pick<HomeActions, 'open' | 'stage' | 'go'> & {
  row: Row
  layout: 'featured' | 'resume' | 'recent'
}) {
  const { current, series, newest, update } = row
  const work = current ?? (newest.importBatch ? series.resume : newest)
  const Icon = iconOf(work.kind)
  const name = series.items.length > 1 ? series.title : titleOf(work)
  const cover =
    work.cover || work.autoCover ? work : (series.items.find((x) => x.cover || x.autoCover) ?? work)
  const part = partOf(work)
  const missing = !!work.path && work.fileOnline === 0
  const featured = layout === 'featured'
  const position = [part.number != null ? part.label : null, work.progress || work.status]
    .filter(Boolean)
    .join(' · ')
  const detail = () => open(work)
  const action = missing
    ? 'Reconectar arquivo'
    : current
      ? featured
        ? 'Continuar'
        : 'Retomar'
      : 'Começar'
  const poster = (
    <button
      className="n-poster"
      data-origin={'poster-' + work.id}
      onClick={detail}
      aria-label={'Abrir ficha de ' + name + ' · ' + work.kind}
    >
      <Artwork work={cover} />
    </button>
  )
  const badge = (
    <span className="n-work-type">
      <Icon aria-hidden />
      {work.kind}
      {(work.linkedAudio || !!work.narrated) && <Headphones aria-label="Com narração" />}
    </span>
  )
  if (layout === 'recent')
    return (
      <article className="n-arrival" data-work-id={work.id}>
        {poster}
        <button className="n-work-link" data-origin={work.id} onClick={detail} title={name} lang="ja">
          {name}
        </button>
        <div>
          {badge}
          <small>{missing ? 'Indisponível' : part.number != null ? part.label : ''}</small>
        </div>
      </article>
    )
  return (
    <article className={'n-resume n-resume--' + layout} data-work-id={work.id}>
      {featured && (
        <div className="n-backdrop" aria-hidden>
          <Artwork work={cover} />
        </div>
      )}
      {poster}
      <div className="n-resume-info">
        <div className="n-type-line">
          {badge}
          {update && <span>Nova parte disponível</span>}
        </div>
        {featured ? (
          <h2 title={name} lang="ja">
            {name}
          </h2>
        ) : (
          <button className="n-work-link" data-origin={work.id} onClick={detail} title={name} lang="ja">
            {name}
          </button>
        )}
        <p>{position}</p>
        {missing ? (
          <small className="n-file-status" title={work.path}>
            Arquivo indisponível
          </small>
        ) : (
          work.processingState === 'running' && (
            <button className="textbtn" onClick={() => go('Biblioteca', 'tarefas')}>
              Em processamento · Ver fila
            </button>
          )
        )}
        <div className="n-resume-actions">
          {!!work.path && (
            <button
              className={featured ? 'primary' : 'n-play'}
              data-origin={'play' + work.id}
              title={action + ' · ' + name}
              aria-description={name + ' · ' + position}
              onClick={() => stage(work)}
            >
              {missing ? <FolderSync /> : <Play fill="currentColor" />}
              {action}
            </button>
          )}
          {(featured || !work.path) && (
            <button
              className="textbtn"
              data-origin={featured ? work.id : 'detail-' + work.id}
              onClick={detail}
            >
              Ver obra <ChevronRight />
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

function Rail({
  rows,
  title,
  recent = false,
  ...actions
}: Pick<HomeActions, 'go' | 'open' | 'stage'> & {
  rows: Row[]
  title: string
  recent?: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  useEffect(() => {
    const el = list.current
    if (!el) return
    const measure = () =>
      setEdges({ left: el.scrollLeft > 1, right: el.scrollWidth - el.clientWidth - el.scrollLeft > 1 })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    el.addEventListener('scroll', measure)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [rows.length])
  if (!rows.length) return null
  const scroll = (step: number) => {
    const el = list.current
    if (el)
      el.scrollBy({
        left: step * el.clientWidth * 0.92,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }
  return (
    <section className="n-home-rail" aria-label={title}>
      <div className="n-rail-heading">
        <h2>{title}</h2>
        {recent && (
          <button className="textbtn" onClick={() => actions.go('Biblioteca')}>
            Ver biblioteca <ArrowRight />
          </button>
        )}
        {(edges.left || edges.right) && (
          <div className="n-arrows">
            <button
              className="icon"
              disabled={!edges.left}
              aria-label={'Voltar em ' + title}
              onClick={() => scroll(-1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon"
              disabled={!edges.right}
              aria-label={'Avançar em ' + title}
              onClick={() => scroll(1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      <div className={'n-rail-content' + (recent ? ' n-arrivals' : '')} ref={list}>
        {rows.map((row) => (
          <ResumeCard
            key={row.series.key}
            layout={recent ? 'recent' : 'resume'}
            row={row}
            {...actions}
          />
        ))}
      </div>
    </section>
  )
}

function FirstVisit({ go, add, empty }: Pick<HomeActions, 'go' | 'add'> & { empty: boolean }) {
  return (
    <section className="n-welcome">
      <div className="n-intro-icon">
        <BookOpen />
      </div>
      <h2>{empty ? 'Comece sua biblioteca' : 'Escolha a próxima obra'}</h2>
      <p>
        {empty
          ? 'Abra um mangá, livro, vídeo ou áudio do computador.'
          : 'Suas obras continuam na biblioteca. Escolha uma para retomar a imersão.'}
      </p>
      <div className="n-start-actions">
        {empty ? (
          <button className="primary" onClick={() => add(true)}>
            <Plus />
            Adicionar obra
          </button>
        ) : (
          <button className="primary" onClick={() => go('Biblioteca')}>
            Ver biblioteca <ArrowRight />
          </button>
        )}
        <button className="textbtn" onClick={() => go('Cartões', 'anki')}>
          <FileStack />
          Importar do Anki
        </button>
        <button className="textbtn" onClick={() => go('Dicionários')}>
          <BookOpenCheck />
          Dicionários
        </button>
      </div>
    </section>
  )
}

export function Home({ api, now, add, ...actions }: Actions & { now: number; add: HomeActions['add'] }) {
  const { ongoing, recent } = useMemo(
    () => dashboardLists(api.db),
    [api.db.works, api.db.sessions, api.db.settings],
  )
  const first = ongoing[0] ?? recent[0]
  const rest = ongoing.slice(1)
  const added = recent.slice(ongoing.length ? 0 : 1)
  const drafts = api.db.drafts ?? 0
  return (
    <div className="study-home n-home">
      <div className="home-today">
        {first ? (
          <ResumeCard row={first} layout="featured" {...actions} />
        ) : (
          <FirstVisit empty={!api.db.works.length} go={actions.go} add={add} />
        )}
        <Summary api={api} go={actions.go} now={now} />
      </div>
      {drafts > 0 && (
        <button className="n-pending" onClick={() => add('batch')}>
          <FileStack />
          <span>{drafts === 1 ? 'Uma importação pendente' : drafts + ' importações pendentes'}</span>
          Retomar lote
          <ChevronRight />
        </button>
      )}
      {first && !added.length && (
        <button className="textbtn n-library-link" onClick={() => actions.go('Biblioteca')}>
          Ver biblioteca <ArrowRight />
        </button>
      )}
      <Rail title="Em andamento" rows={rest} {...actions} />
      <Rail title="Adicionadas recentemente" recent rows={added} {...actions} />
    </div>
  )
}
