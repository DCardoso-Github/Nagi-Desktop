import { useRef, useState, useEffect, useMemo, type ReactNode } from 'react'
import {
  Pin,
  PinOff,
  ChevronRight,
  X,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  Maximize2,
  Minimize2,
  Layers3,
  Check,
  Plus,
} from 'lucide-react'
import { type Services, Modal, High } from './ui'
import { deckGroups } from './deckGroups'
import { type Data } from './core'
import { CardExplorer, type Location } from './CardExplorer'
import { type Pin as Link, shiftItem, choosePin } from './navigation'
import { usePreference } from './preferences'
import { titleOf } from './Shelves'

export function Dock({
  db,
  name,
  area,
  close,
  children,
  pinned,
  onPin,
  detach,
}: {
  db: Data
  name: string
  area: string
  close: () => void
  children: ReactNode
  pinned: boolean
  onPin: (v: boolean) => void
  detach?: () => void
}) {
  const [width, resize] = usePreference(db, 'width.' + area, 340)
  const [large, expand] = useState(false)
  const frame = useRef<HTMLElement>(null)
  const clamp = (n: number) => Math.round(Math.min(520, Math.max(288, n)))
  useEffect(() => {
    const origin = document.activeElement as HTMLElement
    const key = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('[role=dialog]') &&
        (frame.current?.contains(document.activeElement) || !pinned || large || innerWidth < 1150)
      ) {
        e.preventDefault()
        if (large) expand(false)
        else close()
      }
    }
    window.addEventListener('keydown', key)
    if (!pinned || innerWidth < 1150) frame.current?.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('keydown', key)
      if (origin?.isConnected && document.activeElement === document.body)
        origin.focus({ preventScroll: true })
    }
  }, [large, pinned])
  return (
    <div
      className={'dock-wrap ' + (pinned && !large ? 'docked ' : '') + (large ? 'enlarged' : '')}
      style={{ width }}
    >
      <button aria-label={'Fechar ' + name} className="dock-scrim" onClick={close} tabIndex={-1} />
      <aside className="dock-body" tabIndex={-1} ref={frame} aria-label={name}>
        <div
          role="separator"
          aria-label="Largura do painel"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuenow={width}
          aria-valuemin={288}
          aria-valuemax={520}
          className="dock-edge"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              resize(clamp((frame.current?.getBoundingClientRect().right ?? innerWidth) - e.clientX))
          }}
          onKeyDown={(e) => {
            if (['ArrowLeft', 'ArrowRight'].includes(e.key))
              resize(clamp(width + (e.key === 'ArrowLeft' ? 24 : -24)))
          }}
        />
        <header className="line">
          <h2 className="grow">{name}</h2>
          <button
            className="icon"
            title={pinned ? 'Desafixar' : 'Fixar painel'}
            aria-pressed={pinned}
            onClick={() => {
              expand(false)
              onPin(!pinned)
            }}
          >
            {pinned ? <PinOff /> : <Pin />}
          </button>
          <button
            className="icon"
            title={large ? 'Restaurar painel' : 'Expandir painel'}
            onClick={() => expand(!large)}
          >
            {large ? <Minimize2 /> : <Maximize2 />}
          </button>
          {detach && (
            <button
              className="icon"
              title="Abrir capturas em outra janela"
              aria-label="Abrir capturas em outra janela"
              onClick={detach}
            >
              <ExternalLink />
            </button>
          )}
          <button className="icon" title="Fechar painel" onClick={close}>
            <X />
          </button>
        </header>
        <div className="dock-content">{children}</div>
      </aside>
    </div>
  )
}
export const mediaSections = ['Todas', 'Vídeos', 'Mangás', 'Novels', 'Áudio']
const targets: Link[] = [
  ...mediaSections.slice(1).map((label) => ({ label, tab: 'Biblioteca', seed: 'tipo:' + label })),
  ...['Cartões', 'Revisão', 'Dicionários', 'Configurações'].map((tab) => ({
    label: tab === 'Revisão' ? 'Revisar' : tab,
    tab,
    seed: '',
  })),
  { label: 'Buscar frases', tab: 'Buscar frases', seed: '' },
  { label: 'Importar Anki', tab: 'Cartões', seed: 'anki' },
]
const actions = [
  ['consult', 'Consultar cartões'],
  ['prepare', 'Preparar revisão'],
  ['start', 'Iniciar revisão'],
]
function deckLink(label: string, action: string) {
  return {
    label,
    tab: action === 'consult' ? 'Cartões' : 'Revisão',
    seed: (action === 'start' ? 'start:' : 'deck:') + label,
  }
}
export function Shortcuts({
  db,
  pins,
  save,
  close,
}: {
  db: Data
  pins: Link[]
  save: (a: Link[]) => void
  close: () => void
}) {
  const { names, groups } = deckGroups(db)
  const [deck, set] = useState(names[0] ?? '')
  const [action, choose] = useState('consult')
  const toggle = (t: Link) =>
    pins.some((p) => p.label === t.label)
      ? save(pins.filter((p) => p.label !== t.label))
      : save(choosePin(pins, t))
  return (
    <Modal title="Personalizar atalhos" close={close}>
      <div className="pin-editor">
        {pins.map((p, i) => {
          const isDeck = /^(deck|start):/.test(p.seed)
          return (
            <div className="line" key={p.label}>
              <b className="grow">
                {p.label}
                {isDeck && !groups.has(p.label) && <small>Indisponível</small>}
              </b>
              {isDeck && (
                <select
                  aria-label={'Ação de ' + p.label}
                  value={
                    p.tab === 'Cartões' ? 'consult' : p.seed.startsWith('start:') ? 'start' : 'prepare'
                  }
                  onChange={(e) => save(choosePin(pins, deckLink(p.label, e.target.value)))}
                >
                  {actions.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="icon"
                disabled={!i}
                title="Subir"
                onClick={() => save(shiftItem(pins, i, -1))}
              >
                <ArrowUp />
              </button>
              <button
                className="icon"
                disabled={i === pins.length - 1}
                title="Descer"
                onClick={() => save(shiftItem(pins, i, 1))}
              >
                <ArrowDown />
              </button>
              <button className="icon" title="Remover atalho" onClick={() => toggle(p)}>
                <X />
              </button>
            </div>
          )
        })}
        <h3>Páginas</h3>
        <div className="line wrap">
          {targets.map((t) => (
            <button
              key={t.label}
              className="secondary"
              aria-pressed={pins.some((p) => p.label === t.label)}
              onClick={() => toggle(t)}
            >
              {pins.some((p) => p.label === t.label) ? <Check /> : <Plus />}
              {t.label}
            </button>
          ))}
        </div>
        {!!names.length && (
          <>
            <h3>Baralho</h3>
            <div className="line wrap">
              <select
                value={deck}
                aria-label="Fixar baralho"
                className="grow"
                onChange={(e) => set(e.target.value)}
              >
                {names.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select
                aria-label="Ação do atalho"
                value={action}
                onChange={(e) => choose(e.target.value)}
              >
                {actions.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <button
                className="secondary"
                onClick={() => save(choosePin(pins, deckLink(deck, action)))}
              >
                <Pin />
                Fixar
              </button>
            </div>
          </>
        )}
        <button className="primary" onClick={close}>
          Concluir
        </button>
      </div>
    </Modal>
  )
}
export function Captures({
  api,
  filter,
  select,
}: {
  api: Services
  filter: string
  select: (value: string) => void
}) {
  const { db } = api
  const [entry, show] = useState<Location>()
  const rows = useMemo(() => {
    const cards = new Map(db.cards.map((c) => [c.id, c])),
      examples = new Map(db.examples.map((e) => [e.id, e])),
      works = new Map(db.works.map((w) => [w.id, w]))
    return (db.captures ?? []).flatMap((r) => {
      const e = examples.get(r.example),
        card = e && cards.get(e.card),
        work = e && works.get(e.work)
      return e && card ? [{ e, card, work, session: r.session }] : []
    })
  }, [db])
  const current = rows.some((r) => r.e.work === filter) ? filter : ''
  const visible = rows.filter((r) => !current || r.e.work === current)
  const works = Array.from(new Map(rows.map((r) => [r.e.work, r.work])).entries())
  return (
    <>
      <div className="capture-controls">
        <select aria-label="Obra das capturas" value={current} onChange={(e) => select(e.target.value)}>
          <option value="">Todas as obras</option>
          {works.map(([id, w]) => (
            <option key={id} value={id}>
              {w ? titleOf(w) : id}
            </option>
          ))}
        </select>
        <small>
          {visible.length} {visible.length === 1 ? 'captura' : 'capturas'}
        </small>
      </div>
      <div className="capture-list">
        {!visible.length && <p>Os cartões criados durante a imersão aparecerão aqui.</p>}
        {visible.map(({ e, card, work, session }) => (
          <button
            key={e.id}
            data-session={session}
            aria-haspopup="dialog"
            onClick={() =>
              show({
                card,
                example: deckGroups(db)
                  .examples(card, '', '')
                  .findIndex((x) => x.id === e.id),
              })
            }
          >
            <span className="line">
              <b lang="ja">{card.term}</b>
              <small lang="ja">{card.reading}</small>
              <ChevronRight aria-hidden="true" className="capture-open" />
            </span>
            <span lang="ja">
              <High ex={e} />
            </span>
            <small>
              <Layers3 />
              {work ? titleOf(work) : card.deck}
            </small>
          </button>
        ))}
      </div>
      {entry && <CardExplorer api={api} entry={entry} grouped={false} close={() => show(undefined)} />}
    </>
  )
}
