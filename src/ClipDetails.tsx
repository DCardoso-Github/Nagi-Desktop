import { useState } from 'react'
import { Scissors, ChevronDown } from 'lucide-react'
import { call } from './core'
import { clipClock, clipSeconds, syncLabel, type ClipOrigin } from './subtitleRange'
import './clipDetails.css'

export function ClipDetails({ example }: { example: string }) {
  const [open, show] = useState(false)
  const [origin, store] = useState<ClipOrigin | null>()
  const [pending, wait] = useState(false)
  const [error, fail] = useState(false)
  async function request() {
    if (pending || origin !== undefined) return
    wait(true)
    fail(false)
    try {
      store(await call<ClipOrigin | null>('captureDetails', { example }))
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  return (
    <section className="clip-origin">
      <button
        type="button"
        className="clip-summary"
        aria-expanded={open}
        onClick={() => {
          show(!open)
          if (!open) void request()
        }}
      >
        <Scissors /> Recorte original <ChevronDown />
      </button>
      {open && (
        <div className="clip-info">
          {pending && <small role="status">Consultando falas…</small>}
          {error && <button type="button" onClick={request}>Tentar novamente</button>}
          {origin === null && <small>Recorte indisponível.</small>}
          {origin && (
            <>
              <b>
                {clipClock(origin.start)} – {clipClock(origin.end)} ·{' '}
                {clipSeconds(origin.end - origin.start)}
              </b>
              <span>
                Áudio {origin.track + 1} ·{' '}
                {origin.subtitle === 'auto'
                  ? 'Transcrição local'
                  : origin.subtitle === 'external'
                    ? 'Legenda externa'
                    : 'Legenda ' + (origin.subtitle + 1)}
              </span>
              <div>
                {origin.lines.map(({ s, body }, i) => (
                  <div key={i}>
                    <time>{clipClock(s)}</time>
                    <span lang="ja">{body}</span>
                  </div>
                ))}
              </div>
              <span>
                Antes {clipSeconds(origin.lead)} · Depois {clipSeconds(origin.tail)} · Sincronia{' '}
                {syncLabel(origin.delay)}
              </span>
              {origin.frame != null && <span>Quadro em {clipClock(origin.frame)}</span>}
              {origin.customAudio && <span>O áudio foi escolhido manualmente.</span>}
            </>
          )}
        </div>
      )}
    </section>
  )
}
