import { useEffect, useState, type ReactNode } from 'react'
import { Film, Scissors, Square, Plus, Volume2, X, Repeat2, RotateCcw, AudioLines } from 'lucide-react'
import { call, type Cue } from './core'
import { clipClock, clipSeconds, frameTime, syncLabel, validClip } from './subtitleRange'

export function useClipFrame(work: string, clip: Cue | undefined, selection: string) {
  const [choice, pick] = useState({ selection: '', value: 50 })
  const [result, set] = useState<{ request: string; image: string }>()
  const value = choice.selection === selection ? choice.value : 50
  const instant = clip && validClip(clip) ? frameTime(clip, value) : undefined
  const request = instant == null ? '' : work + '@' + instant
  useEffect(() => {
    if (!request || instant == null) return
    let active = true
    const timer = setTimeout(() => {
      call<string>('mpv', { op: 'frame', id: work, time: instant, preview: true })
        .then((image) => {
          if (active) set({ request, image: image || '' })
        })
        .catch(() => {
          if (active) set({ request, image: '' })
        })
    }, 220)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [work, instant, request])
  const loading = !!request && result?.request !== request
  return {
    instant,
    value,
    loading,
    image: request && result?.request === request ? result.image : '',
    change: (value: number) => pick({ selection, value }),
  }
}

type Margins = { lead: number; tail: number; before: (v: number) => void; after: (v: number) => void }
export function ClipMargins({ lead, tail, before, after }: Margins) {
  const field = (name: string, value: number, set: (v: number) => void) => (
    <label>
      {name} (s)
      <input
        type="number"
        min={0}
        max={10}
        step={0.01}
        value={value}
        onChange={(e) => set(Math.max(0, Math.min(10, +e.target.value)))}
      />
    </label>
  )
  return (
    <div className="clip-margins">
      {field('Antes', lead, before)}
      {field('Depois', tail, after)}
    </div>
  )
}

type Props = {
  children: ReactNode
  frame: ReturnType<typeof useClipFrame>
  margins: Margins
  count: number
  clip: Cue
  track?: number
  delay?: number
  loop?: boolean
  toggleLoop?: () => void
  reset?: () => void
  playing: boolean
  clear: () => void
  listen: () => void
  create: () => void
}
export function ClipSelection({
  children,
  frame,
  margins,
  count,
  clip,
  playing,
  track = 0,
  delay = 0,
  loop,
  toggleLoop,
  reset,
  clear,
  listen,
  create,
}: Props) {
  const valid = validClip(clip)
  return (
    <section className="clip-selection" aria-label="Legendas para o cartão">
      <header>
        <Scissors />
        <strong>Recorte</strong>
        <span>
          {count} {count === 1 ? 'fala' : 'falas'}
        </span>
        <button className="icon" aria-label="Limpar seleção" onClick={clear}>
          <X />
        </button>
      </header>
      <div className="cut-timeline">
        <b>
          {clipClock(clip.s)} – {clipClock(clip.e)}
        </b>
        <span>{valid ? clipSeconds(clip.e - clip.s) : 'Rever intervalo'}</span>
      </div>
      <div
        className="caption-phrase"
        title="Pressione Shift sobre uma palavra para consultar o dicionário"
      >
        {children}
      </div>
      {frame.instant != null && (
        <div className="clip-frame">
          {frame.image ? <img src={frame.image} alt="Quadro selecionado para o cartão" /> : <Film />}
          <label>
            Imagem · {clipClock(frame.instant)}
            <input
              type="range"
              aria-label="Escolher instante da imagem"
              min={0}
              max={100}
              step={1}
              value={frame.value}
              onChange={(e) => frame.change(e.target.valueAsNumber)}
            />
            <small>
              {frame.loading
                ? 'Carregando quadro…'
                : frame.image
                  ? 'Prévia do cartão'
                  : 'Sem prévia. Será usado o quadro central, se disponível.'}
            </small>
          </label>
        </div>
      )}
      <div className="cut-track">
        <AudioLines /> Faixa {track + 1}
        <span>{delay ? 'Sincronia ' + syncLabel(delay) : 'Sem atraso'}</span>
        {reset && (
          <button
            className="icon"
            aria-label="Restaurar margens"
            title="Restaurar margens"
            onClick={reset}
          >
            <RotateCcw />
          </button>
        )}
      </div>
      <ClipMargins {...margins} />
      {valid ? (
        <footer>
          <button className="secondary" onClick={listen}>
            {playing ? <Square /> : <Volume2 />}
            {playing ? 'Parar' : 'Ouvir'}
          </button>
          {toggleLoop && (
            <button
              className="icon loop-clip"
              title="Repetir recorte"
              aria-label="Repetir recorte"
              aria-pressed={loop}
              onClick={toggleLoop}
            >
              <Repeat2 />
            </button>
          )}
          <button className="primary" disabled={frame.loading} onClick={create}>
            <Plus />
            Criar cartão
          </button>
        </footer>
      ) : (
        <small role="alert">
          {clip.e - clip.s > 90
            ? 'O trecho ultrapassa 90 s em ' +
              clipSeconds(clip.e - clip.s - 90) +
              '. Reduza as margens ou selecione menos falas.'
            : 'O trecho está fora da mídia. Confira a sincronização.'}
        </small>
      )}
    </section>
  )
}
