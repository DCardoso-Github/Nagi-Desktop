import frequencyCredits from '../THIRD_PARTY/Shiberu-2026.txt?raw'
import { deckStats } from './deckStats.js'
import { queueTitle } from './studySession'
import { Exchange } from './Exchange'
import { CardSources } from './CardSources'
import { Play } from 'lucide-react'
import { sessionEstimate } from './practiceSession'
import { useCardTrash } from './CardTrash'
import {
  Plus,
  PencilLine,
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
import { Fragment, useMemo, useState } from 'react'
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
import { dailyUsage, scheduled, optionsFor, orderNew, type DeckOptions } from './deckOptions'
import { defaultTiming, parentDeck, timingSource } from './deckTiming'
import { forecast } from './studyPlan'
import './deckTiming.css'
export function counts(cards: Iterable<Card>, db: Data, now: number) {
  const targets = new Map<string, number>()
  let fresh = 0,
    learning = 0,
    due = 0
  for (const card of cards) {
    if (!eligible(card, db.instant, now, targets)) continue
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
function ReviewWeek({ db, deck, exact=false }: { db: Data; deck: string; exact?:boolean }) {
  const days = useMemo(() => {
    const selected = deck ? db.cards.filter(c=>c.deck===deck || (!exact && c.deck.startsWith(deck+'::'))) : db.cards
    return forecast(selected, [], Date.now()).days
  }, [db.cards,deck,exact])
  const max = Math.max(1,...days.map(d=>d.reviews))
  const total = days.reduce((sum,d)=>sum+d.reviews,0)
  return <aside className="deck-week">
    <header><b>Próximos 7 dias</b><span>{num(total)} {total===1?'vencimento':'vencimentos'}</span></header>
    <ol>{days.map(({date,reviews},i)=><li key={+date} title={date.toLocaleDateString('pt-BR')}>
      <b>{num(reviews)}</b>
      <i style={{height: (4 + 36 * reviews / max) + 'px'}}/>
      <span>{i?date.toLocaleDateString('pt-BR',{weekday:'short'}).replace('.',''):'Hoje'}</span>
    </li>)}</ol>
    <p>Hoje inclui os cartões atrasados. A fila pode variar com o Instant.</p>
  </aside>
}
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
    [Brain, 'Memória', 'FSRS e reaprendizagem'],
    [SlidersVertical, 'Gerenciar', deck ? 'Baralho e opções' : 'Cartões e agenda'],
  ] as const
  const [stored, save] = usePreference<DeckOptions | null>(db, 'deck-options.' + deck, null)
  const [options, change] = useState(() => ({
    ...optionsFor(db, deck), timing: deck ? stored?.timing : undefined,
  }))
  const newPreview=useMemo(()=>deck?orderNew(db.cards.filter(c=>c.deck===deck&&!c.reps&&!c.suspended&&(c.deferred??0)<=Date.now()),options,Date.now()):[],[db,deck,options])
  const parent = timingSource(parentDeck(deck))
  const inherited = parent?.timing ?? defaultTiming(db)
  const timing = options.timing ?? inherited
  return (
    <Modal wide title={deck ? 'Opções de ' + deck : 'Padrões dos baralhos'} close={close}>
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
              ? (stored?'Limites próprios deste baralho.':'Limites herdados. Ao salvar, este baralho passa a ter opções próprias.')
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
                {deck && <small>Padrão · {optionsFor(db, parentDeck(deck))[key] || 'sem limite'}</small>}
                <input
                  type="number"
                  min={0}
                  max={9999}
                  onInvalid={() => choose(0)}
                  value={options[key] ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => change({ ...options, [key]: +e.target.value })}
                />
              </label>
            ))}
          </div>
          <p>Zero deixa o limite em aberto. A contagem recomeça à meia-noite.</p>
          <ReviewWeek db={db} deck={deck}/>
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
            {(['newOrder','newTie'] as const).map((key)=>{
              const first=key==='newOrder', dir=first?'newReverse':'tieReverse'
              const val=options[key] || (first?'old':'')
              return <label key={key}>{first?'Cartões novos':'Desempate'}
                <select value={val} onChange={e=>change({...options,[key]:e.target.value||undefined,[dir]:false,...(first&&options.newTie===e.target.value?{newTie:undefined}:{})})}>
                  {!first&&<option value="">Sem desempate</option>}
                  {Object.entries({jlpt:'JLPT · N5 a N1',frequency:'Mais frequentes primeiro',old:'Mais antigos primeiro',recent:'Mais recentes primeiro',shuffle:'Aleatória por dia'}).filter(([k])=>first||k!==(options.newOrder||'old')).map(([k,name])=><option key={k} value={k}>{name}</option>)}
                </select>
                {(val==='jlpt'||val==='frequency')&&<span><input type="checkbox" checked={!!options[dir]} onChange={e=>change({...options,[dir]:e.target.checked})}/> Inverter sentido</span>}
              </label>
            })}
            {deck&&<div className="nagi-preview"><b>Ordem dos novos antes dos limites</b><p>{newPreview.slice(0,5).map(c=>c.term).join(' → ')||'Nenhum novo disponível'}</p><small>{newPreview.filter(c=>c.level).length} com nível · {newPreview.filter(c=>c.frequency).length} com frequência · {newPreview.length} novos</small></div>}
            <details className="ng-credits">
              <summary>Como funciona a frequência</summary>
              <p>Usamos a lista Shiberu 2026, adaptada para o Nagi. A posição 1 é a mais frequente. Grafias associadas compartilham a posição. Casos sem correspondência segura ficam no fim do grupo.</p>
              <pre>{frequencyCredits}</pre>
            </details>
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
                <option value="hard">Maior dificuldade</option>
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
          <h3><Brain/> Memória e agendamento</h3>
          <div className="deck-target">
            <strong>{timing.retention}%</strong>
            <div><b>Meta de retenção</b>
              <p>{options.timing?'Personalizada neste baralho':parent?'Herdada de '+parent.name:'Padrão geral'}</p>
            </div>
          </div>
          {deck ? <label className="toggle">
            <input type="checkbox" checked={!!options.timing}
              onChange={e=>change({...options,timing:e.target.checked?{...inherited}:undefined})}/>
            Personalizar agendamento deste baralho
          </label> : <button type="button" className="secondary" onClick={()=>go('Configurações','review')}>
            <Settings2/> Editar padrão geral
          </button>}
          <div className="deck-numbers">
            {([['retention','Retenção (%)',75,98],['maximum','Máximo (dias)',1,36500],['retry','Após erro (min)',1,1440]] as const)
              .map(([key,label,min,max])=><label key={key}>{label}
                <input type="number" disabled={!options.timing} required min={min} max={max}
                  value={timing[key] || ''} onFocus={e=>e.target.select()} onInvalid={()=>choose(3)}
                  onChange={e=>change({...options,timing:{...timing,[key]:+e.target.value}})}/>
              </label>)}
          </div>
          <small>Aumentar a retenção costuma exigir mais revisões. O limite em dias vale para acertos. Após um erro, o cartão volta no intervalo em minutos. As datas já gravadas são preservadas.</small>
        </section>
        <section hidden={pane !== 4}>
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
              Gerenciar cartões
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
                    change({...optionsFor(db, e.target.value), timing:timingSource(e.target.value)?.timing})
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
                change({ limit: 0, timing: undefined })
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
export function ReviewHub({ api, now, go, start, paused, resume, selection }: {
  selection:string
  api: Services; now: number; go: Nav; start: (deck:string) => void
  paused?: {id:string;deck:string;time:number;done:number;reps:number}; resume:()=>void
}) {
  const { db } = api
  const [importing, showImport] = useState(false)
  const [manage, tools] = useState(false)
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
  const [offset, turn] = useState(0)
  const deck = groups.has(selection) ? selection : ''
  const cards = deck ? [...groups.get(deck)!] : db.cards
  const opts = optionsFor(db, deck)
  const breakdown = useMemo(() => deck ? counts(scheduled(db,cards,now,opts),db,now) : total,[deck,available])
  const blocked = !breakdown.some(Boolean) && cards.some(c=>eligible(c,db.instant,now))
  const pending = breakdown.reduce((a, b) => a + b, 0)
  const summary = useMemo(()=>deckStats(cards,db.reviews,now),[db,deck,now])
  const usage=useMemo(()=>deck?dailyUsage(db,now).totals.get(deck):undefined,[db,deck,now])
  const beforeLimits=useMemo(()=>deck?cards.filter(c=>eligible(c,db.instant,now)).length:0,[db,deck,now])
  const slots=(limit?:number,n=0)=>limit?num(Math.max(0,limit-n)):'sem limite'
  const answers = summary.today
  const limit = deck ? opts.limit : 0
  const count = limit ? Math.min(limit, pending) : pending
  const ids=useMemo(()=>new Set(cards.map(c=>c.id)),[db,deck])
  const estimate = useMemo(() => sessionEstimate(deck ? db.reviews.filter(r=>ids.has(r.card)) : db.reviews, now, count), [db, deck, now, count])
  const folders = new Map<string, typeof visible>()
  const pageSize = 8
  const page = Math.min(offset,Math.max(0,Math.ceil(visible.length/pageSize)-1))
  for (const row of visible.slice(page*pageSize,(page+1)*pageSize)) {
    const root = row.name.split('::')[0]
    if (!folders.has(root)) folders.set(root, [])
    folders.get(root)!.push(row)
  }
  return (
    <section className="deck-home ng-study">
      {modal}
      {outgoing && <Exchange api={api} initial={outgoing} close={() => exportDeck(undefined)} />}
      {importing && <CardSources api={api} close={()=>showImport(false)} navigate={id=>go('Cartões',id)}/>}
      {manage && <Modal title="Gerenciar baralhos" close={()=>tools(false)}>
        <div className="v1-menu">
          <button onClick={()=>{tools(false);changeName('')}}><Plus/> Criar baralho</button>
          <button onClick={()=>{tools(false);edit('')}}><Settings2/> Opções gerais</button>
          <button onClick={()=>{tools(false);showImport(true)}}><ArrowDownToLine/> Importar e exportar</button>
          <button onClick={()=>{tools(false);go('Cartões')}}><SquareStack/> Gerenciar cartões</button>
          <button onClick={()=>{tools(false);openTrash()}}><Trash2/> Lixeira dos cartões</button>
        </div>
      </Modal>}
      <div className="review-day ng-day">
        <section>
          <div className="ng-kicker"><BookOpenCheck /> Sessão de hoje <span>·</span> {num(answers)} {answers===1?'resposta':'respostas'}</div>
          <h2>{deck ? deck.replaceAll('::',' › ') : db.cards.length ? 'Escolha um baralho' : 'Seu primeiro baralho'}</h2>
          <p aria-live="polite">{[queueTitle(cards.length,blocked,pending),count < pending && num(count)+' nesta sessão',estimate].filter(Boolean).join(' · ')}</p>
          <div className="line wrap">
            {paused && (!deck || deck===paused.deck) &&
              <button className="primary ng-resume" data-ng-default="" onClick={resume} title={paused.deck}>
                <RotateCcw/> Retomar <span>{paused.deck.replaceAll('::',' › ')}</span>
              </button>}
            {deck && count > 0 && <button className="primary" data-ng-default="" onClick={()=>start(deck)}><Play/> Começar revisão</button>}
            {!cards.length ? <button className="secondary" onClick={()=>showImport(true)}><ArrowDownToLine/> Importar cartões</button> :
              deck && <button className="secondary" onClick={() => go('Revisão', 'deck:'+deck)}><ListFilter /> Personalizar</button>}
            {deck && <button className="secondary" onClick={()=>edit(deck)}><Settings2/> Opções</button>}
          </div>
        </section>
        <section className="review-breakdown">
          <div className="ng-card-art" aria-hidden="true"><i/><i/><i>語</i></div>
          <QueueSummary total={breakdown} />
        </section>
      </div>
      {deck ? <section className="deck-report" aria-label="Dados do baralho">
        <article>
          <header><h2>{num(cards.length)} {cards.length===1?'cartão':'cartões'}</h2>
            <button className="secondary" onClick={()=>go('Cartões','deck:'+deck)}><SquareStack/> Gerenciar cartões</button>
          </header>
          <div className="deck-composition" aria-hidden="true">
            {summary.counts.map((n,i)=><i key={i} style={{flex:n}}/>)}
          </div>
          <dl>{['Novos','Aprendendo','Jovens','Maduros','Suspensos'].map((label,i)=>
            <div key={label}><dt>{label}</dt><dd>{num(summary.counts[i])}</dd></div>)}</dl>
          <p>{num(beforeLimits)} disponíveis antes dos limites · {num(count)} nesta sessão</p>
          <p>Vagas restantes hoje · Novos {slots(opts.newDaily,usage?.fresh)} · Revisões {slots(opts.reviewDaily,usage?.due)}</p>
          <small>Maduros têm intervalo de pelo menos 21 dias. A fila de hoje considera os limites do baralho.</small>
          <footer><b>Últimos 30 dias</b><span>{summary.answers ? num(summary.correct)+' de '+num(summary.answers)+' respostas corretas · '+Math.round(100*summary.correct/summary.answers)+'%' : 'Sem respostas no período'}</span></footer>
        </article>
        <ReviewWeek db={db} deck={deck} exact/>
      </section> : <>
      <div className="line wrap deck-caption">
        <h2>
          Baralhos <small>{names.length}</small>
        </h2>
        <button className="textbtn" onClick={()=>tools(true)}><Settings2/> Gerenciar</button>
        <label className="deck-search">
          <Search />
          <input
            type="search"
            placeholder="Buscar baralho"
            aria-label="Buscar baralho"
            value={query}
            onChange={(e) => {search(e.target.value);turn(0)}}
          />
        </label>
        {visible.length>pageSize && <div className="line">
          <button className="icon" aria-label="Baralhos anteriores" disabled={!page} onClick={()=>turn(page-1)}>‹</button>
          <small>{page+1} / {Math.ceil(visible.length/pageSize)}</small>
          <button className="icon" aria-label="Próximos baralhos" disabled={(page+1)*pageSize>=visible.length} onClick={()=>turn(page+1)}>›</button>
        </div>}
      </div>
      <div className="deck-table deck-shelf">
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
                          name: 'Gerenciar cartões',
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
                      onClick={() => go('Revisão','summary:'+name)}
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
                        <small>{['Novos','Aprendendo','A revisar'][i]}</small>{num(n)}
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
      </div>
      </>}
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
