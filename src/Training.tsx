import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Headphones, Mic, PenLine, Sparkles, RotateCcw } from 'lucide-react'
import { ListeningPractice } from './ListeningPractice'
import { Reinforce } from './LibraryExamples'
import { activities, difficultClips, lastPractice, remember, type Mode } from './practiceSession'
import { reviewPanel } from './plannerPanels'
import { eligible } from './reviewQueue'
import { url, num } from './core'
import { reinforcement } from './practice'
import type { Services } from './ui'

const wave = [10,17,23,14,44,51,71,37,22,16,31,58,80,94,66,54,36,14,25,36,65,56,74,39,26,13,21,37,46,37,15,11,6]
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
  const [selected, select] = useState<Mode>(last?.mode ?? 'listen')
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
    <section className="v1-hub ng-training ng-study">
      <div className="ng-sound">
        <div className="ng-kicker"><Headphones/> Prática livre</div>
        <h2>{activities[selected][0]}</h2>
        <p>{activities[selected][1]}</p>
        <button className="primary" data-ng-default="" onClick={() => go(selected)}>
          {last?.mode === selected ? <RotateCcw/> : <Headphones/>}
          {(last?.mode === selected ? 'Retomar ' : 'Começar ') + activities[selected][0].toLowerCase()}
        </button>
        <div className="ng-wave" aria-hidden="true">{wave.map((h,i)=><i key={i} style={{height:h+'%'}}/>)}</div>
      </div>
      <div className="ng-modes-head"><h2>Modalidades</h2><small>Os intervalos dos cartões permanecem iguais.</small></div>
      <div className="v1-modes">
        {(Object.keys(activities) as Mode[]).map((key) => {
          const [title, description] = activities[key],
            Icon = icons[key]
          const count = key === 'reinforce' ? stats!.errors : stats!.audio
          return (
            <button key={key} data-mode={key} data-selected={selected===key} onFocus={()=>select(key)} onPointerEnter={e=>{if(e.pointerType==='mouse')select(key)}} data-origin={'train-' + key} aria-label={title} onClick={() => go(key)}>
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
