import { useEffect, useMemo, useRef } from 'react'
import { ArrowLeft, ArrowRight, Headphones, Mic, PenLine, Sparkles, RotateCcw } from 'lucide-react'
import { ListeningPractice } from './ListeningPractice'
import { Reinforce } from './LibraryExamples'
import { activities, difficultClips, lastPractice, remember, type Mode } from './practiceSession'
import { reviewPanel } from './plannerPanels'
import { eligible } from './reviewQueue'
import { url, num } from './core'
import { reinforcement } from './practice'
import type { Services } from './ui'

const icons = { listen: Headphones, shadow: Mic, write: PenLine, reinforce: Sparkles }
export function Training({
  api,
  mode,
  go,
}: {
  api: Services
  mode: string
  go: (mode: string) => void
}) {
  const { db } = api
  const planner = useRef<HTMLDivElement>(null)
  const current = Object.prototype.hasOwnProperty.call(activities, mode) ? (mode as Mode) : undefined
  const last = lastPractice()
  const stats = useMemo(() => {
    if (current) return
    const active = new Set(db.cards.filter((c) => !c.suspended).map((c) => c.id))
    const clips = db.examples.filter((e) => active.has(e.card) && e.voice && e.sentence.trim())
    const difficult = difficultClips()
    return {
      audio: clips.length,
      difficult: clips.filter(e => difficult.has(e.id)).length,
      errors: reinforcement(db.cards, db.reviews).length,
    }
  }, [db, current])
  useEffect(() => {
    if (current === 'reinforce') remember(current)
    const root = planner.current
    if (!root) return
    const now = Date.now()
    reviewPanel(root, {
      cards: db.cards,
      examples: db.examples,
      reviews: db.reviews,
      now,
      eligible: (c) => eligible(c, db.instant, now),
      audio: (ex) => url(ex.voice),
    })
    return () => {
      root.querySelectorAll('audio').forEach((el) => el.pause())
      root.replaceChildren()
    }
  }, [db, current])
  if (current)
    return (
      <div className="v1-session">
        <div className="v1-row">
          <h2>{activities[current][0]}</h2>
          <button className="secondary" onClick={() => go('')}>
            <ArrowLeft /> Todos os treinos
          </button>
        </div>
        {current === 'reinforce' ? (
          <Reinforce api={api} />
        ) : (
          <ListeningPractice key={current} mode={current} db={db} />
        )}
      </div>
    )
  return (
    <section className="v1-hub ear-hub">
      <div className="v1-row">
        <p>Treine sem mudar os intervalos dos cartões.</p>
        {last && (
          <button className="secondary" onClick={() => go(last.mode)}>
            <RotateCcw /> Retomar {activities[last.mode][0].toLowerCase()}
          </button>
        )}
      </div>
      <div className="v1-modes">
        {(Object.keys(activities) as Mode[]).map((key) => {
          const [title, description] = activities[key],
            Icon = icons[key]
          const count = key === 'reinforce' ? stats!.errors : stats!.audio
          return (
            <button key={key} data-origin={'train-' + key} aria-label={title} onClick={() => go(key)}>
              <span className="v1-row">
                <i>
                  <Icon />
                </i>
                <ArrowRight />
              </span>
              <strong>{title}</strong>
              <span>{description}</span>
              <small>
                {key === 'reinforce'
                  ? count
                    ? num(count) + (count === 1 ? ' palavra para reforçar' : ' palavras para reforçar')
                    : 'Sem erros recentes'
                  : count
                    ? num(count) + (count === 1 ? ' frase com áudio' : ' frases com áudio')
                    : 'Usar uma frase avulsa'}
                {key === 'listen' && !!stats!.difficult && (' · ' + num(stats!.difficult) + ' para repetir')}
              </small>
            </button>
          )
        })}
      </div>
      <div ref={planner} />
    </section>
  )
}
