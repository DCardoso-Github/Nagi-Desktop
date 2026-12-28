import { playMedia, pauseMedia } from './audioFocus'
import { visibleParagraph } from './readerContext'
import { useEffect, useLayoutEffect, useState, useRef, type RefObject, type ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  AudioLines,
  LocateFixed,
  RotateCcw,
  RotateCw,
  Headphones,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { Listen } from './ui'
import { time, type Cue } from './core'
type Props = {
  lines: string[]
  i: number
  page: (n: number) => void
  track: (n: number) => void
  typography: string
  font: number
  vertical: boolean
  cover: string
  image: RefObject<HTMLImageElement | null>
  layout?: { chapters: { title: string; line: number }[]; art: Record<number, string[]> }
  furigana: boolean
  padding: number
  focusLine: boolean
  clickable: (text: string, line: number) => ReactNode
  narration?: (Cue | undefined)[]
  activeAudio: string
  sample: (start: number, end: number) => void
  msg: (message: string) => void
}
export function NovelReader({
  lines,
  i,
  page,
  track,
  typography,
  font,
  vertical,
  cover,
  image,
  layout,
  furigana,
  padding,
  focusLine,
  clickable,
  narration,
  activeAudio,
  sample,
  msg,
}: Props) {
  const chunk = 64,
    first = Math.floor(i / chunk) * chunk
  const scroller = useRef<HTMLDivElement>(null)
  const paged = useRef<number | undefined>(undefined)
  const resting = useRef(0)
  const pending = useRef(0)
  const offset = (el: HTMLDivElement) => (vertical ? el.scrollLeft : el.scrollTop)
  function rememberVisible() {
    const el = scroller.current
    if (!el || Math.abs(offset(el) - resting.current) < 1) return
    resting.current = offset(el)
    const rects = Array.from(el.children, (c) => c.getBoundingClientRect())
    const n = visibleParagraph(rects, el.getBoundingClientRect(), vertical)
    if (n >= 0 && first + n !== i) {
      paged.current = first + n
      // Passive scrolling should never seek an attached audiobook.
      track(first + n)
    }
  }
  function turn(direction: number) {
    const el = scroller.current
    if (!el) return
    const extent = vertical ? el.clientWidth : el.clientHeight
    const pos = vertical ? -el.scrollLeft : el.scrollTop
    const last = (vertical ? el.scrollWidth : el.scrollHeight) - extent
    if (direction > 0 ? pos < last - 2 : pos > 2) {
      const target = Math.max(0, Math.min(last, pos + direction * extent * 0.92))
      if (vertical) el.scrollLeft = -target
      else el.scrollTop = target
      const box = el.getBoundingClientRect()
      const nearest = [...el.children].find((child) => {
        const rect = child.getBoundingClientRect()
        return vertical
          ? rect.left < box.right - 20 && rect.right <= box.right + 2
          : rect.top >= box.top - 2
      })
      if (nearest) {
        const n = Number(nearest.id.slice(4))
        if (Number.isInteger(n) && n !== i) {
          paged.current = n
          page(n)
        }
      }
    } else if (direction > 0 && first + chunk < lines.length) page(first + chunk)
    else if (direction < 0 && first) page(first - 1)
  }
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (paged.current !== i) {
      document
        .getElementById('seg-' + i)
        ?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    }
    paged.current = undefined
    resting.current = offset(el)
    return () => cancelAnimationFrame(pending.current)
  }, [i, vertical, font, lines, furigana, padding, typography])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector('[role=dialog],.minipop,.reader-look,.reader[data-utilities],.reader[data-preview]') ||
        e.ctrlKey ||
        e.altKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      const step =
        e.key === 'PageDown'
          ? chunk
          : e.key === 'PageUp'
            ? -chunk
            : e.key === (vertical ? 'ArrowLeft' : 'ArrowDown')
              ? 1
              : e.key === (vertical ? 'ArrowRight' : 'ArrowUp')
                ? -1
                : 0
      if (step) {
        e.preventDefault()
        if (Math.abs(step) === chunk) turn(Math.sign(step))
        else page(Math.max(0, Math.min(lines.length - 1, i + step)))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [page, i, lines.length, vertical])
  return (
    <section className="pages novel-view">
      {cover && <img ref={image} hidden src={cover} alt="Capa" />}
      <div
        ref={scroller}
        onScroll={() => {
          cancelAnimationFrame(pending.current)
          pending.current = requestAnimationFrame(rememberVisible)
        }}
        className={'readingtext ' + (vertical ? 'vertical ' : '') + (focusLine ? 'spotline' : '')}
        style={{
          fontSize: font,
          width: vertical ? 100 - padding * 2 + '%' : undefined,
          maxWidth: !vertical ? 100 - padding * 2 + '%' : undefined,
        }}
        onWheel={(e) => {
          const el = scroller.current
          if (vertical && el && Math.abs(e.deltaX) < Math.abs(e.deltaY) && !e.ctrlKey) {
            el.scrollLeft -= e.deltaY
          }
        }}
      >
        {lines.slice(first, first + chunk).map((line, rel) => {
          const n = first + rel
          return (
            <div
              key={n}
              id={'seg-' + n}
              aria-current={n === i ? 'true' : undefined}
              className={n === i ? 'current' : ''}
              onClick={() => page(n)}
            >
              {layout?.art[n]?.map((src) => (
                <img
                  key={src}
                  src={src}
                  loading="lazy"
                  alt="Ilustração do capítulo"
                  style={{
                    display: 'block',
                    maxWidth: '90%',
                    maxHeight: '44vh',
                    objectFit: 'contain',
                  }}
                />
              ))}
              {clickable(line, n)}
              {narration?.[n] && activeAudio && (
                <button
                  className="icon"
                  title="Ouvir trecho"
                  onClick={(e) => {
                    e.stopPropagation()
                    sample(narration[n]!.s, narration[n]!.e)
                  }}
                >
                  <Play />
                </button>
              )}
            </div>
          )
        })}
      </div>
      {lines.length > 1 && (
        <div className="book-edge">
          <button
            className="icon"
            aria-label="Página anterior"
            title="Página anterior · Page Up"
            onClick={() => turn(-1)}
          >
            {vertical ? <ChevronRight /> : <ChevronLeft />}
          </button>
          <button
            className="icon"
            aria-label="Próxima página"
            title="Próxima página · Page Down"
            onClick={() => turn(1)}
          >
            {vertical ? <ChevronLeft /> : <ChevronRight />}
          </button>
        </div>
      )}
      {lines[i] && !activeAudio && (
        <div className="line center speech-only">
          {!activeAudio && <Listen file="" phrase={lines[i]} msg={msg} label="Frase" generated={1} />}
        </div>
      )}
    </section>
  )
}
export function BookBar({
  chapter,
  synced,
  audio,
  children,
  follow,
  toggle,
  pending,
  review,
  go,
  msg,
}: {
  chapter: string
  synced: boolean
  audio: string
  children: ReactNode
  follow: boolean
  toggle: () => void
  pending: number
  review: () => void
  go: (n: number) => void
  msg: (s: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [on, play] = useState(false),
    [at, seek] = useState(0),
    [end, length] = useState(0),
    [rate, speed] = useState(1),
    [vol, volume] = useState(1)
  const priorVolume = useRef(1)
  useEffect(() => {
    function arrow(e: KeyboardEvent) {
      if (!['ArrowLeft','ArrowRight'].includes(e.key) || e.defaultPrevented || e.isComposing ||
        e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role=dialog],.minipop,[role=menu],.reader[data-open-panel],.reader[data-utilities],.reader[data-preview]') ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true],[role=slider]'))) return
      const el = ref.current?.querySelector('audio')
      if (!el) return
      e.preventDefault()
      const dir = e.key === 'ArrowRight' ? 1 : -1
      if (e.shiftKey || !synced) el.currentTime = Math.max(0,el.currentTime+dir*5)
      else go(dir)
    }
    window.addEventListener('keydown',arrow,true)
    return () => window.removeEventListener('keydown',arrow,true)
  },[go,synced])
  function gain(v: number) {
    const el = ref.current?.querySelector('audio')
    if (!el) return
    el.volume = v
    if (v) priorVolume.current = v
    volume(v)
  }
  function skip(seconds: number) {
    const el = ref.current?.querySelector('audio')
    if (el && end) el.currentTime = Math.max(0, Math.min(end, el.currentTime + seconds))
  }
  function togglePlay() {
    const el = ref.current?.querySelector('audio')
    if (!el) return
    if (el.paused) playMedia(el).catch(() => msg('Não foi possível tocar a narração.'))
    else pauseMedia(el)
  }
  useEffect(() => {
    const el = ref.current?.querySelector('audio')
    if (!el) return
    el.volume = vol
    el.playbackRate = rate
    const update = () => {
      play(!el.paused)
      seek(el.currentTime)
      length(Number.isFinite(el.duration) ? el.duration : 0)
    }
    const keys = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('[role=dialog],.minipop,.reader-look') ||
        (e.target instanceof HTMLElement && e.target.matches('input,select,textarea,button')) ||
        e.ctrlKey ||
        e.altKey
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) togglePlay()
      }
    }
    const events = ['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked', 'ended']
    events.forEach((name) => el.addEventListener(name, update))
    update()
    window.addEventListener('keydown', keys)
    return () => {
      events.forEach((name) => el.removeEventListener(name, update))
      window.removeEventListener('keydown', keys)
    }
  }, [audio])
  return (
    <div ref={ref} className="book-player">
      {children}
      <div className="book-status">
        <Headphones />
        <span title={chapter}>{chapter}</span>
        <small>{synced ? (follow ? 'Acompanhando o texto' : 'Leitura livre') : 'Audiobook'}</small>
      </div>
      <div className="narration-seek">
        <small>{time(at)}</small>
        <input
          aria-label="Posição da narração"
          type="range"
          min={0}
          max={end}
          step={0.1}
          value={at}
          disabled={!end}
          aria-valuetext={time(at)}
          style={{
            background:
              'linear-gradient(to right,var(--accent) ' +
              (end ? (at / end) * 100 : 0) +
              '%,var(--line) 0)',
          }}
          onChange={(e) => {
            ref.current!.querySelector('audio')!.currentTime = +e.target.value
            seek(+e.target.value)
          }}
        />
        <small>{time(end)}</small>
      </div>
      <div className="book-transport">
        {synced && (
          <button className="icon" title="Frase anterior" onClick={() => go(-1)}>
            <ChevronLeft />
          </button>
        )}
        <button
          className="icon skip-book"
          aria-label="Voltar 10 segundos"
          title="Voltar 10 segundos"
          onClick={() => skip(-10)}
        >
          <RotateCcw />
          <span>10</span>
        </button>
        <button className="book-play" data-ng-default aria-label={on ? 'Pausar' : 'Ouvir narração'} onClick={togglePlay}>
          {on ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <button
          className="icon skip-book"
          aria-label="Avançar 10 segundos"
          title="Avançar 10 segundos"
          onClick={() => skip(10)}
        >
          <RotateCw />
          <span>10</span>
        </button>
        {synced && (
          <button className="icon" title="Próxima frase" onClick={() => go(1)}>
            <ChevronRight />
          </button>
        )}
      </div>
      <div className="book-sound">
        <button
          className="icon"
          title="Silenciar ou restaurar som"
          aria-label={vol ? 'Silenciar' : 'Ativar áudio'}
          onClick={() => gain(vol ? 0 : priorVolume.current)}
        >
          {vol ? <Volume2 /> : <VolumeX />}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={vol}
          aria-label="Volume da narração"
          onChange={(e) => gain(+e.target.value)}
        />
      </div>
      <div className="book-actions">
        <select
          aria-label="Velocidade da narração"
          value={rate}
          onChange={(e) => {
            ref.current!.querySelector('audio')!.playbackRate = +e.target.value
            speed(+e.target.value)
          }}
        >
          {[0.6, 0.75, 0.85, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
        {synced && (
          <button
            className="icon"
            aria-label="Acompanhar narração"
            title="Acompanhar narração"
            aria-pressed={follow}
            onClick={toggle}
          >
            <LocateFixed />
          </button>
        )}
        {pending > 0 && (
          <button className="issue-count" title="Conferir trechos" onClick={review}>
            <AudioLines />
            {pending}
          </button>
        )}
      </div>
    </div>
  )
}
