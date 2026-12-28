import { useLayoutEffect, useState, useRef, useMemo, type MutableRefObject } from 'react'
import { ArrowDown, ArrowUp, Clock3, Flame, Layers3, CheckCheck, SlidersHorizontal, Sparkles, Plus, ChartNoAxesCombined, Headphones, FileStack } from 'lucide-react'
import { usePreference } from './preferences'
import { defaultMetrics, indicators, shiftItem, reviewTotals, type Indicator } from './navigation'
import { type Services, Modal } from './ui'
import { type Work, num, url, call } from './core'
import { activity, setting } from './jlpt'
import { Goals } from './StudyPath'
import { coverOf } from './Artwork'
import type { Go } from './Shelves'
import { mountStage, homeRows } from './focusHub.js'
import { stillTime } from './episodes.js'
import { stillOf } from './WorkDossier'
import { scheduled, optionsFor } from './deckOptions'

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

type HomeActions = Actions & {
  now:number
  add:(value:true|'batch')=>void
  selected:MutableRefObject<string>
  review:()=>void
}

export function Home(props:HomeActions) {
  const {api,go,now,add,review,selected}=props
  const {db}=api
  const [summary,show]=useState(false)
  const stage=useRef<HTMLDivElement>(null)
  const latest=useRef(props)
  latest.current=props
  const rows=useMemo(()=>homeRows(db.works,db.sessions,db.settings),[db.works,db.sessions,db.settings])
  const minute=Math.floor(now/60000)
  const count=useMemo(()=>{
    if(db.homeTotals)return db.homeTotals.due+db.homeTotals.fresh
    const options=optionsFor(db,'')
    const length=scheduled(db,db.cards,now,options).length
    return options.limit?Math.min(options.limit,length):length
  },[db,minute])
  const today = useMemo(()=>activity(db).today.minutes,[db,minute])
  const goal = Math.max(1, Number(setting(db,'minutes','30')) || 30)
  useLayoutEffect(()=>{
    const node=stage.current!
    const origin=node.contains(document.activeElement)?(document.activeElement as HTMLElement).dataset.origin:''
    const dispose=mountStage(node,rows,{
      selected:selected.current, select:id=>{selected.current=id},
      cover:coverOf,
      artwork:async w=>{
        if(w.kind==='Vídeo')return stillOf(w,stillTime(w))
        if(!w.path.toLowerCase().endsWith('.epub'))return ''
        const file=await call<string>('identify',{op:'bookCover',work:w.id})
        return file?url(file):''
      },
      open:w=>latest.current.stage(w), details:w=>latest.current.open(w),
      add:()=>latest.current.add(true), library:()=>latest.current.go('Biblioteca'),
      restore:()=>latest.current.go('Configurações','panel-8')
    })
    if(origin)node.querySelector<HTMLElement>('[data-origin="'+CSS.escape(origin)+'"]')?.focus({preventScroll:true})
    return dispose
  },[rows,selected])
  return <section className="ng-home" aria-label="Início">
    <div className="ng-top">
      <h1>Início</h1>
      {!!db.drafts && <button title="Retomar importação" onClick={()=>add('batch')}><FileStack/>{db.drafts}</button>}
      <button aria-label="Seu dia" title="Seu dia" onClick={()=>show(true)}><ChartNoAxesCombined/>Seu dia</button>
      {!!rows.length && <button aria-label="Adicionar obra" title="Adicionar obra" onClick={()=>add(true)}><Plus/>Adicionar obra</button>}
    </div>
    <section className="ng-practice" aria-label="Estudo de hoje">
      <div className="ng-daily">
        <h2>Hoje</h2>
        <span>{today} / {goal} min</span>
        <progress aria-label="Tempo de imersão" value={Math.min(today,goal)} max={goal}/>
      </div>
      <button className="ng-review" data-origin="home-review" onClick={count ? review : ()=>go('Revisão')}>
        <Layers3/>{count ? <>Revisar <strong>{num(count)}</strong></> : 'Em dia · Baralhos'}
      </button>
      <button onClick={()=>go('Treinar')}><Headphones/>Treinar escuta</button>
    </section>
    <div className="ng-stage" ref={stage}/>
    {summary && <Modal title="Atividade de hoje" close={()=>show(false)}>
      <Summary api={api} go={(...args)=>{show(false);go(...args)}} now={now}/>
    </Modal>}
  </section>
}
