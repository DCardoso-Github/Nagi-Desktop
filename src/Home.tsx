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
import { type Work, num } from './core'
import { activity, setting } from './jlpt'
import { Goals } from './StudyPath'
import { Artwork } from './Artwork'
import { partOf } from './series'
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
        <div className="today-top"><h2>Seu dia</h2>
          <button className="icon" aria-label="Personalizar atividade" title="Personalizar atividade" onClick={()=>set(true)}>
            <SlidersHorizontal/>
          </button>
        </div>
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
        {metrics.includes('Meta de imersão')&&<div className="today-goal">
          <progress aria-label="Meta de hoje" max={minutes} value={Math.min(minutes,today.minutes)}/>
          <small>{today.minutes>=minutes?'Meta de hoje concluída':(minutes-today.minutes)+' min para completar a meta'}</small>
        </div>}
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
          const w = current ?? (newest.importBatch?series.resume:newest)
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

function Spotlight({row,stage,open,go}:Omit<Actions,'api'>&{row?:ReturnType<typeof dashboardLists>['ongoing'][number]}) {
  if(!row)return <section className="start-collection panel">
    <BookOpen/><h2>Sua próxima leitura</h2><p>Adicione uma obra ou escolha um título da sua coleção.</p>
    <button className="secondary" onClick={()=>go('Biblioteca')}>Ver biblioteca <ArrowRight/></button>
    <button className="textbtn" onClick={()=>go('Configurações','components')}>Dicionários, áudios e motores</button>
  </section>
  const {series,current,newest,update}=row
  const work=current??(newest.importBatch?series.resume:newest)
  const Icon=iconOf(work.kind)
  const name=series.items.length>1?series.title:titleOf(work)
  const cover=work.cover||work.autoCover?work:series.items.find(x=>x.cover||x.autoCover)??work
  const part=partOf(work)
  const position=[part.number!=null?part.label:null,work.progress||work.status].filter(Boolean).join(' · ')
  return <section className="spotlight" data-work-id={work.id}>
    <div className="spotlight-copy">
      <span className="spotlight-type"><Icon/>{work.kind} {update&&<b>Nova parte</b>}</span>
      <h2 lang="ja" title={name}>{name}</h2>
      <p>{position}</p>
      {work.fileOnline===0?<small className="missing-file" title={work.path}>Arquivo indisponível · {work.path}</small>:
        work.processingState==='running'&&<button className="textbtn" onClick={()=>go('Biblioteca','tarefas')}>Em processamento · Ver fila</button>}
      <div className="line wrap">
        {!!work.path&&<button className="primary" data-origin={'play'+work.id} onClick={()=>stage(work)}>
          <Play fill="currentColor"/>{work.fileOnline===0?'Reconectar':current?'Continuar':'Começar'}
        </button>}
        <button className="textbtn" data-origin={work.id} onClick={()=>open(work)}>Ver obra <ChevronRight/></button>
      </div>
    </div>
    <button className="spotlight-cover" aria-label={'Abrir ficha de '+name} onClick={()=>open(work)}>
      <Artwork work={cover}/>
    </button>
  </section>
}

export function Home({api,go,open,stage,now}:Actions&{now:number}) {
  const {ongoing,recent}=useMemo(()=>dashboardLists(api.db),[api.db.works,api.db.sessions,api.db.settings])
  const first=ongoing[0]??recent[0]
  const rest=ongoing.slice(1)
  const added=recent.slice(ongoing.length?0:1)
  return <div className="home-sections study-home">
    <div className="home-today">
      <Spotlight row={first} stage={stage} open={open} go={go}/>
      <Summary api={api} go={go} now={now}/>
    </div>
    {!!first&&<div className="home-shortcuts">
      <button className="textbtn" onClick={()=>go('Biblioteca')}>Ver biblioteca <ArrowRight/></button>
      <button className="textbtn" onClick={()=>go('Progresso')}><Clock3/>Progresso e histórico</button>
    </div>}
    <Rail title="Em andamento" rows={rest} open={open} stage={stage} go={go}/>
    <Rail title="Adicionadas recentemente" recent rows={added} open={open} stage={stage} go={go}/>
  </div>
}
