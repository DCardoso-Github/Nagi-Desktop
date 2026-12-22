import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { pauseMedia, playMedia } from './audioFocus'
import { url } from './core'
import { prepareSpeech } from './leveling'
import './cardAudio.css'

function clock(seconds: number) {
  const total = Math.floor(seconds * 10)
  return (
    Math.floor(total / 600) +
    ':' +
    String(Math.floor(total / 10) % 60).padStart(2, '0') +
    ',' +
    (total % 10)
  )
}

const rates = [1, 1.25, 1.5, 0.5, 0.75]

// The waveform is optional. Never download a full audiobook for the editor.
async function waveform(src: string, signal: AbortSignal) {
  const response = await fetch(src, { signal })
  const bytes = Number(response.headers.get('Content-Length'))
  if (!response.ok || !bytes || bytes > 4_000_000) {
    await response.body?.cancel()
    return
  }
  const data = await response.arrayBuffer()
  if (signal.aborted) return
  const clip = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(data)
  const samples = clip.getChannelData(0)
  const bars = new Array<number>(72).fill(0)
  for (let i = 0; i < samples.length; i++) {
    const bar = Math.floor((i * bars.length) / samples.length)
    bars[bar] = Math.max(bars[bar], Math.abs(samples[i]))
  }
  const peak = Math.max(0.0001, ...bars)
  return bars.map((n) => Math.max(10, Math.round(Math.sqrt(n / peak) * 100)))
}

let active: HTMLAudioElement | undefined
export function CardAudio({ file, label }: { file: string; label: string }) {
  return <Clip key={file} src={url(file)} label={label} />
}

function Clip({ src, label }: { src: string; label: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [duration, length] = useState(0)
  const [position, seek] = useState(0)
  const [volume, level] = useState(1)
  const [playing, play] = useState(false)
  const [rate, speed] = useState(1)
  const [bars, draw] = useState<number[]>()
  const [failed, fail] = useState(false)
  const [visible, show] = useState(false)
  useEffect(() => {
    const el = audio.current!
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        show(true)
        observer.disconnect()
      }
    })
    observer.observe(el.parentElement!)
    return () => {
      observer.disconnect()
      if (active === el) active = undefined
      pauseMedia(el)
    }
  }, [])
  useEffect(() => {
    if (!duration || duration > 60) return
    const controller = new AbortController()
    void waveform(src, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) draw(data)
      })
      .catch(() => {}) // Keep the seek bar when a codec only supports playback.
    return () => controller.abort()
  }, [duration, src])
  async function toggle() {
    const el = audio.current!
    if (!el.paused) {
      pauseMedia(el)
      return
    }
    if (active && active !== el) pauseMedia(active)
    active = el
    if (failed) {
      fail(false)
      el.load()
    }
    if (el.ended) el.currentTime = 0
    try {
      await prepareSpeech(el)
      if (active !== el || audio.current !== el) return
      await playMedia(el, true)
    } catch {
      if (audio.current === el && active === el) fail(true)
    }
  }
  const progress = duration ? Math.min(100, (100 * position) / duration) : 0
  const command = failed ? 'Tentar novamente' : playing ? 'Pausar' : 'Reproduzir'
  return (
    <div className="clip-player" role="group" aria-label={label}>
      <audio
        hidden
        crossOrigin="anonymous"
        ref={audio}
        preload={visible ? 'metadata' : 'none'}
        src={src}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration
          length(Number.isFinite(d) && d > 0 ? d : 0)
        }}
        onPlaying={() => {
          play(true)
          fail(false)
        }}
        onPause={() => play(false)}
        onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
        onEnded={() => play(false)}
        onError={() => {
          fail(true)
          play(false)
        }}
      />
      <button
        className="clip-play"
        type="button"
        onClick={toggle}
        aria-label={command + ' · ' + label}
        title={command}
      >
        {failed ? <RotateCcw /> : playing ? <Pause /> : <Play />}
      </button>
      <div className="clip-track">
        <div>
          <strong>{label}</strong>
          {!failed && <span>{duration ? clock(position) + ' / ' + clock(duration) : '–:––'}</span>}
        </div>
        {failed ? (
          <small role="alert">Áudio indisponível. Tente novamente.</small>
        ) : (
          <div className="clip-seek" style={{ '--played': progress + '%' } as CSSProperties}>
            {bars ? (
              <div aria-hidden className="clip-wave">
                {bars.map((bar, i) => (
                  <i
                    key={i}
                    style={{
                      height: bar + '%',
                      backgroundColor: (100 * i) / bars.length < progress ? 'var(--accent)' : undefined,
                    }}
                  />
                ))}
              </div>
            ) : (
              <div aria-hidden className="clip-line" />
            )}
            <input
              type="range"
              aria-label={'Posição · ' + label}
              min={0}
              max={duration || 1}
              step="0.01"
              disabled={!duration}
              value={position}
              aria-valuetext={clock(position)}
              onChange={(e) => {
                const at = e.currentTarget.valueAsNumber
                audio.current!.currentTime = at
                seek(at)
              }}
            />
          </div>
        )}
      </div>
      <div className="clip-controls">
        <button
          className="clip-rate"
          type="button"
          title="Alterar velocidade"
          aria-label={'Velocidade · ' + rate + '×'}
          onClick={() => {
            const next = rates[(rates.indexOf(rate) + 1) % rates.length]
            audio.current!.playbackRate = next
            speed(next)
          }}
        >
          {String(rate).replace('.', ',')}×
        </button>
        <div className="clip-volume">
          <button
            type="button"
            title={volume ? 'Silenciar' : 'Ativar som'}
            aria-label={volume ? 'Silenciar' : 'Ativar som'}
            onClick={() => {
              const el = audio.current!
              el.muted = !!volume
              if (!el.volume) el.volume = 1
              level(el.muted ? 0 : el.volume)
            }}
          >
            {volume ? <Volume2 /> : <VolumeX />}
          </button>
          <div>
            <input
              type="range"
              aria-label={'Volume · ' + label}
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(e) => {
                const el = audio.current!
                el.volume = e.currentTarget.valueAsNumber
                el.muted = false
                level(el.volume)
              }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
