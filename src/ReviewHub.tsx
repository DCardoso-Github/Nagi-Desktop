import { Exchange, ExchangeButton } from './Exchange'
import { ListeningPractice } from './ListeningPractice'
import { Reinforce } from './LibraryExamples'
import { Headphones } from 'lucide-react'
import { useCardTrash } from './CardTrash'
import {
  Plus,
  PencilLine,
  CheckCheck,
  BookOpenCheck,
  Sparkles,
  Brain,
  CalendarClock,
  Trash2,
  CalendarRange,
  ListOrdered,
  PanelTop,
  SlidersVertical,
  Copy,
  Save,
  RotateCcw,
} from 'lucide-react'
import { reviewPanel } from './plannerPanels'
import { url as clipUrl } from './core'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowDownToLine,
  ChevronRight,
  Layers3,
  ListFilter,
  Search,
  Settings2,
  SlidersHorizontal,
  SquareStack,
} from 'lucide-react'
import { call, notifyError, num, type Card, type Data } from './core'
import { deckGroups } from './deckGroups'
import { eligible } from './reviewQueue'
import { Modal, type Services } from './ui'
import { movePreferences, usePreference } from './preferences'

import { openMenu } from './ContextMenu'
import { scheduled, optionsFor, type DeckOptions } from './deckOptions'
export function counts(cards: Iterable<Card>, db: Data, now: number) {
  let fresh = 0,
    learning = 0,
    due = 0
  for (const card of cards) {
    if (!eligible(card, db.instant, now)) continue
    if (!card.reps) fresh++
    else if (card.stability < 1) learning++
    else due++
  }
  return [fresh, learning, due]
}
export function QueueSummary({ total }: { total: number[] }) {
  return (
    <>
      <div className="review-bar">
        {total.map((n, i) => (
          <i key={i} hidden={!n} style={{ flex: n }} />
        ))}
      </div>
      <div className="review-figures">
        {(
          [
            ['Novos', Sparkles],
            ['Aprendendo', Brain],
            ['A revisar', CalendarClock],
          ] as const
        ).map(([label, Icon], i) => (
          <div key={label}>
            <span>
              <Icon />
              {label}
            </span>
            <b>{num(total[i])}</b>
          </div>
        ))}
      </div>
    </>
  )
}

type Nav = (route: 'Revisão' | 'Cartões' | 'Configurações', seed?: string) => void
function Options({
  db,
  deck,
  close,
  go,
  rename,
}: {
  rename: (s: string) => void
  db: Data
  deck: string
  close: () => void
  go: Nav
}) {
  const [pane, choose] = useState(0)
  const [copied, setCopied] = useState('')
  const panels = [
    [CalendarRange, 'Limites', 'Dia e sessão'],
    [ListOrdered, 'Ordem de estudo', 'Fila e prioridade'],
    [PanelTop, 'Apresentação', 'Frente e áudio'],
    [SlidersVertical, 'Gerenciar', deck ? 'Baralho e opções' : 'Cartões e agenda'],
  ] as const
  const [, save] = usePreference<DeckOptions | null>(db, 'deck-options.' + deck, null)
  const [options, change] = useState(() => optionsFor(db, deck))
  return (
    <Modal wide title={deck ? 'Opções de ' + deck : 'Opções de todos os baralhos'} close={close}>
      <form
        className="stack deck-tuning deck-preferences"
        onSubmit={(e) => {
          e.preventDefault()
          save(options)
          close()
        }}
      >
        <nav aria-label="Configurações do baralho">
          {panels.map(([Icon, title, detail], i) => (
            <button type="button" key={title} aria-pressed={i === pane} onClick={() => choose(i)}>
              <Icon />
              <span>
                {title}
                <small>{detail}</small>
              </span>
            </button>
          ))}
        </nav>
        <section hidden={pane !== 0} className="deck-limits">
          <h3>
            <CalendarRange /> Limites diários e sessão
          </h3>
          <p>
            {deck
              ? 'Ajuste o ritmo de estudo deste baralho.'
              : 'Estes limites valem para cada baralho que usa as opções padrão.'}
          </p>
          <div>
            {(
              [
                ['newDaily', 'Novos por dia'],
                ['reviewDaily', 'Revisões por dia'],
                ['limit', 'Por sessão'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min={0}
                  max={99999}
                  onInvalid={() => choose(0)}
                  value={options[key] ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => change({ ...options, [key]: +e.target.value })}
                />
              </label>
            ))}
          </div>
          <small>
            Use zero para deixar um limite em aberto. A contagem diária de cada baralho recomeça à
            meia-noite.
          </small>
        </section>
        <section hidden={pane !== 1}>
          <h3>
            <ListOrdered /> Ordem de estudo
          </h3>
          <div className="deck-pair">
            <label>
              Ordem da fila
              <select
                value={options.order || 'due'}
                onChange={(e) => change({ ...options, order: e.target.value as DeckOptions['order'] })}
              >
                <option value="due">Revisões primeiro</option>
                <option value="new">Novos primeiro</option>
                <option value="mix">Intercalar</option>
              </select>
            </label>
            <label>
              Cartões novos
              <select
                value={options.newOrder || 'old'}
                onChange={(e) =>
                  change({ ...options, newOrder: e.target.value as DeckOptions['newOrder'] })
                }
              >
                <option value="old">Mais antigos primeiro</option>
                <option value="recent">Mais recentes primeiro</option>
                <option value="shuffle">Aleatória por dia</option>
              </select>
            </label>
          </div>
          <div className="deck-pair">
            <label>
              Prioridade das revisões
              <select
                value={options.reviewOrder || 'risk'}
                onChange={(e) =>
                  change({ ...options, reviewOrder: e.target.value as DeckOptions['reviewOrder'] })
                }
              >
                <option value="risk">Risco de esquecimento</option>
                <option value="oldest">Maior atraso</option>
                <option value="weak">Menor estabilidade</option>
              </select>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!options.burySiblings}
                onChange={(e) => change({ ...options, burySiblings: e.target.checked })}
              />
              Adiar cartões do mesmo termo e leitura para outro dia
            </label>
          </div>
        </section>
        <section hidden={pane !== 2}>
          <h3>
            <PanelTop /> Apresentação do cartão
          </h3>
          <label className="toggle">
            <input
              type="checkbox"
              checked={options.autoplay !== false}
              onChange={(e) => change({ ...options, autoplay: e.target.checked })}
            />
            Reproduzir palavra e frase ao revelar o verso
          </label>
          <label>
            Frente do cartão
            <select
              value={options.writing == null ? 'auto' : String(options.writing)}
              onChange={(e) =>
                change({
                  ...options,
                  writing: e.target.value === 'auto' ? undefined : e.target.value === 'true',
                })
              }
            >
              <option value="auto">Conforme o modelo</option>
              <option value="false">Palavra em japonês</option>
              <option value="true">Leitura para treinar a escrita</option>
            </select>
          </label>
        </section>
        <section hidden={pane !== 3}>
          <h3>
            <SlidersVertical /> Gerenciar baralho
          </h3>
          <div className="deck-more">
            <button
              type="button"
              className="secondary"
              onClick={() => go('Cartões', deck ? 'deck:' + deck : '')}
            >
              <Search />
              Explorar cartões
            </button>
            <button type="button" className="secondary" onClick={() => go('Configurações', 'review')}>
              <Settings2 />
              Agendamento
            </button>
            {deck && (
              <button type="button" className="secondary" onClick={() => rename(deck)}>
                <PencilLine /> Renomear ou mover
              </button>
            )}
          </div>
          {deck && deckGroups(db).names.some((n) => n !== deck) && (
            <label>
              <span>
                <Copy /> Copiar opções de
              </span>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    change(optionsFor(db, e.target.value))
                    setCopied(e.target.value)
                  }
                }}
              >
                <option value="">Selecionar baralho…</option>
                {deckGroups(db)
                  .names.filter((n) => n !== deck)
                  .map((n) => (
                    <option key={n}>{n}</option>
                  ))}
              </select>
            </label>
          )}
        </section>
        <footer>
          {copied && <small role="status">Opções de {copied} copiadas para edição</small>}
          <button
            className="textbtn"
            type="button"
            onClick={() => {
              if (deck) {
                save(null)
                close()
              } else {
                change({ limit: 0 })
                setCopied('')
              }
            }}
          >
            <RotateCcw />
            {deck ? 'Herdar opções padrão' : 'Restaurar padrão'}
          </button>
          <button className="primary" type="submit">
            <Save /> Salvar
          </button>
        </footer>
      </form>
    </Modal>
  )
}
export function ReviewHub({ api, now, go }: { api: Services; now: number; go: Nav }) {
  const { db } = api
  const [importing, showImport] = useState(false)
  const [practice, listen] = useState(false)
  const [reinforce, openReinforcement] = useState(false)
  const planner=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(planner.current)reviewPanel(planner.current,{
      cards:db.cards,examples:db.examples,reviews:db.reviews,now,
      eligible:c=>eligible(c,db.instant,now),audio:ex=>clipUrl(ex.voice)
    })
  },[db])
  const [outgoing, exportDeck] = useState<string>()
  const { openTrash, removeDeck, modal } = useCardTrash(api)
  const [rename, setRename] = useState<string>()
  const [name, setName] = useState('')
  const [error, fail] = useState('')
  const [saving, hold] = useState(false)
  const changeName = (s: string) => {
    edit(undefined)
    setName(s)
    setRename(s)
    fail('')
  }
  const [target, edit] = useState<string>()
  const [query, search] = useState('')
  const { names, groups } = deckGroups(db)
  const available = useMemo(
    () => new Set(scheduled(db, db.cards, now, optionsFor(db, ''))),
    [db, now, target],
  )
  const statsFor = (cards: Iterable<Card>) =>
    counts(
      [...cards].filter((c) => available.has(c)),
      db,
      now,
    )
  const rows = useMemo(
    () =>
      names.map((name) => ({
        name,
        stats: statsFor(groups.get(name)!),
        size: groups.get(name)!.size,
      })),
    [db, now, available],
  )
  const visible = rows.filter((x) => x.name.toLowerCase().includes(query.trim().toLowerCase()))
  const [collapsed, toggle] = useState<string[]>([])
  const total = statsFor(db.cards)
  const pending = total.reduce((a, b) => a + b, 0)
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const answers = db.reviews.filter((r) => r.stamp >= midnight && r.stamp <= now).length
  const folders = new Map<string, typeof visible>()
  for (const row of visible) {
    const root = row.name.split('::')[0]
    if (!folders.has(root)) folders.set(root, [])
    folders.get(root)!.push(row)
  }
  return (
    <section className="deck-home">
      {modal}
      {practice && <ListeningPractice db={db} close={()=>listen(false)}/>}
      {reinforce && <Reinforce api={api} close={()=>openReinforcement(false)}/>}
      {outgoing && <Exchange api={api} initial={outgoing} close={() => exportDeck(undefined)} />}
      {importing && (
        <Modal title="Importar cartões" close={() => showImport(false)}>
          <div className="deck-sources">
            {(
              [
                [
                  'anki',
                  ArrowDownToLine,
                  'Importar do Anki',
                  'Abra um arquivo .apkg e confira os campos e as mídias.',
                ],
                [
                  'packs',
                  Archive,
                  'Baralhos prontos',
                  'Escolha um conjunto de vocabulário ou gramática.',
                ],
                ['web', Search, 'Buscar cartões', 'Encontre cartões para complementar o baralho.'],
              ] as const
            ).map(([id, Icon, title, description]) => (
              <button
                key={id}
                aria-label={title}
                onClick={() => {
                  showImport(false)
                  go('Cartões', id)
                }}
              >
                <Icon />
                <span>
                  <b>{title}</b>
                  <small>{description}</small>
                </span>
                <ChevronRight />
              </button>
            ))}
            <ExchangeButton api={api} />
          </div>
        </Modal>
      )}
      <div className="review-day">
        <section>
          <div className="review-today">
            <BookOpenCheck /> Sessão de hoje
          </div>
          <h2>
            {pending
              ? num(pending) + (pending === 1 ? ' cartão disponível' : ' cartões disponíveis')
              : db.cards.length
                ? 'Revisão em dia'
                : 'Comece seu primeiro baralho'}
          </h2>
          <div className="line wrap">
            {db.cards.length ? (
              <button className="primary" onClick={() => go('Revisão', 'all')}>
                <ListFilter /> Revisão personalizada
              </button>
            ) : (
              <button className="primary" onClick={() => showImport(true)}>
                <ArrowDownToLine />
                Importar cartões
              </button>
            )}
            <button className="secondary" onClick={() => go('Cartões')}>
              <SquareStack /> Explorar cartões
            </button>
            {!!db.cards.length && <button className="secondary" onClick={()=>listen(true)}>
              <Headphones/> Treinar escuta
            </button>}
            {!!db.cards.length && <button className="secondary" onClick={()=>openReinforcement(true)}>
              <Brain/> Reforçar vocabulário
            </button>}
          </div>
        </section>
        <section className="review-breakdown">
          <div className="line spread wrap">
            <b>Fila de estudo</b>
            <small>
              <CheckCheck /> {num(answers)} {answers === 1 ? 'resposta' : 'respostas'} hoje
            </small>
          </div>
          <QueueSummary total={total} />
        </section>
      </div>
      <div ref={planner}/>
      <div className="line wrap deck-caption">
        <h2>
          Baralhos <small>{names.length}</small>
        </h2>
        <button className="textbtn" onClick={() => changeName('')}>
          <Plus /> Criar baralho
        </button>
        <button className="textbtn" onClick={() => showImport(true)}>
          <ArrowDownToLine /> Importar
        </button>
        <button className="textbtn" onClick={() => edit('')}>
          <Settings2 /> Opções
        </button>
        <button
          onClick={openTrash}
          className="icon"
          aria-label="Lixeira dos cartões"
          title="Lixeira dos cartões"
        >
          <Trash2 />
        </button>
        <label className="deck-search">
          <Search />
          <input
            type="search"
            placeholder="Buscar baralho"
            aria-label="Buscar baralho"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      <div className="deck-table">
        <div className="deck-line deck-thead">
          <span>Baralho</span>
          <span>Novos</span>
          <span>Aprendendo</span>
          <span>A revisar</span>
          <span />
        </div>
        {[...folders].map(([folder, children]) => {
          const grouped = children.some((x) => x.name !== folder)
          const expanded = !!query.trim() || !collapsed.includes(folder)
          const all = new Set<Card>()
          if (grouped) for (const { name } of children) for (const c of groups.get(name)!) all.add(c)
          return (
            <Fragment key={folder}>
              {grouped && (
                <div
                  className="deck-line deck-folder"
                  onContextMenu={(e) =>
                    openMenu(e, [
                      {
                        name: 'Explorar sub-baralhos',
                        Icon: Search,
                        run: () => go('Cartões', 'deck:' + folder),
                      },
                      { name: 'Opções do grupo', Icon: SlidersHorizontal, run: () => edit(folder) },
                      { name: 'Renomear ou mover', run: () => changeName(folder) },
                      { name: 'Exportar baralho', Icon: Archive, run: () => exportDeck(folder) },
                      removeDeck(folder),
                    ])
                  }
                >
                  <button
                    className="deck-name"
                    aria-expanded={expanded}
                    disabled={!!query.trim()}
                    onClick={() =>
                      toggle(expanded ? [...collapsed, folder] : collapsed.filter((x) => x !== folder))
                    }
                  >
                    <ChevronRight />
                    <b>{folder}</b>
                    <small>{children.length}</small>
                  </button>
                  {statsFor(all).map((n, i) => (
                    <b className={n ? 'col-' + i : 'none'} key={i}>
                      {num(n)}
                    </b>
                  ))}
                </div>
              )}
              {expanded &&
                children.map(({ name, stats, size }) => (
                  <div
                    className="deck-line"
                    key={name}
                    onContextMenu={(e) =>
                      openMenu(e, [
                        {
                          name: 'Revisar baralho',
                          Icon: Layers3,
                          run: () => go('Revisão', 'deck:' + name),
                        },
                        {
                          name: 'Explorar cartões',
                          Icon: Search,
                          run: () => go('Cartões', 'deck:' + name),
                        },
                        { name: 'Opções do baralho', Icon: SlidersHorizontal, run: () => edit(name) },
                        { name: 'Renomear ou mover', run: () => changeName(name) },
                        { name: 'Exportar baralho', Icon: Archive, run: () => exportDeck(name) },
                        removeDeck(name),
                      ])
                    }
                  >
                    <button
                      className={grouped ? 'deck-name child' : 'deck-name'}
                      aria-label={name}
                      data-origin={'deck:' + name}
                      onClick={() => go('Revisão', 'deck:' + name)}
                    >
                      <span className="deck-mark">
                        <Layers3 />
                      </span>
                      <span>
                        <b>
                          {name === folder
                            ? name
                            : name.slice(folder.length + 2).replaceAll('::', ' › ')}
                        </b>
                        <small>
                          {num(size)} {size === 1 ? 'cartão' : 'cartões'}
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                    {stats.map((n, i) => (
                      <b key={i} className={n ? 'col-' + i : 'none'}>
                        {num(n)}
                      </b>
                    ))}
                    <button
                      className="icon"
                      aria-label={'Opções de ' + name}
                      title="Opções do baralho"
                      onClick={() => edit(name)}
                    >
                      <SlidersHorizontal />
                    </button>
                  </div>
                ))}
            </Fragment>
          )
        })}
        {!visible.length && (
          <p>
            {names.length
              ? 'Nenhum baralho encontrado.'
              : 'Importe um baralho ou crie cartões durante a imersão.'}
          </p>
        )}
        {!query && !!names.length && (
          <div className="deck-line deck-total">
            <button className="textbtn" onClick={() => go('Revisão', 'all')}>
              Todos os cartões <ChevronRight />
            </button>
            {total.map((n, i) => (
              <b key={i}>{num(n)}</b>
            ))}
          </div>
        )}
      </div>
      {rename !== undefined && (
        <Modal title={rename ? 'Renomear ou mover' : 'Criar baralho'} close={() => setRename(undefined)}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              hold(true)
              try {
                await call('deck', { name, old: rename })
                if (rename)
                  try {
                    movePreferences(db, rename, name.trim())
                  } catch {
                    api.msg('Baralho movido. Confira os atalhos e limites locais.')
                  }
                await api.refresh()
                setRename(undefined)
              } catch (e) {
                fail(notifyError(e))
              } finally {
                hold(false)
              }
            }}
          >
            <label>
              Nome do baralho
              <input
                autoFocus
                required
                placeholder="Minhas obras::Novels"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <small>Use :: entre os nomes para criar um sub-baralho.</small>
            {!!name.trim() && (
              <div className="review-path">
                <Layers3 /> {name.trim().split('::').join(' › ')}
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={saving || !name.trim() || name === rename}>
              Salvar
            </button>
          </form>
        </Modal>
      )}
      {target !== undefined && (
        <Options rename={changeName} db={db} go={go} deck={target} close={() => edit(undefined)} />
      )}
    </section>
  )
}
