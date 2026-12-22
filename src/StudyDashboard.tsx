import { useMemo, useState } from 'react'
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Clock3,
  BookOpen,
  Layers,
  Target,
} from 'lucide-react'
import { num, type Data } from './core'
import { planPace, studyTrend } from './studyTrend'
import './design/study.css'

export function Pace({
  count,
  level,
  area,
  date,
  save,
  focus,
}: {
  count: number
  level: string
  area: string
  date: string
  save: (v: string) => void
  focus: () => void
}) {
  const pace = planPace(count, date)
  const [edit, toggle] = useState(false)
  return (
    <div className="study-pace">
      <CalendarDays />
      <div>
        <b>
          {date && pace
            ? num(pace.pace) + ' por dia · ' + num(pace.days) + ' dias de estudo'
            : date
              ? 'Data encerrada'
              : 'Planejar até a prova'}
        </b>
        <small>
          {!count ? (
            'Todos os itens já foram incluídos ou estudados.'
          ) : (
            <button onClick={focus}>
              {num(count)} itens de {area.toLocaleLowerCase('pt-BR')} {level} ainda sem cartão
            </button>
          )}
        </small>
      </div>
      {!edit ? (
        <button className="textbtn" onClick={() => toggle(true)}>
          {date ? date.split('-').reverse().join('/') : 'Definir data'}
        </button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save(String(new FormData(e.currentTarget).get('date')))
            toggle(false)
          }}
        >
          <input type="date" name="date" aria-label="Data da prova" defaultValue={date} />
          <button className="textbtn">Salvar</button>
          <button type="button" className="textbtn" onClick={() => toggle(false)}>
            Cancelar
          </button>
        </form>
      )}
    </div>
  )
}

export function StudyTrend({ db }: { db: Data }) {
  const [period, set] = useState(14)
  const [metric, show] = useState<'seconds' | 'reviews' | 'pages' | 'chars'>('seconds')
  const [picked, pick] = useState<number>()
  const {
    rows,
    current: c,
    previous: p,
  } = useMemo(() => studyTrend(db, period), [period, db.sessions, db.reviews])
  const top = Math.max(1, ...rows.map((r) => r[metric]))
  const cards = [
    ['seconds', 'Imersão', Clock3, c.minutes, p.minutes, ' min'],
    ['reviews', 'Respostas', Layers, c.reviews, p.reviews, ''],
    ['pages', 'Páginas', BookOpen, c.pages, p.pages, ''],
    ['chars', 'Caracteres', Activity, c.chars, p.chars, ''],
  ] as const
  const selected = rows[picked ?? period - 1] || rows[rows.length - 1]
  const label = (r: typeof selected) =>
    r.day +
    ' · ' +
    (metric === 'seconds'
      ? r.seconds < 60 && r.seconds > 0
        ? r.seconds + ' s'
        : num(Math.round(r.seconds / 60)) + ' min'
      : num(r[metric]) + ' ' + cards.find((k) => k[0] === metric)![1].toLowerCase())
  return (
    <section className="study-trend panel">
      <header>
        <h3>
          <Activity />
          Ritmo de estudo
        </h3>
        <div role="group" aria-label="Período de estudo">
          {[7, 14, 30].map((n) => (
            <button
              key={n}
              aria-pressed={period === n}
              onClick={() => {
                set(n)
                pick(undefined)
              }}
            >
              {n} dias
            </button>
          ))}
        </div>
      </header>
      <div className="trend-layout">
        <div className="trend-kpis">
          {cards.map(([key, title, Icon, value, before, unit]) => {
            const diff = value - before,
              Arrow = diff > 0 ? ArrowUpRight : ArrowDownRight
            return (
              <button
                key={key}
                aria-pressed={metric === key}
                onClick={() => {
                  show(key)
                  pick(undefined)
                }}
              >
                <span>
                  <Icon />
                  {title}
                </span>
                <b>
                  {num(value)}
                  {unit}
                </b>
                <small title={'Período anterior · ' + num(before) + unit}>
                  {diff !== 0 && <Arrow />}
                  {diff === 0
                    ? 'Sem variação'
                    : num(Math.abs(diff)) + unit + (diff > 0 ? ' a mais' : ' a menos')}
                </small>
              </button>
            )
          })}
        </div>
        <div className="trend-graph">
          <div>
            <b>{label(selected)}</b>
            <span>
              {c.active} de {period} dias ativos
            </span>
          </div>
          <div className="trend-bars">
            {rows.map((r, i) => (
              <button
                key={r.day}
                title={label(r)}
                aria-label={label(r)}
                aria-pressed={r === selected}
                onFocus={() => pick(i)}
                onPointerEnter={() => pick(i)}
                onClick={() => pick(i)}
              >
                <i
                  style={{
                    height: r[metric] ? Math.max(5, (100 * r[metric]) / top) + '%' : '3px',
                    opacity: r[metric] ? 1 : 0.28,
                  }}
                />
              </button>
            ))}
          </div>
          <div>
            <small>{rows[0].day}</small>
            <small>Hoje</small>
          </div>
        </div>
      </div>
      <footer>
        <span>
          <Target />
          {c.accuracy == null
            ? 'Sem respostas no período'
            : c.accuracy + '% de acerto · ' + num(c.hits) + ' de ' + num(c.reviews)}
        </span>
        <small>Variação em relação aos {period} dias anteriores</small>
      </footer>
    </section>
  )
}
