import { playMedia, pauseMedia } from './audioFocus'
import { Mpv, type Transport } from './Mpv'
import { useEffect, useRef, useState, type RefObject, type ReactNode, type SyntheticEvent } from 'react'
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Headphones,
  Volume2,
  VolumeX,
  SkipBack,
  SkipForward,
  Maximize,
  Minimize,
  Captions,
  AudioLines,
} from 'lucide-react'
import type { Section } from './episodeChapters.js'
import { Clapperboard } from 'lucide-react'
import { time } from './core'
type Props = {
  screen: RefObject<Transport | null>
  src: string
  title: string
  listening: boolean
  start: number
  t: number
  track: number
  nativeError: (e: string) => void
  update: (v: Transport) => void
  error: (s: string) => void
  previous?: () => void
  next?: () => void
  sections?: Section[]
  goToChapter?: (t: number) => void
  children: ReactNode
  tracks: () => void
  showing: boolean
  subtitles: boolean
  toggleSubs: () => void
  cycle: (audio: boolean) => void
  hold: boolean
  resume: RefObject<boolean>
  onEnd:()=>void
  onPlaying:()=>void
  initialSpeed?:number
  cover?:string
  failed: () => void
}
export function Player({
  screen,
  track,
  nativeError,
  src,
  title,
  listening,
  start,
  t,
  update,
  error,
  previous,
  next,
  sections, goToChapter,
  children,
  tracks,
  showing,
  subtitles,
  toggleSubs,
  cycle,
  hold,
  resume,
  onEnd,onPlaying,cover,initialSpeed,
  failed,
}: Props) {
  const [duration, d] = useState(0),
    [running, play] = useState(false),
    [volume, volumeTo] = useState(() => {
      const n = Number(localStorage.getItem('nagi.volume') ?? '1')
      return n > 0 && n <= 1 ? n : 1
    }),
    [speed, speedTo] = useState(initialSpeed && initialSpeed>=.5 && initialSpeed<=2 ? initialSpeed:1)
  const [muted, mute] = useState(false)
  const [idle, hide] = useState(false)
  const timer = useRef<number>(0)
  const full = () => window.dispatchEvent(new Event('nagi-fullscreen'))
  const mediaClick = useRef<number>(0)
  useEffect(() => {
    if (listening) return
    const reset = () => {
      hide(false)
      window.clearTimeout(timer.current)
      if (running && !hold) timer.current = window.setTimeout(() => hide(true), 2600)
    }
    reset()
    window.addEventListener('nagi-wake-reader', reset)
    window.addEventListener('pointermove', reset)
    window.addEventListener('pointerdown', reset)
    window.addEventListener('keydown', reset)
    return () => {
      window.removeEventListener('nagi-wake-reader', reset)
      window.removeEventListener('pointermove', reset)
      window.removeEventListener('pointerdown', reset)
      window.removeEventListener('keydown', reset)
      window.clearTimeout(timer.current)
    }
  }, [running, hold, listening])
  useEffect(() => () => window.clearTimeout(mediaClick.current), [])
  const seek = (value: number) => {
    const el = screen.current
    if (el && Number.isFinite(el.duration)) {
      el.currentTime = Math.min(el.duration, Math.max(0, value))
      update(el)
    }
  }
  function toggle() {
    const v = screen.current
    if (!v) return
    if (v.paused) playMedia(v).catch(() => error('Não foi possível reproduzir este arquivo.'))
    else pauseMedia(v)
  }
  function sound(n: number) {
    const v = screen.current
    if (!v) return
    const level = Math.min(1, Math.max(0, n))
    v.muted = level === 0
    mute(v.muted)
    if (level > 0) {
      v.volume = level
      volumeTo(level)
      localStorage.setItem('nagi.volume', String(level))
    }
  }
  const toggleMute = () => sound(muted ? volume : 0)
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented || e.isComposing ||
        document.querySelector('[role=dialog],dialog[open],.minipop,[role=menu],.reader[data-open-panel],.reader[data-utilities],.reader[data-preview]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,option,[contenteditable=true],[role=slider]'))
      )
        return
      if (!e.repeat) {
        if (e.code === 'KeyM') toggleMute()
        if (e.code === 'KeyA') cycle(true)
        if (e.code === 'KeyJ') cycle(false)
        if (e.code === 'KeyV') toggleSubs()
        if (e.code === 'KeyF' && !listening) full()
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        sound((muted ? 0 : volume) + (e.key === 'ArrowUp' ? 0.05 : -0.05))
      }
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))
      ) {
        e.preventDefault()
        if (!e.repeat) toggle()
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const jump = e.key === 'ArrowLeft' ? previous : next
        if (jump && !e.shiftKey) jump()
        else seek((screen.current?.currentTime ?? t) + (e.key === 'ArrowLeft' ? -5 : 5))
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  const native = src.startsWith('mpv:')
  const latest = useRef(update)
  latest.current = update
  const events=useRef({onEnd,onPlaying})
  events.current={onEnd,onPlaying}
  useEffect(() => {
    if (!native) return
    let armed=false
    const player = new Mpv(src.slice(4), nativeError, (v) => {
      d(v.duration)
      play(!v.paused)
      speedTo(v.playbackRate)
      if (v.duration) latest.current(v)
      if(!v.paused && !v.ended && !armed){armed=true;events.current.onPlaying()}
      if(v.ended && armed){armed=false;events.current.onEnd()}
    })
    screen.current = player
    document.documentElement.classList.add('native-video')
    player
      .start(track, start, volume, localStorage.getItem('nagi.filter') || 'off')
      .then(async()=>{
        if(screen.current!==player)return
        player.playbackRate=speed
        if(resume.current){resume.current=false;await playMedia(player)}
      })
      .catch((e) => nativeError(String(e)))
    return () => {
      pauseMedia(player)
      player.close()
      if (screen.current === player) screen.current = null
      document.documentElement.classList.remove('native-video')
    }
  }, [src])
  const attrs = {
    crossOrigin: 'anonymous' as const,
    src,
    ref: (node: HTMLMediaElement | null) => {
      screen.current = node
    },
    onRateChange: (e: SyntheticEvent<HTMLMediaElement>) => speedTo(e.currentTarget.playbackRate),
    onPlay: () => {play(true);onPlaying()},
    onEnded: onEnd,
    onPause: () => play(false),
    onLoadedMetadata: (e: SyntheticEvent<HTMLMediaElement>) => {
      const v = e.currentTarget
      if (Number.isFinite(v.duration)) {
        d(v.duration)
        v.volume = volume
        v.muted = muted
        v.playbackRate = speed
        v.currentTime = Math.min(v.duration, start)
        if (resume.current) {
          resume.current = false
          playMedia(v).catch(() => error('Pressione reproduzir para continuar.'))
        }
      }
    },
    onError: failed,
    onTimeUpdate: (e: SyntheticEvent<HTMLMediaElement>) => update(e.currentTarget),
  }
  const current = sections?.findIndex(s => s.start <= t && t < s.end) ?? -1
  const chapters = listening ? undefined : sections
  const length = duration || chapters?.at(-1)?.end || 1
  const [hover,hoverChapter]=useState<{at:number;pos:number}>()
  const pointed = hover && chapters?.find(s=>s.start<=hover.pos && hover.pos<s.end)
  const chapterLabel=(section:Section)=>section.label.replace(/^Chapter\s+0*(\d+)$/i,'Capítulo $1')
  const transport = (
    <div className="transport">
      <div className="line timeline">
        <span>{time(t)}</span>
        <div className="chapter-track" onPointerLeave={()=>hoverChapter(undefined)}
          onPointerMove={e=>{
            if(!chapters?.length) return
            const rect=e.currentTarget.getBoundingClientRect()
            const at=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))
            const pos=at*length
            hoverChapter({at,pos})
          }}>
          <input
            aria-label="Posição"
            type="range"
            min="0"
            step="0.05"
            max={duration || 1}
            value={t}
            onChange={(e) => seek(+e.target.value)}
            style={{
              background:
                'linear-gradient(to right,var(--accent) ' +
                (duration ? (t / duration) * 100 : 0) +
                '%,var(--line) 0)',
            }}
          />
            {!!chapters?.length && <>
            <div className="chapter-ticks" aria-hidden="true">
              {chapters.map(s=><i key={s.start} data-kind={s.type} style={{
                left:100*s.start/length+'%', width:100*(s.end-s.start)/length+'%',
                borderLeftWidth:s.start>0?2:0
              }}/>)}
            </div>
            {hover && <div className="chapter-tip" style={{left:'clamp(76px,'+100*hover.at+'%,100% - 76px)'}}>
              <b>{time(hover.pos)}</b>
              {pointed && <span>{chapterLabel(pointed)}{pointed.source==='estimate'?' · estimativa':''}</span>}
            </div>}
          </>}
        </div>
        <span>{time(duration)}</span>
      </div>
      <div className="buttons">
        <div className="line sound">
          <button
            className="icon"
            aria-label={!muted ? 'Silenciar' : 'Ativar áudio'}
            title="Som · M"
            onClick={toggleMute}
          >
            {!muted ? <Volume2 /> : <VolumeX />}
          </button>
          <input
            aria-label="Volume"
            type="range"
            min="0"
            step=".01"
            max="1"
            value={muted ? 0 : volume}
            onChange={(e) => sound(+e.target.value)}
          />
          {!listening && !!sections?.length && (
            <label className="chapter-jump" title={current>=0?'Ir para capítulo · '+chapterLabel(sections[current]):'Ir para capítulo'}>
              <Clapperboard size={16} />
              <span>{current>=0?chapterLabel(sections[current]):'Capítulos'}</span>
              <select aria-label="Ir para capítulo" value={current} onChange={e=>{
                const section = sections[Number(e.target.value)]
                if (section) (goToChapter ?? seek)(section.start)
              }}>
                <option disabled value={-1}>Capítulos</option>
                {sections.map((s,i)=><option key={s.start} value={i}>{time(s.start)} – {time(s.end)} · {chapterLabel(s)}{s.source==='estimate'?' (estimativa)':''}</option>)}
              </select>
            </label>
            )}
        </div>
        <div className="line center">
          {previous && (
            <button className="icon" title="Trecho anterior" onClick={previous}>
              <SkipBack />
            </button>
          )}
          <button className="icon" aria-label="Voltar 5 segundos" onClick={() => seek(t - 5)}>
            <RotateCcw />
          </button>
          <button className="startbtn" data-ng-default aria-label={running ? 'Pausar' : 'Reproduzir'} onClick={toggle}>
            {running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button className="icon" aria-label="Avançar 5 segundos" onClick={() => seek(t + 5)}>
            <RotateCw />
          </button>
          {next && (
            <button className="icon" title="Próximo trecho" onClick={next}>
              <SkipForward />
            </button>
          )}
        </div>
        <div className="player-actions">
          {!listening && (
            <>
              <button
                className="icon"
                onClick={toggleSubs}
                aria-pressed={subtitles}
                aria-label="Exibir legenda"
                title="Mostrar ou ocultar legenda · V"
              >
                <Captions />
              </button>
              <button
                className="icon tracks-toggle"
                onClick={tracks}
                aria-expanded={showing}
                aria-label="Áudio e legendas"
                title="Áudio e legendas · A / J"
              >
                <AudioLines />
                <span>Faixas</span>
              </button>
            </>
          )}
          <select
            aria-label="Velocidade"
            value={speed}
            onChange={(e) => {
              const v = +e.target.value
              if (screen.current) {
                if (screen.current instanceof HTMLMediaElement) screen.current.defaultPlaybackRate = v
                screen.current.playbackRate = v
              }
              speedTo(v)
            }}
          >
            {[0.5, 0.65, 0.75, 0.85, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((s) => (
              <option key={s} value={s}>
                {s.toLocaleString('pt-BR')}×
              </option>
            ))}
          </select>
          {!listening && (
            <button
              className="icon full-toggle"
              onClick={full}
              aria-label="Alternar tela cheia"
              title="Tela cheia · F"
            >
              <Maximize />
              <Minimize />
            </button>
          )}
        </div>
      </div>
    </div>
  )
  if (listening)
    return (
      <section className="listening">
        <audio {...attrs} />
        <div className="audio-cover" data-playing={running}>
          {cover?<img className="pq-cover-art" alt="" src={cover}/>:<>
          <Headphones/>
          <div aria-hidden="true">{[10,19,13,26,35,18,28,11,20,32,25,13,9].map((h,n)=><i key={n} style={{height:h,animationDelay:-n*.17+'s'}}/>)}</div>
          </>}
        </div>
        <h2>{title}</h2>
        {children}
        {transport}
      </section>
    )
  return (
    <section className={'cinema' + (idle && !hold && running ? ' faded' : '')}>
      {native ? (
        <div
          className="native-frame"
          aria-label="Vídeo mpv"
          onClick={(e) => {
            clearTimeout(mediaClick.current)
            if (e.detail < 2) mediaClick.current = window.setTimeout(toggle, 210)
          }}
          onDoubleClick={() => {
            clearTimeout(mediaClick.current)
            full()
          }}
        />
      ) : (
        <video
          {...attrs}
          playsInline
          onClick={(e) => {
            clearTimeout(mediaClick.current)
            if (e.detail < 2) mediaClick.current = window.setTimeout(toggle, 210)
          }}
          onDoubleClick={() => {
            clearTimeout(mediaClick.current)
            full()
          }}
        />
      )}
      {children}
      {transport}
    </section>
  )
}
