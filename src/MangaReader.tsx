import { useState, useEffect, useRef, type RefObject, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  Fullscreen,
  ScanText,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { call, notifyError } from './core'
import { locateBubble, type Layout } from './manga'
import type { Bubble } from './book'

type Page = { src: string; bubbles?: Bubble[] }
type Props = {
  id: string
  pages: Page[]
  index: number
  total: number
  isPdf: boolean
  image: RefObject<HTMLImageElement | null>
  canvas: RefObject<HTMLCanvasElement | null>
  boxes?: Layout
  move: (n: number) => void
  lookup: (
    text: string,
    offset: number,
    n: number,
    source: HTMLCanvasElement | HTMLImageElement,
    idx: number,
    target: import('./panelCrop').Target,
  ) => void
  msg: (message: string) => void
  children: ReactNode
}
const defaults = {
  rtl: true,
  fit: 'page',
  spread: false,
  upscale: false,
  contrast: 100,
  brightness: 100,
  paper: 'black',
}
function options() {
  try {
    return {
      ...defaults,
      ...(JSON.parse(localStorage.getItem('nagi.manga') || '{}') as Partial<typeof defaults>),
    }
  } catch {
    return defaults
  }
}
function useEnhanced(source: string | undefined, active: boolean, report: Props['msg']) {
  const [output, set] = useState({ src: '', url: '' })
  useEffect(() => {
    if (!active || !source) return
    const worker = new Worker(new URL('./upscale.worker.ts', import.meta.url), { type: 'module' })
    let url = '',
      alive = true
    worker.onmessage = (e) => {
      if (!alive) return
      if (typeof e.data === 'string') {
        report(e.data)
        return
      }
      url = URL.createObjectURL(e.data)
      set({ src: source, url })
    }
    worker.onerror = () => {
      if (alive) report('Não foi possível ampliar esta página.')
    }
    fetch(source)
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b))
      .then((bitmap) => {
        if (alive) worker.postMessage(bitmap, [bitmap])
        else bitmap.close()
      })
      .catch((e) => {
        if (alive) report(notifyError(e))
      })
    return () => {
      alive = false
      worker.terminate()
      if (url) URL.revokeObjectURL(url)
    }
  }, [active, source])
  return active && source === output.src ? output.url : source
}
export function MangaReader({
  id,
  pages,
  index,
  total,
  isPdf,
  image,
  canvas,
  boxes,
  move,
  lookup,
  msg,
  children,
}: Props) {
  const [config, set] = useState(options),
    [zoom, scale] = useState(1),
    [side, open] = useState<'ocr' | 'view' | ''>('')
  const [other, layout] = useState<Layout | null>(null),
    [idle, hide] = useState(false)
  const { rtl, fit, contrast, brightness, paper } = config
  const spread = !isPdf && config.spread,
    hasNext = spread && index + 1 < total
  const [src1, src2] = [
    useEnhanced(pages[index]?.src, config.upscale, msg),
    useEnhanced(pages[index + 1]?.src, config.upscale && hasNext, msg),
  ]
  const view = useRef<HTMLDivElement>(null),
    hover = useRef<{
      element: HTMLImageElement | HTMLCanvasElement
      x: number
      y: number
      n: number
    } | null>(null)
  const timer = useRef(0)
  function change(patch: Partial<typeof defaults>) {
    const v = { ...config, ...patch }
    set(v)
    localStorage.setItem('nagi.manga', JSON.stringify(v))
    scale(1)
  }
  const go = (n: number) => move(Math.min(total - 1, Math.max(0, n)))
  const turn = (step: number) => go(index + step * (spread ? 2 : 1))
  const enlarge = (n: number) => scale((v) => Math.min(4, Math.max(0.5, Math.round((v + n) * 10) / 10)))
  useEffect(() => {
    let live = true
    layout(null)
    hover.current = null
    view.current?.scrollTo({ top: 0, left: 0 })
    if (!hasNext) return
    const load = () =>
      call<Layout | null>('pageLayout', { work: id, page: index + 1 })
        .then((v) => {
          if (live) layout(v)
        })
        .catch((e) => msg(notifyError(e)))
    void load()
    const refresh = (event: Event) => {
      const v = (event as CustomEvent).detail
      if (v.work === id && v.page === index + 1) layout(v.layout)
    }
    window.addEventListener('nagi-page', refresh)
    return () => {
      live = false
      window.removeEventListener('nagi-page', refresh)
    }
  }, [id, index, hasNext])
  function inspect() {
    const h = hover.current
    if (!h || !h.element.isConnected || document.querySelector('[role=dialog]')) return
    const page = h.n === index ? boxes : other
    const el = h.element
    const hit = locateBubble(
      page?.bubbles || pages[h.n]?.bubbles || [],
      page?.width ?? (el instanceof HTMLImageElement ? el.naturalWidth : el.width),
      page?.height ?? (el instanceof HTMLImageElement ? el.naturalHeight : el.height),
      el.getBoundingClientRect(),
      h.x,
      h.y,
    )
    if (!hit) return
    lookup(hit.text, hit.offset, h.n, el, hit.index, {
      box:(page?.bubbles || pages[h.n]?.bubbles || [])[hit.index].box,
      width:page?.width ?? (el instanceof HTMLImageElement ? el.naturalWidth : el.width),
      height:page?.height ?? (el instanceof HTMLImageElement ? el.naturalHeight : el.height),
    })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if(e.isComposing)return
      if (e.key === 'Escape' && side && !document.querySelector('[role=dialog]')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        open('')
        return
      }
      if (e.key === 'Shift' && !e.repeat && !e.ctrlKey && !e.altKey) {
        inspect()
        return
      }
      if (
        e.defaultPrevented ||
        document.querySelector('[role=dialog]') ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        (e.target instanceof HTMLElement &&
          e.target.matches('input:not([type=checkbox]),textarea,select,[contenteditable]'))
      )
        return

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turn((e.key === 'ArrowLeft') === rtl ? 1 : -1)
      else if (e.key === 'PageDown') turn(1)
      else if (e.key === 'PageUp') turn(-1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(total - 1)
      else if (e.code === 'KeyF' && !e.repeat) window.dispatchEvent(new Event('nagi-fullscreen'))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  useEffect(() => {
    let t = 0
    function wake() {
      hide(false)
      clearTimeout(t)
      t = window.setTimeout(() => hide(true), 2200)
    }
    wake()
    window.addEventListener('pointermove', wake)
    window.addEventListener('keydown', wake)
    return () => {
      clearTimeout(t)
      clearTimeout(timer.current)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [index])
  const events = (n: number) => ({
    onPointerMove: (e: React.PointerEvent<HTMLImageElement | HTMLCanvasElement>) => {
      hover.current = { element: e.currentTarget, x: e.clientX, y: e.clientY, n }
      clearTimeout(timer.current)
      if (e.shiftKey && !e.buttons) timer.current = window.setTimeout(inspect, 115)
    },
    onPointerLeave: () => {
      hover.current = null
      clearTimeout(timer.current)
    },
    onClick: (e: React.MouseEvent<HTMLImageElement | HTMLCanvasElement>) => {
      if (e.shiftKey || !window.matchMedia('(hover: hover)').matches) {
        hover.current = { element: e.currentTarget, x: e.clientX, y: e.clientY, n }
        inspect()
        return
      }
      const r = view.current!.getBoundingClientRect(),
        x = (e.clientX - r.left) / r.width
      if (zoom === 1 && fit === 'page' && (x < 0.3 || x > 0.7)) turn(x < 0.3 === rtl ? 1 : -1)
    },
  })
  const backward = rtl ? 1 : -1
  return (
    <div className={'manga-stage ' + (idle && !side ? 'quiet ' : '') + paper}>
      <div
        className="manga-scroll"
        ref={view}
        onWheel={(e) => {
          if (e.ctrlKey) enlarge(e.deltaY < 0 ? 0.2 : -0.2)
        }}
      >
        <div
          className={'manga-sheet fit-' + fit}
          style={{
            width: zoom * 100 + '%',
            height: zoom * 100 + '%',
            filter: 'brightness(' + brightness + '%) contrast(' + contrast + '%)',
            flexDirection: rtl ? 'row-reverse' : 'row',
          }}
        >
          {isPdf ? (
            <canvas ref={canvas} {...events(index)} />
          ) : (
            <img
              src={src1}
              ref={image}
              alt={'Página ' + (index + 1)}
              draggable={false}
              {...events(index)}
            />
          )}
          {hasNext && (
            <img src={src2} alt={'Página ' + (index + 2)} draggable={false} {...events(index + 1)} />
          )}
        </div>
      </div>
      <div className="manga-bar">
        <button
          title={rtl ? 'Próxima página' : 'Página anterior'}
          disabled={rtl ? index + (hasNext ? 2 : 1) >= total : index === 0}
          onClick={() => turn(backward)}
        >
          <ArrowLeft />
        </button>
        <span>
          {index + 1}
          {hasNext ? '–' + (index + 2) : ''} / {total}
        </span>
        <input
          dir={rtl ? 'rtl' : 'ltr'}
          type="range"
          min="1"
          max={total}
          value={index + 1}
          aria-label="Página"
          onChange={(e) => go(+e.target.value - 1)}
        />
        <button
          title={rtl ? 'Página anterior' : 'Próxima página'}
          disabled={rtl ? index === 0 : index + (hasNext ? 2 : 1) >= total}
          onClick={() => turn(-backward)}
        >
          <ArrowRight />
        </button>
        <button title="Reduzir" onClick={() => enlarge(-0.2)}>
          <ZoomOut />
        </button>
        <button onClick={() => scale(1)}>{Math.round(zoom * 100)}%</button>
        <button title="Ampliar" onClick={() => enlarge(0.2)}>
          <ZoomIn />
        </button>
        {!isPdf && (
          <button title="Página dupla" aria-pressed={spread} onClick={() => change({ spread: !spread })}>
            <Columns2 />
          </button>
        )}
        <button
          title="Texto e correções"
          aria-pressed={side === 'ocr'}
          onClick={() => open(side === 'ocr' ? '' : 'ocr')}
        >
          <ScanText /> OCR
        </button>
        <button
          title="Ajustes do mangá"
          aria-pressed={side === 'view'}
          onClick={() => open(side === 'view' ? '' : 'view')}
        >
          <SlidersHorizontal />
        </button>
        <button title="Tela cheia" onClick={() => window.dispatchEvent(new Event('nagi-fullscreen'))}>
          <Fullscreen />
        </button>
      </div>
      {side === 'ocr' && children}
      {side === 'view' && (
        <aside className="manga-options stack">
          <h3>Leitura de mangá</h3>
          <label>
            Sentido
            <select
              value={rtl ? 'rtl' : 'ltr'}
              onChange={(e) => change({ rtl: e.target.value === 'rtl' })}
            >
              <option value="rtl">Direita para esquerda</option>
              <option value="ltr">Esquerda para direita</option>
            </select>
          </label>
          <label>
            Ajustar
            <select value={fit} onChange={(e) => change({ fit: e.target.value })}>
              <option value="page">Página inteira</option>
              <option value="width">Largura</option>
              <option value="height">Altura</option>
            </select>
          </label>
          <label>
            Fundo
            <select value={paper} onChange={(e) => change({ paper: e.target.value })}>
              <option value="black">Preto</option>
              <option value="gray">Cinza</option>
              <option value="cream">Papel</option>
            </select>
          </label>
          {!isPdf && (
            <label className="line">
              <input
                type="checkbox"
                checked={config.upscale}
                onChange={(e) => change({ upscale: e.target.checked })}
              />
              Ampliar 2× com nitidez
            </label>
          )}
          <label>
            Contraste · {contrast}%
            <input
              type="range"
              min="65"
              max="165"
              value={contrast}
              onChange={(e) => change({ contrast: +e.target.value })}
            />
          </label>
          <label>
            Brilho · {brightness}%
            <input
              type="range"
              min="50"
              max="150"
              value={brightness}
              onChange={(e) => change({ brightness: +e.target.value })}
            />
          </label>
          <small>
            Posicione o cursor sobre um balão e pressione Shift para consultar. Use ← e → para virar as
            páginas.
          </small>
          <button className="secondary" onClick={() => change(defaults)}>
            Restaurar padrão
          </button>
        </aside>
      )}
    </div>
  )
}
