import { defaults, MangaPreferences } from './MangaPreferences'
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
  series?: string
  previewOrigin?: number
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
function options(scope="") {
  try {
    return {
      ...defaults,
      ...(JSON.parse(localStorage.getItem('nagi.manga'+scope) || localStorage.getItem('nagi.manga') || '{}') as Partial<typeof defaults>),
    }
  } catch {
    return defaults
  }
}
function useEnhanced(
  source: string | undefined,
  active: boolean,
  report: Props['msg'],
  method: string,
  sharpness: number,
) {
  const [output, set] = useState({ src: '', url: '', mode: '' })
  const mode = method + sharpness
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
      set({ src: source, url, mode })
    }
    worker.onerror = () => {
      if (alive) report('Não foi possível ampliar esta página.')
    }
    fetch(source)
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b))
      .then((bitmap) => {
        if (alive) worker.postMessage({ image: bitmap, method, sharpness }, [bitmap])
        else bitmap.close()
      })
      .catch((e) => {
        if (alive) report(notifyError(e))
      })
    return () => {
      alive = false
      worker.terminate()
      if (url) URL.revokeObjectURL(url)
      set({ src: '', url: '', mode: '' })
    }
  }, [active, source, mode])
  return active && mode === output.mode && source === output.src ? output.url : source
}
export function MangaReader({
  series='',id,previewOrigin,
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
  const [config, set] = useState(()=>options(series)),
    [zoom, scale] = useState(1),
    [side, open] = useState<'ocr' | 'view' | ''>('')
  const [other, layout] = useState<Layout | null>(null),
    [idle, hide] = useState(false)
  const { rtl, fit, contrast, brightness, paper } = config
  const spread = !isPdf && config.spread,
    hasNext = spread && index + 1 < total
  const [src1, src2] = [
    useEnhanced(pages[index]?.src, config.upscale, msg, config.method, config.sharpness),
    useEnhanced(pages[index + 1]?.src, config.upscale && hasNext, msg, config.method, config.sharpness),
  ]
  const view = useRef<HTMLDivElement>(null),
    hover = useRef<{
      element: HTMLImageElement | HTMLCanvasElement
      x: number
      y: number
      n: number
    } | null>(null)
  const timer = useRef(0)
  const scroll = useRef({left:0,top:0})
  const savedView = useRef<{index:number;zoom:number;left:number;top:number} | null>(null)
  useEffect(()=>{
    if(previewOrigin!=null && !savedView.current){
      savedView.current={index:previewOrigin,zoom,...scroll.current}
    }
  },[previewOrigin,zoom])
  function change(patch: Partial<typeof defaults>) {
    const v = { ...config, ...patch }
    set(v)
    localStorage.setItem('nagi.manga'+series, JSON.stringify(v))
    if (patch.fit || patch.spread !== undefined) scale(1)
  }
  const go = (n: number) => move(Math.min(total - 1, Math.max(0, n)))
  const turn = (step: number) => go(index + step * (spread ? 2 : 1))
  const enlarge = (n: number) => scale((v) => Math.min(4, Math.max(0.5, Math.round((v + n) * 10) / 10)))
  useEffect(() => {
    let live = true
    const saved = savedView.current
    if (saved && previewOrigin == null && index === saved.index) {
      scale(saved.zoom)
      requestAnimationFrame(()=>{if(live)view.current?.scrollTo({left:saved.left,top:saved.top})})
    } else if (previewOrigin != null || !saved) {
      if (!config.rememberZoom) scale(1)
      view.current?.scrollTo({ top: 0, left: 0 })
    }
    if(previewOrigin == null)savedView.current=null
    layout(null)
    hover.current = null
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
  }, [id, index, hasNext, previewOrigin])
  function inspect() {
    const h = hover.current
    if (side || !h || !h.element.isConnected || document.querySelector('[role=dialog]')) return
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
      box: (page?.bubbles || pages[h.n]?.bubbles || [])[hit.index].box,
      width: page?.width ?? (el instanceof HTMLImageElement ? el.naturalWidth : el.width),
      height: page?.height ?? (el instanceof HTMLImageElement ? el.naturalHeight : el.height),
    })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || document.querySelector('.reader[data-utilities],.reader[data-preview],.minipop,dialog[open]')) return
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

      if (side === 'view') return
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
      if (config.hide) t = window.setTimeout(() => hide(true), 2200)
    }
    wake()
    window.addEventListener('nagi-wake-reader', wake)
    window.addEventListener('pointermove', wake)
    window.addEventListener('keydown', wake)
    return () => {
      clearTimeout(t)
      clearTimeout(timer.current)
      window.removeEventListener('nagi-wake-reader', wake)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [index, config.hide, side])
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
      if (config.tap && zoom === 1 && fit === 'page' && (x < 0.3 || x > 0.7))
        turn(x < 0.3 === rtl ? 1 : -1)
    },
  })
  const backward = rtl ? 1 : -1
  return (
    <div className={'manga-stage ' + (idle && !side ? 'quiet ' : '') + paper}>
      <div
        className="manga-scroll"
        ref={view}
        onScroll={e=>{ scroll.current={left:e.currentTarget.scrollLeft,top:e.currentTarget.scrollTop} }}
        onWheel={(e) => {
          if (e.ctrlKey) enlarge(e.deltaY < 0 ? 0.2 : -0.2)
        }}
      >
        <div
          className={'manga-sheet fit-' + fit}
          style={{
            width: zoom * 100 + '%',
            height: zoom * 100 + '%',
            gap: spread ? config.gap : 0,
            filter:
              'brightness(' +
              brightness +
              '%) contrast(' +
              contrast +
              '%)' +
              (config.gray ? ' grayscale(1)' : '') +
              (config.invert ? ' invert(1)' : ''),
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
        <button aria-label="Restaurar zoom" onClick={() => scale(1)}>{Math.round(zoom * 100)}%</button>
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
        <MangaPreferences config={config} change={change} pdf={isPdf} close={() => open('')} />
      )}
    </div>
  )
}
