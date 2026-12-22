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
import { type Work, num, dateLabel } from './core'
import { activity, setting } from './jlpt'
import { Goals } from './StudyPath'
import { Artwork } from './Artwork'
import { collections, partOf } from './series'
import { titleOf, type Go } from './Shelves'

type Actions = { api: Services; go: Go; open: (w: Work) => void; stage: (w: Work) => void }
function Summary({ api, go, now }: Pick<Actions, 'api' | 'go'> & { now: number }) {
  const { db } = api
  const [metrics, update] = usePreference<Indicator[]>(db, 'metrics', defaultMetrics)
  const [custom, set] = useState(false),
    [goal, edit] = useState(false)
  const { today, streak, week } = activity(db)
  const { due, fresh } = useMemo(() => reviewTotals(db, now), [db, now])
  const minutes = Number(setting(db, 'minutes', '30')) || 30
  const max = Math.max(1, ...week.map((d) => d.minutes))
  const items = [...metrics, ...indicators.filter((m) => !metrics.includes(m))]
  const meta = [
    [<Clock3 />, today.minutes + ' / ' + minutes + ' min', () => edit(true)],
    [<Flame />, streak + (streak === 1 ? ' dia' : ' dias'), () => go('Progresso')],
    [<Layers3 />, due ? num(due) + ' pendente' + (due === 1 ? '' : 's') : 'Em dia', () => go('Revisão')],
    [null, week.reduce((s, d) => s + d.minutes, 0) + ' min', () => go('Progresso')],
    [<CheckCheck />, num(today.answers), () => go('Progresso')],
    [<Sparkles />, num(fresh), () => go('Cartões', 'new-only')],
  ] as const
  return (
    <>
      <section className="summary-strip" aria-label="Atividade de hoje">
        {metrics.map((m) => {
          const i = indicators.indexOf(m)
          if (i < 0) return null
          const [icon, value, run] = meta[i]
          return (
            <button className="summary-unit" key={m} onClick={run}>
              {i === 3 ? (
                <span className="summary-bars">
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
        {!metrics.length && <span>Atividade de hoje</span>}
        <button
          className="icon"
          aria-label="Personalizar atividade"
          title="Personalizar atividade"
          onClick={() => set(true)}
        >
          <SlidersHorizontal />
        </button>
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
function Rail({
  rows,
  title,
  go,
  open,
  stage,
  recent = false,
}: Omit<Actions, 'api'> & {
  rows: ReturnType<typeof dashboardLists>['recent']
  title: string
  recent?: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const [overflow, toggle] = useState(false)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const resize = new ResizeObserver(() => toggle(el.scrollWidth > el.clientWidth + 1))
    resize.observe(el)
    return () => resize.disconnect()
  }, [rows.length])
  const scroll = (direction: number) =>
    list.current?.scrollBy({
      left: direction * list.current.clientWidth * 0.88,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  if (!rows.length) return null
  return (
    <section className={'home-rail ' + (recent ? 'added' : 'ongoing')}>
      <div className="line spread">
        <h2>{title}</h2>
        <div className="line">
          {!recent && (
            <button className="textbtn" onClick={() => go('Biblioteca')}>
              Ver biblioteca <ArrowRight />
            </button>
          )}
          {overflow && (
            <div className="rail-controls">
              <button className="icon" aria-label={'Voltar em ' + title} onClick={() => scroll(-1)}>
                <ChevronLeft />
              </button>
              <button className="icon" aria-label={'Avançar em ' + title} onClick={() => scroll(1)}>
                <ChevronRight />
              </button>
            </div>
          )}
        </div>
      </div>
      <div className={'home-track'+(!recent&&rows.length<=3?' resume-grid':'')} ref={list}>
        {rows.map(({ current, newest, series, update }) => {
          const w = current ?? newest
          const Icon = iconOf(w.kind)
          const name = series.items.length > 1 ? series.title : titleOf(w)
          const part = partOf(w)
          const canPlay = w.path
          const detail = () => open(w)
          const direct = !!current && canPlay
          if (!recent && rows.length<=3) return <article key={series.key} data-work-id={w.id}>
            <button className="home-cover" onClick={()=>direct?stage(w):detail()} aria-label={(direct?'Retomar ':'Abrir ')+name}>
              <Artwork work={w.cover||w.autoCover?w:series.items.find(x=>x.cover||x.autoCover)??w}/>
            </button>
            <div>
              <span className="resume-kind"><Icon/>{w.kind}</span>
              <button className="resume-name" data-origin={w.id} onClick={detail} title={name}>{name}</button>
              <small>{[part.number!=null?part.label:null,w.progress||w.status,update?'Nova parte disponível':null].filter(Boolean).join(' · ')}</small>
              <div><button className="resume-action" onClick={()=>direct?stage(w):detail()}><Play fill="currentColor"/>{direct?'Retomar':'Detalhes'}</button>
                {direct&&<button className="icon" title="Ver detalhes" aria-label={'Ver detalhes de '+name} onClick={detail}><ChevronRight/></button>}
              </div>
            </div>
          </article>
          return (
            <article key={series.key} data-work-id={w.id}>
              <button
                className="home-cover"
                onClick={() => (direct ? stage(w) : detail())}
                aria-label={(direct ? 'Continuar ' : 'Abrir ficha de ') + name}
              >
                <Artwork
                  work={
                    w.cover || w.autoCover ? w : (series.items.find((x) => x.cover || x.autoCover) ?? w)
                  }
                />
                <span className="cover-type">
                  <Icon />
                  {w.kind}
                </span>
                {direct && (
                  <span className="resume-play">
                    <Play fill="currentColor" />
                  </span>
                )}
              </button>
              <button data-origin={w.id} className="home-title" onClick={detail} title={name}>
                <b>{name}</b>
                <ChevronRight />
              </button>
              <small>
                {(w.linkedAudio || !!w.narrated) && <Headphones />}
                {[
                  part.number != null ? part.label : null,
                  w.progress || w.status,
                  update ? 'Nova parte disponível' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </article>
          )
        })}
      </div>
    </section>
  )
}
function Recents({ api, open, stage }: Omit<Actions, 'go'>) {
  const { db } = api
  const lists = useMemo(() => {
    const groups = collections(db.works, db.settings)
    const last = new Map<string, number>()
    for (const s of db.sessions)
      if (!s.manual || Number(s.seconds) > 0) last.set(s.work, Math.max(last.get(s.work) || 0, s.stamp))
    return [(w: Work) => w.added || 0, (w: Work) => last.get(w.id) || 0].map((when) =>
      groups
        .map((g) => {
          const work = g.items.reduce((a, b) => (when(b) > when(a) ? b : a))
          return { work, title: g.items.length > 1 ? g.title : titleOf(work), stamp: when(work) }
        })
        .filter((row) => row.stamp)
        .sort((a, b) => b.stamp - a.stamp)
        .slice(0, 5),
    )
  }, [db])
  return (
    <div className="recent-pair">
      {lists.map((list, i) => (
        <section key={i}>
          <h2>{i?<Clock3/>:<Sparkles/>}{i ? 'Sessões recentes' : 'Adicionadas recentemente'}</h2>
          <div className="recent-list">
            {list.map(({ work, title, stamp }) => (
              <button
                key={work.id}
                data-work-id={work.id}
                data-origin={(i ? 'session' : 'added') + work.id}
                onClick={() => (i ? stage(work) : open(work))}
                title={title}
              >
                <span>
                  <Artwork work={work} />
                </span>
                <div>
                  <b>{title}</b>
                  <small>
                    {[
                      work.kind,
                      i ? work.progress : partOf(work).number != null ? partOf(work).label : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <small>{dateLabel(stamp)}</small>
                {i ? <Play /> : <ChevronRight />}
              </button>
            ))}
            {!list.length && <p>{i ? 'Nenhuma sessão registrada.' : 'Nenhuma obra adicionada.'}</p>}
          </div>
        </section>
      ))}
    </div>
  )
}
export function Home({ api, go, open, stage, now }: Actions & { now: number }) {
  const { ongoing, recent } = useMemo(() => dashboardLists(api.db), [api.db])
  return (
    <div className="home-sections">
      <Summary api={api} go={go} now={now} />
      <Rail title="Continuar" rows={ongoing} open={open} stage={stage} go={go} />
      {!ongoing.length && !!recent.length && (
        <Rail title="Começar" recent rows={recent} open={open} stage={stage} go={go} />
      )}
      {!!api.db.works.length && <Recents api={api} open={open} stage={stage} />}
      {!api.db.works.length && (
        <section className="panel">
          <h2>Sua primeira obra</h2>
          <p>Use Adicionar obra para importar um livro, mangá, vídeo ou audiobook.</p>
          <button onClick={() => go('Biblioteca')}>
            Minha biblioteca <ArrowRight />
          </button>
          <button className="textbtn" onClick={() => go('Configurações','components')}>Instalar dicionários, áudios e motores <ArrowRight /></button>
        </section>
      )}
    </div>
  )
}
