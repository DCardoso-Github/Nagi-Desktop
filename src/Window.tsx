import { useState, useEffect, useRef, type ReactElement } from 'react'
import { installFocus } from './focusInput.js'
import { openHub } from './focusHub.js'
import { call } from './core'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  Menu,
  ChevronLeft,
  ChevronRight,
  Search,
  Sun,
  Moon,
  Maximize,
  Minimize,
  Minus,
  Square,
  Copy,
  X,
  ArrowUpRight,
  BookOpen,
  Layers3,
} from 'lucide-react'
import * as Tooltip from '@radix-ui/react-tooltip'
import logo from '../src-tauri/icons/128x128.png'
import { Modal, iconOf } from './ui'
import { notifyError, type Data, type Work } from './core'
export function Tip({ title, children }: { title: string; children: ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={8} className="tip">
          {title}
          <Tooltip.Arrow />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
export function WindowBar({
  back,
  forward,
  navigation,
  central,
  palette,
  capture,
  reading,
  video,
  msg,
}: {
  back?: () => void
  forward?: () => void
  navigation?: ReactElement
  central?: () => void
  capture?: () => void
  palette: () => void
  reading: boolean
  video: boolean
  msg: (s: string) => void
}) {
  const win = isTauri() ? getCurrentWindow() : null
  const showCentral = central ?? (()=>openHub({
    area:reading?'library':'study',
    dispatch:destination=>void call('toolWindow',{page:'Central',destination}).catch(e=>msg(notifyError(e)))
  }))
  const current = useRef(showCentral)
  current.current=showCentral
  useEffect(()=>installFocus({
    menu:()=>current.current(),
    back:()=>{
      const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')
      if(dialog){
        if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close()
      }else (document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))
    },
  }),[])
  const [max, m] = useState(false),
    [full, f] = useState(false),
    [themes, setThemes] = useState<Record<string, boolean>>({})
  const themeKey = 'theme'
  const light = themes[themeKey] ?? localStorage.getItem(themeKey) === 'light'
  const l = (value: boolean) => setThemes({ ...themes, [themeKey]: value })
  const run = (fn: () => Promise<unknown> | undefined) => fn()?.catch((e) => msg(notifyError(e)))
  async function update() {
    if (win) {
      m(await win.isMaximized())
      f(await win.isFullscreen())
    }
  }
  const fullscreen = () =>
    run(async () => {
      if (document.fullscreenElement) await document.exitFullscreen()
      if (win) await win.setFullscreen(!(await win.isFullscreen()))
      await update()
    })
  useEffect(() => {
    if (!win || !video) return
    let disposed = false
    const entering = win.isFullscreen().then(async (before) => {
      if (!disposed && !before) await win.setFullscreen(true)
      if (!disposed) await update()
      return before
    })
    entering.catch((e) => msg(notifyError(e)))
    return () => {
      disposed = true
      run(async () => {
        const before = await entering
        if ((await win.isFullscreen()) !== before) await win.setFullscreen(before)
        await update()
      })
    }
  }, [video])
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === themeKey) l(event.newValue === 'light')
    }
    window.addEventListener('storage', sync)
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
    localStorage.setItem(themeKey, light ? 'light' : 'dark')
    return () => window.removeEventListener('storage', sync)
  }, [light, themeKey])
  useEffect(() => {
    run(update)
    const resize = () => run(update)
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if (
        !reading &&
        e.altKey &&
        !document.querySelector('[role=dialog]') &&
        ['ArrowRight', 'ArrowLeft'].includes(e.key)
      ) {
        e.preventDefault()
        ;(e.key === 'ArrowLeft' ? back : forward)?.()
      }
      if (e.key === 'F11') {
        e.preventDefault()
        if (!e.repeat) fullscreen()
      }
      if (
        e.key === 'Escape' &&
        full &&
        !document.querySelector('[role=dialog]') &&
        !document.fullscreenElement
      ) {
        e.preventDefault()
        fullscreen()
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'k' && !reading) {
        e.preventDefault()
        if (!document.querySelector('[role=dialog]')) palette()
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('nagi-fullscreen', fullscreen)
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('nagi-fullscreen', fullscreen)
      window.removeEventListener('resize', resize)
    }
  })
  const tool = (title: string, icon: ReactElement, fn: () => void, cls = '') => (
    <Tip title={title}>
      <button className={'chrome ' + cls} onClick={fn} aria-label={title}>
        {icon}
      </button>
    </Tip>
  )
  useEffect(() => {
    document.documentElement.classList.toggle('immersive', full && reading)
  }, [full, reading])
  return (
    <div className="titlebar" data-tauri-drag-region>
      <button className="brand ng-brand" aria-label="Menu lateral" aria-haspopup="dialog" title="Menu lateral · Ctrl Shift B" onClick={showCentral}>
        <img src={logo} alt="" />
        Nagi <Menu size={18}/>
      </button>
      {!reading && (back || forward || capture) && (
        <div className="journey">
          <button title="Voltar" aria-label="Voltar" disabled={!back} className="chrome" onClick={back}>
            <ChevronLeft />
          </button>
          <button
            aria-label="Avançar"
            title="Avançar"
            disabled={!forward}
            className="chrome"
            onClick={forward}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      {!reading && navigation}
      <div className="actions">
        {!reading && capture && tool('Buscar · Ctrl K', <Search/>, palette)}
        {!reading && capture && tool('Capturas da imersão', <Layers3 />, capture)}
        {import.meta.env.VITE_NAGI_LOCAL === '1' &&
          <span className="local-profile" title="Perfil local de desenvolvimento">Local</span>}
        {tool(light ? 'Tema escuro' : 'Tema claro', light ? <Moon /> : <Sun />, () => l(!light))}
        {tool(
          full ? 'Sair da tela cheia · F11' : 'Tela cheia · F11',
          full ? <Minimize /> : <Maximize />,
          fullscreen,
        )}
        <i />
        {tool('Minimizar', <Minus />, () => run(() => win?.minimize()))}
        {tool(max ? 'Restaurar' : 'Maximizar', max ? <Copy /> : <Square />, () =>
          run(async () => {
            if (full) await win?.setFullscreen(false)
            await win?.toggleMaximize()
            await update()
          }),
        )}
        {tool('Fechar janela', <X />, () => run(() => win?.close()), 'quit')}
      </div>
    </div>
  )
}
export function Finder({
  commands,
  db,
  close,
  open,
  find,
}: {
  commands: { name: string; keys: string; run: () => void }[]
  db: Data
  close: () => void
  open: (w: Work) => void
  find: (tab: 'Cartões' | 'Dicionários' | 'Biblioteca', q: string) => void
}) {
  const [q, change] = useState('')
  const key = q.trim().toLowerCase()
  const works = db.works
    .filter((w) =>
      [w.title, w.metadata ? JSON.parse(w.metadata).alt : ''].join(' ').toLowerCase().includes(key),
    )
    .slice(0, 5)
  const cards = key
    ? db.cards
        .filter((c) => [c.term, c.reading, c.definition].join(' ').toLowerCase().includes(key))
        .slice(0, 3)
    : []
  const [active, setActive] = useState(0)
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  const matches = commands.filter((x) => norm(x.name).includes(norm(key))).slice(0, key ? 8 : 5)
  const results = [
    ...(!key?[{label:'Trechos',badge:'Buscar nas obras',run:()=>find('Biblioteca','frases'),Icon:Search}]:[]),
    ...matches.filter(x=>!!key||x.name!=='Trechos').map((x) => ({
      label: x.name,
      badge: x.keys,
      run: () => {
        close()
        x.run()
      },
      Icon: ArrowUpRight,
    })),
    ...works.map((w) => ({ label: w.title, badge: w.kind, run: () => open(w), Icon: iconOf(w.kind) })),
    ...cards.map((c) => ({
      label: c.term,
      badge: c.definition.slice(0, 30),
      run: () => find('Cartões', c.term),
      Icon: Layers3,
    })),
    ...(key
      ? [
          {
            label: 'Trechos com “' + q.trim() + '”',
            badge: 'Biblioteca',
            run: () => find('Biblioteca', 'frases:' + q.trim()),
            Icon: Search,
          },
          {
            label: 'Consultar “' + q.trim() + '”',
            badge: 'Dicionário',
            run: () => find('Dicionários', q.trim()),
            Icon: BookOpen,
          },
        ]
      : []),
  ]
  return (
    <Modal title="Busca rápida" close={close}>
      <div className="search">
        <Search />
        <input
          autoFocus
          value={q}
          aria-label="Buscar obras, palavras e comandos"
          placeholder="Buscar obras, palavras e comandos"
          onChange={(e) => {
            change(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              results[active]?.run()
            }
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              const n = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
              setActive(n)
              document.getElementById('quick-' + n)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
      </div>
      <div className="command-items results">
        {results.map(({ Icon, label, badge, run }, i) => (
          <button
            id={'quick-' + i}
            key={i}
            onClick={run}
            onPointerMove={() => setActive(i)}
            aria-pressed={active === i}
          >
            <Icon />
            <span className="grow">{label}</span>
            {badge && <small>{badge}</small>}
          </button>
        ))}
      </div>
      <small className="key-hint">
        <kbd>↑</kbd>
        <kbd>↓</kbd> Navegar <kbd>Enter</kbd> Abrir <kbd>Esc</kbd> Fechar
      </small>
    </Modal>
  )
}
