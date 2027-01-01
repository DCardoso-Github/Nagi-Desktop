import { FullHistory } from './FullHistory'
import { useEffect, useMemo, useRef, useState } from 'react'
import { call, notifyError, type Card, type Data } from './core'
import { Modal, type Services } from './ui'
import { usePreference } from './preferences'
import { defaultTiming, timingSource } from './deckTiming'
import { optionsFor, scheduled } from './deckOptions'
import { analyze, context, dayKey } from './reviewAnalysis'

const fmt = (n?: number | null, d = 1) =>
  n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: d })
const percent = (n?: number | null) => (n == null ? 'Sem dados' : fmt(n * 100) + '%')
const ratio = (n: number, d: number) => (d ? percent(n / d) + ' · ' + n + '/' + d : 'Sem dados')
const time = (ms: number) => (ms < 60000 ? fmt(ms / 1000) + ' s' : fmt(ms / 60000) + ' min')
const date = (t: number) => new Date(t).toLocaleDateString('pt-BR')
const flags = [
  ['', 'Sem sinalizador'],
  ['red', '🔴 Vermelho'],
  ['yellow', '🟡 Amarelo'],
  ['green', '🟢 Verde'],
  ['blue', '🔵 Azul'],
  ['purple', '🟣 Roxo'],
]
const labels = ['', 'Errei', 'Difícil', 'Bom', 'Fácil']
export const reviewRoute = (id: string) => (/^(review|practice)-set:/.test(id) ? id : 'card:' + id)
export function readScope(seed: string) {
  if (!/^(review|practice)-set:/.test(seed)) return
  try {
    const [deck, ids] = JSON.parse(seed.slice(seed.indexOf(':') + 1))
    if (
      typeof deck !== 'string' ||
      !Array.isArray(ids) ||
      !ids.length ||
      !ids.every((id) => typeof id === 'string' && id)
    )
      return
    return { deck, ids: new Set<string>(ids), mode: seed.startsWith('practice') ? 'practice' : 'review' }
  } catch {
    return
  }
}
function Metric({ name, value, sub }: { name: string; value: string | number; sub?: string }) {
  return (
    <div className="ng-metric">
      <small>{name}</small>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  )
}
function History({ api, card: c }: { api: Services; card: Card }) {
  const logs = api.db.reviews.filter((r) => r.card === c.id)
  const errors = logs.filter((r) => r.grade === 1)
  return (
    <div className="ng-analysis">
      <div className="ng-metrics">
        <Metric name="Estabilidade S90" value={c.s90 ? fmt(c.s90) + ' d' : '—'} />
        <Metric name="Dificuldade" value={fmt(c.difficulty)} />
        <Metric name="Lembrança FSRS" value={percent(c.recall)} />
        <Metric name="Erros" value={errors.length} />
      </div>
      <p>
        {!c.reps
          ? 'Primeira apresentação · ordem de novos do baralho'
          : api.db.queuePending ? 'Calculando a disponibilidade…'
          : api.db.instant?.scores[c.id] != null
            ? 'O Instant estima ' +
              percent(api.db.instant.scores[c.id]) +
              ' para a fila. O FSRS calcula o intervalo.'
            : 'Disponibilidade pela agenda do FSRS · ' + date(c.due)}
      </p>
      {errors.length >= 3 && (
        <p className="ng-note">
          Dificuldade recorrente. Confira a leitura e experimente um exemplo mais claro.
        </p>
      )}
      {c.curve && (
        <>
          <h4>Curva FSRS após a última resposta</h4>
          <div className="ng-curve">
            {c.curve.map((v, i) => (
              <div key={i} title={percent(v)}>
                <i style={{ height: v * 72 }} />
                <small>{[0, 1, 3, 7, 14, 30, 60, 90][i]}d</small>
              </div>
            ))}
          </div>
        </>
      )}
      <details open>
        <summary>Histórico · {logs.length}</summary>
        <div className="ng-log">
          <table>
            <thead>
              <tr>
                <th>Resposta</th>
                <th>Nota</th>
                <th>Tempo</th>
                <th>Intervalo aplicado</th>
                <th>Sugerido</th>
                <th>Estabilidade</th>
                <th>Dificuldade</th>
                <th>FSRS antes</th>
                <th>RWKV antes</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((r) => (
                <tr key={r.id || r.stamp}>
                  <td>{new Date(r.stamp).toLocaleString('pt-BR')}</td>
                  <td>
                    {labels[r.grade]}
                    {context(r)?.reconstructed && <small> · agenda recalculada</small>}
                  </td>
                  <td>{r.duration ? time(r.duration) : '—'}</td>
                  <td>{r.due ? timeOrDay(r.due - r.stamp) : '—'}</td>
                  <td>{r.interval ? fmt(r.interval, 2) + ' d' : '—'}</td>
                  <td>{r.stability ? fmt(r.stability, 2) + ' d' : '—'}</td>
                  <td>{r.difficulty ? fmt(r.difficulty) : '—'}</td>
                  <td>{percent(context(r)?.fsrs)}</td>
                  <td>{percent(context(r)?.rwkv)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
const timeOrDay = (ms: number) => (ms >= 86400000 ? fmt(ms / 86400000) + ' d' : time(ms))

type Change = Record<string, unknown>
function useChanges(api: Services) {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState('')
  const [undo, setUndo] = useState<string | null>(null)
  async function commit(changes?: Change[]) {
    if (busy) return
    setBusy(true)
    fail('')
    try {
      const id = await call<string | null>('studyChange', changes ? { changes } : { undo })
      setUndo(id)
      await api.refresh()
      return true
    } catch (e) {
      fail(notifyError(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { commit, busy, error, undo }
}
function Editor({
  api,
  card: c,
  close,
  session,
}: {
  api: Services
  card: Card
  close: () => void
  session?: boolean
}) {
  const { commit, error, busy, undo } = useChanges(api)
  const [definition, def] = useState(c.definition),
    [reading, read] = useState(c.reading),
    [memo, note] = useState(c.memo || '')
  const [error2, fail] = useState('')
  const [level, setLevel] = useState(c.levelSource === 'manual' ? c.level : '')
  const [flag, setFlag] = useState(c.flag || ''),
    [fav, star] = useState(!!c.favorite)
  const [original] = useState(() => ({
    reading: c.reading,
    definition: c.definition,
    memo: c.memo || '',
    overrideLevel: c.levelSource === 'manual' ? c.level : '',
    flag: c.flag || '',
    favorite: Number(!!c.favorite),
  }))
  const act = async (defer: boolean) => {
    const d = new Date()
    d.setHours(24, 0, 0, 0)
    try {
      if (defer) await call('studyChange', { changes: [{ id: c.id, deferred: +d }] })
      else await call('cardBatch', { op: 'suspend', ids: [c.id] })
      close()
      await api.refresh()
    } catch (e) {
      fail(notifyError(e))
    }
  }
  return (
    <div className="ng-analysis stack">
      <div className="line wrap">
        <label>
          JLPT{' '}
          <select value={level || ''} onChange={(e) => setLevel(e.target.value)}>
            <option value="">Automático</option>
            {['N5', 'N4', 'N3', 'N2', 'N1'].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          Sinalizador{' '}
          <select value={flag} onChange={(e) => setFlag(e.target.value)}>
            {flags.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <button className="secondary" aria-pressed={fav} onClick={() => star(!fav)}>
          {fav ? '★ Favorito' : '☆ Favoritar'}
        </button>
      </div>
      <small>
        {c.level || 'Sem nível'} ·{' '}
        {(
          {
            reference: 'Referência Nagi',
            manual: 'Correção manual',
            estimated: 'Estimativa',
            dictionary: 'Dicionário',
          } as Record<string, string>
        )[c.levelSource || ''] || 'Sem referência'}{' '}
        · Frequência {c.frequency ? '#' + fmt(c.frequency) : 'indisponível'}
      </small>
      <label>
        Leitura
        <input value={reading} onChange={(e) => read(e.target.value)} />
      </label>
      <label>
        Definição
        <textarea value={definition} onChange={(e) => def(e.target.value)} />
      </label>
      <label>
        Observações
        <textarea value={memo} onChange={(e) => note(e.target.value)} />
      </label>
      {(c.definitionRich || c.memoRich) && (
        <small>Editar um campo formatado aqui o converte em texto simples.</small>
      )}
      <div className="line wrap">
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            if (
              await commit([
                {
                  id: c.id,
                  before: original,
                  reading,
                  definition,
                  memo,
                  overrideLevel: level,
                  flag,
                  favorite: fav,
                },
              ])
            )
              close()
          }}
        >
          Salvar alterações
        </button>
        {session && (
          <>
            <button className="secondary" disabled={busy} onClick={() => act(true)}>
              Adiar até amanhã
            </button>
            <button className="secondary" disabled={busy} onClick={() => act(false)}>
              Suspender
            </button>
          </>
        )}
        {undo && (
          <button className="textbtn" onClick={() => commit()}>
            Desfazer
          </button>
        )}
      </div>
      {(error || error2) && <p role="alert">{error || error2}</p>}
      <FullHistory db={api.db} cards={[c]}>{db =>
        <History api={{...api,db}} card={c} />
      }</FullHistory>
    </div>
  )
}
export function ReviewMenu({
  api,
  card,
  busy,
  active,
  toggle,
  paused,
  started,
}: {
  api: Services
  card: Card
  busy: boolean
  active: boolean
  toggle: (b: boolean) => void
  paused: boolean
  started: { current: number }
}) {
  const [timer, setTimer] = usePreference(api.db, 'review.timer', false)
  const [hint, setHint] = usePreference(api.db, 'review.memory', false)
  const [key, setKey] = usePreference(api.db, 'review.menuKey', 'm')
  const [elapsed, setElapsed] = useState(0)
  const show = toggle
  useEffect(() => {
    if (!timer || active || paused) return
    const t = setInterval(
      () => setElapsed(Math.max(0, Math.floor((Date.now() - started.current) / 1000))),
      250,
    )
    return () => clearInterval(t)
  }, [timer, active, paused, started])
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (
        !active &&
        !busy &&
        !e.isComposing &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.repeat &&
        e.key.toLowerCase() === key &&
        !(e.target as HTMLElement)?.closest('input,textarea,[contenteditable],[role=dialog]')
      ) {
        e.preventDefault()
        show(true)
      }
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  })
  return (
    <>
      {timer && <small>{elapsed}s</small>}
      {hint && card.reps > 0 && <small>{percent(card.recall)}</small>}
      <button
        className="secondary"
        title={'Ferramentas · ' + key.toUpperCase()}
        disabled={busy}
        onClick={() => show(true)}
      >
        Mais
      </button>
      {active && (
        <Modal title={card.term + ' · Cartão'} close={() => show(false)} wide>
          <div className="line wrap">
            <label>
              <input type="checkbox" checked={timer} onChange={(e) => setTimer(e.target.checked)} />{' '}
              Cronômetro
            </label>
            <label>
              <input type="checkbox" checked={hint} onChange={(e) => setHint(e.target.checked)} />{' '}
              Lembrança
            </label>
            <label>
              Atalho{' '}
              <select value={key} onChange={(e) => setKey(e.target.value)}>
                {['m', 'i', 'e'].map((k) => (
                  <option value={k} key={k}>
                    {k.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Editor api={api} card={card} session close={() => show(false)} />
        </Modal>
      )}
    </>
  )
}

type BrowserProps = {
  api: Services
  cards: Card[]
  current?: Card
  review: (id: string) => void
  filter: (s: string) => void
  selectIds: (ids: string[]) => void
  columns: Record<string, string>
  visible: string[]
  configure: (columns: string[]) => void
  fav: boolean
  toggleFav: () => void
  query: string
}
export function BrowserActions({
  api,
  cards,
  current,
  review,
  filter,
  columns,
  visible,
  configure,
  selectIds,
  fav,
  toggleFav,
  query,
}: BrowserProps) {
  const [dialog, open] = useState(''),
    [deck, choose] = useState(''),
    [field, setField] = useState<'definition' | 'memo' | 'reading' | 'term'>('definition')
  const [find, locate] = useState(''),
    [replacement, replace] = useState('')
  const [batchField, chooseField] = useState<'overrideLevel' | 'flag' | 'favorite'>('overrideLevel')
  const [batchValue, setBatch] = useState('N5')
  const batchOptions = {
    overrideLevel: [...['N5', 'N4', 'N3', 'N2', 'N1'].map((l) => [l, l]), ['', 'Automático']],
    flag: flags,
    favorite: [
      ['1', 'Favorito'],
      ['0', 'Sem favorito'],
    ],
  }
  const edits = useMemo(
    () =>
      dialog !== 'classify'
        ? []
        : cards.flatMap((c) => {
            const previous =
              batchField === 'overrideLevel'
                ? c.levelSource === 'manual'
                  ? c.level
                  : ''
                : batchField === 'flag'
                  ? c.flag || ''
                  : Number(!!c.favorite)
            const value = batchField === 'favorite' ? Number(batchValue) : batchValue
            if (value === previous) return []
            const label = batchOptions[batchField].find(([k]) => k === String(previous))?.[1]
            return [
              {
                change: { id: c.id, before: { [batchField]: previous }, [batchField]: value },
                label:
                  c.term +
                  ' · ' +
                  label +
                  (batchField === 'overrideLevel' && !previous && c.level ? ' (' + c.level + ')' : ''),
              },
            ]
          }),
    [batchField, batchValue, cards, dialog],
  )
  const { error, busy, undo, commit } = useChanges(api)
  const counts = useMemo(() => {
    const result = new Map<string, number>()
    if (dialog === 'actions')
      for (const c of cards) result.set(c.deck, (result.get(c.deck) || 0) + 1)
    return result
  }, [cards, dialog])
  const decks = [...counts.keys()]
  const chosen = decks.length === 1 ? decks[0] : decks.includes(deck) ? deck : ''
  const eligible = useMemo(() => {
    if (!chosen || api.db.queuePending) return []
    const o = optionsFor(api.db, chosen)
    const q = scheduled(
      api.db,
      cards.filter((c) => c.deck === chosen),
      Date.now(),
      o,
    )
    return o.limit ? q.slice(0, o.limit) : q
  }, [chosen, cards, api.db])
  const practice = dialog === 'actions' ? cards.filter((c) => !c.suspended) : []
  const changes = useMemo(
    () =>
      !find
        ? []
        : cards.flatMap((c) => {
            const value = c[field] || ''
            if (!value.includes(find)) return []
            const result = value.split(find).join(replacement)
            return result === value ? [] : [{ id: c.id, term: c.term, old: value, result }]
          }),
    [find, replacement, field, cards],
  )
  function start(mode: string, ids: string[], name: string) {
    open('')
    review(mode + '-set:' + JSON.stringify([name, ids]))
  }
  function move(k: string, delta: number) {
    const next = visible.slice(),
      n = next.indexOf(k)
    next.splice(n, 1)
    next.splice(Math.max(0, n + delta), 0, k)
    configure(next)
  }
  const close = () => open('')
  return (
    <>
      <button
        className="secondary ng-explore-btn"
        title="Estudar seleção, analisar ou editar"
        onClick={() => open('actions')}
      >
        Explorar
      </button>
      {dialog === 'actions' && (
        <Modal title={'Explorar · ' + fmt(cards.length) + ' cartões'} close={close} wide>
          <div className="stack ng-analysis">
            <div className="line wrap">
              {decks.length > 1 && (
                <select
                  aria-label="Baralho da revisão"
                  value={chosen}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Escolha um baralho</option>
                  {decks.map((d) => (
                    <option key={d} value={d}>
                      {d} · {counts.get(d)}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="primary"
                disabled={!eligible.length}
                onClick={() =>
                  start(
                    'review',
                    cards.filter((c) => c.deck === chosen).map((c) => c.id),
                    chosen,
                  )
                }
              >
                {api.db.queuePending ? 'Calculando fila…' : 'Revisar agora · ' + eligible.length}
              </button>
              <button
                className="secondary"
                disabled={!practice.length}
                onClick={() =>
                  start(
                    'practice',
                    practice.map((c) => c.id),
                    decks.length === 1 ? chosen : '',
                  )
                }
              >
                Treinar · {practice.length}
              </button>
              <button className="secondary" disabled={!cards.length} onClick={() => open('stats')}>
                Estatísticas · {cards.length}
              </button>
            </div>
            <small>
              Revisar respeita o baralho, vencimentos, suspensões e limites. Treinar mantém a agenda.
            </small>
            <div className="line wrap">
              {current && (
                <button className="secondary" onClick={() => open('card')}>
                  Detalhes · {current.term}
                </button>
              )}
              <button className="secondary" disabled={!cards.length} onClick={() => open('classify')}>
                Classificar em lote
              </button>
              <button className="secondary" onClick={() => open('replace')}>
                Localizar e substituir
              </button>
              <button className="secondary" onClick={() => open('columns')}>
                Colunas
              </button>
              {undo && (
                <button className="secondary" onClick={() => commit()} disabled={busy}>
                  Desfazer lote
                </button>
              )}
            </div>
            <h4>Diagnóstico e filtros</h4>
            <div className="line wrap">
              {[
                ['Duplicados', 'is:duplicate'],
                ['Incompletos', 'is:incomplete'],
                ['Erros recorrentes', 'errors7:>=2'],
                ['Favoritos', 'is:favorite'],
                ['Nível estimado', 'level:estimated'],
                ['Sem frequência', 'freq:none'],
                ['Adiados', 'is:deferred'],
                ['Sinalizados', '-flag:none'],
              ].map(([l, q]) => (
                <button
                  className="secondary"
                  key={q}
                  onClick={() => {
                    filter(q)
                    close()
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
            <button
              className="textbtn"
              onClick={() => {
                filter('(level:N4 OU level:N3) freq:<=5000 errors7:>=2 s:<15 -is:suspended')
                close()
              }}
            >
              Experimentar a busca de cartões com dificuldade
            </button>
            <small>
              Combine termos com E, OU, parênteses e exclusão por hífen. Use freq:1..5000, s:&lt;15,
              d:&gt;6, r:&lt;90, reps:&gt;5 ou flag:red. S indica dias até 90% de lembrança, D indica
              dificuldade e R é a lembrança em %. Erros recorrentes considera os últimos sete dias.
            </small>
            {query && (
              <button className="textbtn" onClick={toggleFav}>
                {fav ? '★ Remover das favoritas' : '☆ Favoritar pesquisa'}
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Modal>
      )}
      {dialog === 'card' && current && (
        <Modal title={current.term} close={close} wide>
          <Editor api={api} card={current} close={close} />
        </Modal>
      )}
      {dialog === 'stats' && (
        <Modal title="Estatísticas da seleção" close={close} wide>
          <FullHistory db={api.db} cards={cards} statistics>{db => <ReviewInsights
            api={{...api,db}}
            cards={cards}
            openCards={(ids) => {
              selectIds(ids)
              close()
            }}
          />}</FullHistory>
        </Modal>
      )}
      {dialog === 'columns' && (
        <Modal title="Colunas do navegador" close={close}>
          <div className="ng-analysis stack">
            {[...visible, ...Object.keys(columns).filter((k) => !visible.includes(k))].map((k) => (
              <div key={k} className="line">
                <label style={{ flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={visible.includes(k)}
                    disabled={k === 'term'}
                    onChange={(e) =>
                      configure(e.target.checked ? [...visible, k] : visible.filter((v) => v !== k))
                    }
                  />{' '}
                  {columns[k]}
                </label>
                {visible.includes(k) && (
                  <>
                    <button
                      aria-label={'Subir ' + columns[k]}
                      className="secondary"
                      onClick={() => move(k, -1)}
                    >
                      ↑
                    </button>
                    <button
                      aria-label={'Descer ' + columns[k]}
                      className="secondary"
                      onClick={() => move(k, 1)}
                    >
                      ↓
                    </button>
                  </>
                )}
              </div>
            ))}
            <small>Arraste o lado direito do cabeçalho na tabela para redimensionar.</small>
          </div>
        </Modal>
      )}
      {dialog === 'classify' && (
        <Modal title="Classificar em lote" close={close} wide>
          <div className="ng-analysis stack">
            <div className="line wrap">
              <select
                aria-label="Classificação"
                value={batchField}
                onChange={(e) => {
                  const field = e.target.value as typeof batchField
                  chooseField(field)
                  setBatch(batchOptions[field][0][0])
                }}
              >
                <option value="overrideLevel">JLPT</option>
                <option value="flag">Sinalizador</option>
                <option value="favorite">Favorito</option>
              </select>
              <select
                aria-label="Novo valor"
                value={batchValue}
                onChange={(e) => setBatch(e.target.value)}
              >
                {batchOptions[batchField].map(([v, name]) => (
                  <option key={v} value={v}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <small>
              {edits.length} de {cards.length} cartões mudam. Confira os primeiros 50. A opção automática
              remove a correção manual de nível.
            </small>
            <div className="ng-log">
              {edits.slice(0, 50).map(({ change, label }) => (
                <p key={change.id}>
                  {label} → <b>{batchOptions[batchField].find(([v]) => v === batchValue)?.[1]}</b>
                </p>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="line wrap">
              <button
                className="primary"
                disabled={busy || !edits.length}
                onClick={async () => {
                  if (await commit(edits.map((x) => x.change))) open('actions')
                }}
              >
                Aplicar a {edits.length} cartões
              </button>
              <button className="secondary" onClick={close}>
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      )}
      {dialog === 'replace' && (
        <Modal title="Localizar e substituir" close={close} wide>
          <div className="ng-analysis stack">
            <div className="line wrap">
              <select
                aria-label="Campo"
                value={field}
                onChange={(e) => setField(e.target.value as typeof field)}
              >
                {Object.entries({
                  definition: 'Definição',
                  memo: 'Observações',
                  reading: 'Leitura',
                  term: 'Termo',
                }).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <input placeholder="Localizar" value={find} onChange={(e) => locate(e.target.value)} />
              <input
                placeholder="Substituir por"
                value={replacement}
                onChange={(e) => replace(e.target.value)}
              />
            </div>
            <small>
              {changes.length} alterações · prévia dos primeiros 50. Os campos alterados ficam em texto
              simples. Desfaça o lote em Explorar.
            </small>
            <div className="ng-log">
              {changes.slice(0, 50).map((c) => (
                <p key={c.id}>
                  <b>{c.term}</b> · <del>{c.old}</del> → {c.result}
                </p>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="line">
              <button
                className="primary"
                disabled={!changes.length || busy}
                onClick={async () => {
                  if (
                    await commit(
                      changes.map((c) => ({ id: c.id, before: { [field]: c.old }, [field]: c.result })),
                    )
                  )
                    open('actions')
                }}
              >
                Aplicar a {changes.length} cartões
              </button>
              <button className="secondary" onClick={close}>
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

type Day = {
  reviews: number
  introduced: number
  lapses: number
  backlog: number
  remembered: number
  retries: number
}
function Scenarios({ db, cards, deck, ms }: { db: Data; cards: Card[]; deck: string; ms: number }) {
  const [a, setA] = useState(10),
    [b, setB] = useState(20)
  const [results, set] = useState<{ n: number; runs: Day[][] }[]>([])
  const [check, validate] = useState<{
    size: number
    observed: number
    predicted: number
    errors: number
    lapses: number
  }>()
  const [loading, wait] = useState(false),
    [err, error] = useState('')
  const epoch = useRef(0)
  useEffect(
    () => () => {
      epoch.current++
    },
    [],
  )
  const timing = timingSource(deck)?.timing ?? defaultTiming(db)
  const duration = ms || 10000
  async function simulate() {
    const token = ++epoch.current
    wait(true)
    set([])
    validate(undefined)
    error('')
    try {
      const opts = optionsFor(db, deck)
      const args = {
        deck,
        now: Date.now(),
        ids: cards.map((c) => c.id),
        target: timing.retention,
        maximum: timing.maximum,
        retry: timing.retry,
        limit: opts.reviewDaily || 0,
      }
      const data = []
      for (const n of [a, b]) {
        const runs = []
        for (let seed = 20; seed < 25; seed++) {
          if (epoch.current !== token) return
          runs.push(await call<Day[]>('simulateStudy', { ...args, daily: n, seed }))
        }
        data.push({ n, runs })
      }
      if (epoch.current !== token) return
      set(data)
      const cutoff = args.now - 30 * 86400000
      const selected = new Set(args.ids),
        prior = new Map<string, number>()
      for (const r of db.reviews) {
        if (r.stamp >= cutoff || !selected.has(r.card) || (prior.get(r.card) || 0) >= r.stamp) continue
        prior.set(r.card, r.stamp)
      }
      const active = new Set(
        db.reviews
          .filter((r) => prior.get(r.card) === r.stamp && !!r.stability && !!r.due && r.due > r.stamp)
          .map((r) => r.card),
      )
      if (!active.size) return
      const past = await call<Day[]>('simulateStudy', {
        ...args,
        ids: [...active],
        history: true,
        now: cutoff,
        daily: 0,
        seed: 20,
      })
      if (epoch.current !== token) return
      const actual = db.reviews.filter(
        (r) => active.has(r.card) && r.stamp >= cutoff && r.stamp < args.now,
      )
      validate({
        size: active.size,
        observed: actual.length,
        errors: actual.filter((r) => r.grade === 1).length,
        predicted: past.reduce((n, d) => n + d.reviews + d.retries, 0),
        lapses: past.reduce((n, d) => n + d.lapses, 0),
      })
    } catch (e) {
      if (epoch.current === token) error(notifyError(e))
    } finally {
      if (epoch.current === token) wait(false)
    }
  }
  if (!deck) return <p>Escolha um baralho para comparar cenários.</p>
  const minutes = (d: Day) => ((d.introduced + d.reviews + d.retries) * duration) / 60000
  return (
    <div className="stack">
      <h4>Simular 30 dias · FSRS-7</h4>
      <div className="line wrap">
        {[a, b].map((v, i) => (
          <label key={i}>
            Novos por dia · {i ? 'B' : 'A'}{' '}
            <input
              type="number"
              min="0"
              max="9999"
              value={v}
              disabled={loading}
              onChange={(e) => {
                set([])
                validate(undefined)
                ;(i ? setB : setA)(Math.max(0, Math.min(9999, Math.floor(+e.target.value))))
              }}
            />
          </label>
        ))}
        <button
          className="primary"
          onClick={() => (loading ? (epoch.current++, wait(false)) : simulate())}
        >
          {loading ? 'Cancelar' : 'Comparar'}
        </button>
      </div>
      <small>
        Meta de {timing.retention}% · {time(duration)} por resposta {ms ? '(mediana)' : '(aproximação)'}.
        Cinco trajetórias com a mesma coleção e sementes fixas. Primeiras respostas e retornos curtos
        simulados como “Bom”. Projeção diária sem modificar sua agenda. Reinicia as cotas para comparar
        dias completos.
      </small>
      {err && <p role="alert">{err}</p>}
      {check && (
        <section>
          <h4>Conferência dos últimos 30 dias</h4>
          <p>
            {check.size} cartões já estudados no início da janela. O FSRS projetou {check.predicted}{' '}
            respostas e {check.lapses} erros. Foram registradas {check.observed} respostas e{' '}
            {check.errors} erros.
          </p>
          <small>
            Usa o estado salvo antes do período, a seleção e as opções atuais, sem introduções. Mudanças
            de baralho, pausas e suspensões antigas podem afetar a diferença.
          </small>
        </section>
      )}
      {results.map(({ n, runs }, i) => {
        const means = runs.map((days) => days.reduce((x, d) => x + minutes(d), 0) / days.length)
        return (
          <section key={i}>
            <h4>
              {n} novos/dia · {fmt(Math.min(...means))} a {fmt(Math.max(...means))} min/dia
            </h4>
            <small>
              Trajetória de referência · intervalo acima representa a variação entre simulações.
            </small>
            <div className="ng-log">
              <table>
                <thead>
                  <tr>
                    {[
                      'Dia',
                      'Novos',
                      'Revisões',
                      'Erros',
                      'Retornos',
                      'Min',
                      'Pendentes',
                      'Lembrados',
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runs[0].map((d, j) => (
                    <tr key={j}>
                      {[
                        j + 1,
                        d.introduced,
                        d.reviews,
                        d.lapses,
                        d.retries,
                        minutes(d),
                        d.backlog,
                        d.remembered,
                      ].map((x, k) => (
                        <td key={k}>{fmt(x)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}
    </div>
  )
}
export function ReviewInsights({
  api,
  cards,
  openCards,
}: {
  api: Services
  cards?: Card[]
  openCards: (ids: string[]) => void
}) {
  const { db } = api
  const pool = cards ?? db.cards
  const decks = useMemo(() => [...new Set(pool.map((c) => c.deck))].sort(), [pool])
  const [deck, choose] = useState(decks.length === 1 ? decks[0] : '')
  const [tab, show] = useState(0),
    [days, period] = useState(30)
  const [level, setLevel] = useState(''),
    [kind, setKind] = useState(''),
    [frequency, setRank] = useState(0),
    [work, setWork] = useState('')
  // The first render already uses the current time. Avoid a second pass
  // over the full history on mount and when the source is refreshed.
  const [tick, setTick] = useState(0)
  const now = useMemo(() => Date.now(), [db.reviews, tick])
  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 60000)
    return () => clearInterval(t)
  }, [])
  const idsByWork = useMemo(
    () => new Set(work ? db.examples.filter((e) => e.work === work).map((e) => e.card) : []),
    [db.examples, work],
  )
  const list = useMemo(
    () =>
      pool.filter(
        (c) =>
          (!deck || c.deck === deck) &&
          (!level || level === (c.level || 'none')) &&
          (!kind || c.kind === kind) &&
          (!frequency || (c.frequency || Infinity) <= frequency) &&
          (!work || idsByWork.has(c.id)),
      ),
    [pool, deck, level, kind, frequency, idsByWork, work],
  )
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - days + 1)
  const a = useMemo(
    () => analyze(list, db.reviews, days ? +start : 0, now),
    [list, db.reviews, days, now],
  )
  const effectiveDue = (c: Card) => Math.max(c.due, c.deferred || 0)
  const due = useMemo(
    () => list.filter((c) => !c.suspended && c.reps && effectiveDue(c) <= now).length,
    [list, now],
  )
  const recall = tab === 2 ? list.filter((c) => c.reps && c.recall != null) : []
  const failures = tab === 3
    ? list
        .filter((c) => (a.errors.get(c.id) || 0) > 1)
        .sort((x, y) => a.errors.get(y.id)! - a.errors.get(x.id)!)
    : []
  function bars(data: [string, number][], max = Math.max(...data.map((x) => x[1]), 1)) {
    return (
      <div className="ng-bars">
        {data.map(([l, n]) => (
          <div key={l}>
            <span>{l}</span>
            <i>
              <b style={{ width: (100 * n) / max + '%' }} />
            </i>
            <strong>{fmt(n)}</strong>
          </div>
        ))}
      </div>
    )
  }
  function buckets(title: string, groups: [string, (c: Card) => boolean][]) {
    return (
      <section>
        <h4>{title}</h4>
        {groups.map(([name, test]) => {
          const subset = list.filter(test)
          return (
            <button
              className="ng-row"
              disabled={!subset.length}
              key={name}
              onClick={() => openCards(subset.map((c) => c.id))}
            >
              {name} <b>{fmt(subset.length)} ›</b>
            </button>
          )
        })}
      </section>
    )
  }
  const mean = (k: 'f' | 'w' | 'y') =>
    a.pairs.length ? a.pairs.reduce((s, p) => s + p[k], 0) / a.pairs.length : null
  const agenda = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now)
      d.setDate(d.getDate() + i)
      return { id: dayKey(+d), label: i ? date(+d) : 'Hoje e atrasados', count: 0 }
    })
    const byDay = new Map(days.map((d) => [d.id, d]))
    for (const c of list) {
      if (!c.reps || c.suspended) continue
      const key = dayKey(effectiveDue(c))
      const day = key < days[0].id ? days[0] : byDay.get(key)
      if (day) day.count++
    }
    return days.map((d) => [d.label, d.count] as [string, number])
  }, [list, now])
  return (
    <section className="ng-analysis stack">
      <div className="ng-topline">
        <div>
          <small>Aprendizado · {fmt(list.length)} cartões</small>
          <h2>Revisões</h2>
        </div>
        <button
          className="secondary"
          disabled={!list.length}
          onClick={() => openCards(list.map((c) => c.id))}
        >
          Ver cartões
        </button>
      </div>
      <div className="line wrap">
        <select aria-label="Período" value={days} onChange={(e) => period(+e.target.value)}>
          {[7, 30, 90, 365, 0].map((d) => (
            <option key={d} value={d}>
              {d ? d + ' dias' : 'Histórico completo'}
            </option>
          ))}
        </select>
        <select
          aria-label="Baralho das estatísticas"
          value={deck}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Coleção selecionada</option>
          {decks.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <select aria-label="Nível JLPT" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">JLPT</option>
          {['N5', 'N4', 'N3', 'N2', 'N1'].map((d) => (
            <option key={d}>{d}</option>
          ))}
          <option value="none">Sem nível</option>
        </select>
        <select aria-label="Frequência" value={frequency} onChange={(e) => setRank(+e.target.value)}>
          <option value={0}>Frequência</option>
          {[1000, 3000, 5000, 10000, 20000, 50000].map((n) => (
            <option value={n} key={n}>
              Top {fmt(n)}
            </option>
          ))}
        </select>
        <select aria-label="Tipo de cartão" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tipo</option>
          <option value="term">Vocabulário</option>
          <option value="kanji">Kanji</option>
          <option value="grammar">Gramática</option>
        </select>
        <select aria-label="Obra de origem" value={work} onChange={(e) => setWork(e.target.value)}>
          <option value="">Obra</option>
          {db.works.map((w) => (
            <option key={w.id} value={w.id}>
              {w.title}
            </option>
          ))}
        </select>
      </div>
      <div className="ng-tabs">
        {['Visão geral', 'Atividade', 'Memória', 'Diagnóstico', 'Algoritmos', 'Simulação'].map(
          (name, i) => (
            <button key={i} aria-pressed={i === tab} onClick={() => show(i)}>
              {name}
            </button>
          ),
        )}
      </div>
      {!a.total && <p>Sem respostas neste período.</p>}
      {tab === 0 && (
        <>
          <div className="ng-metrics">
            <Metric
              name="Respostas"
              value={a.total}
              sub={a.distinct === 1 ? '1 cartão distinto' : a.distinct + ' cartões distintos'}
            />
            <Metric
              name="Tempo"
              value={a.ms ? time(a.ms) : '—'}
              sub={a.activity.size === 1 ? '1 dia ativo' : a.activity.size + ' dias ativos'}
            />
            <Metric name="Acerto geral" value={ratio(a.correct, a.total)} />
            <Metric
              name="Retenção"
              value={ratio(a.firstOk, a.valid.length)}
              sub="Primeira revisão válida do dia"
            />
          </div>
          <h4>Agenda FSRS · próximos sete dias</h4>
          {bars(agenda)}
          <small>
            {due} vencidos até agora. A agenda mostra datas programadas antes dos limites e do
            Instant. As análises usam a classificação e o baralho atuais.
          </small>
        </>
      )}
      {tab === 1 && (
        <>
          <div className="ng-metrics">
            <Metric name="Mediana" value={a.median ? time(a.median) : '—'} />
            <Metric name="Introduções" value={a.newCount} />
            <Metric name="Após erro" value={ratio(a.recovered, a.retries)} />
            <Metric name="Erros" value={a.buttons[0]} />
          </div>
          <h4>Cartões por etapa no período</h4>
          {Object.entries({
            intro: 'Apresentação',
            learning: 'Aprendizagem curta',
            relearning: 'Reaprendizagem após erro',
            review: 'Revisão',
            unknown: 'Sem etapa conhecida',
          }).map(([k, label]) => {
            const ids = [...a.phase[k as keyof typeof a.phase]]
            return (
              <button className="ng-row" key={k} disabled={!ids.length} onClick={() => openCards(ids)}>
                {label}
                <b>{ids.length} ›</b>
              </button>
            )
          })}
          <h4>Calendário de respostas {days === 0 ? '· últimos 365 dias' : ''}</h4>
          <div className="ng-calendar">
            {Array.from({ length: days || 365 }, (_, i) => {
              const d = new Date(now)
              d.setDate(d.getDate() - (days || 365) + 1 + i)
              const n = a.activity.get(dayKey(+d)) || 0
              return (
                <i
                  key={i}
                  title={date(+d) + ' · ' + n}
                  style={{ opacity: n ? Math.min(1, 0.35 + Math.log2(n) / 10) : 0.09 }}
                />
              )
            })}
          </div>
          <div className="ng-twin">
            <section>
              <h4>Botões</h4>
              {bars(a.buttons.map((n, i) => [labels[i + 1], n]))}
            </section>
            <section>
              <h4>Por horário · acertos e respostas</h4>
              {bars(
                a.hours
                  .map(([n, k], i) => [i + 'h · ' + ratio(k, n), n] as [string, number])
                  .filter((v) => v[1]),
              )}
            </section>
          </div>
        </>
      )}
      {tab === 2 && (
        <>
          <div className="ng-metrics">
            <Metric name="Jovens" value={ratio(a.youngOk, a.young)} />
            <Metric name="Maduros · ≥ 21 dias" value={ratio(a.matureOk, a.mature)} />
            <Metric
              name="Meta média"
              value={a.desired ? fmt(a.desired) + '%' : '—'}
              sub={a.targets + ' metas registradas'}
            />
            <Metric
              name="Lembrados agora"
              value={recall.length ? fmt(recall.reduce((s, c) => s + c.recall!, 0)) : '—'}
              sub={'FSRS · ' + recall.length + ' estimativas'}
            />
          </div>
          <small>
            FSRS antes da primeira revisão válida ·{' '}
            {a.expected.n
              ? percent(a.expected.sum / a.expected.n) +
                ' prevista e ' +
                ratio(a.expected.correct, a.expected.n) +
                ' observada na mesma amostra'
              : 'sem previsões registradas'}
            . S90 estima os dias até 90% de lembrança. A estabilidade interna aparece no histórico.
          </small>
          <p>
            A retenção considera a primeira revisão válida do dia após intervalo aplicado de pelo menos
            um dia. A apresentação inicial e o treino ficam de fora. {a.unknown} registros sem intervalo
            conhecido.
          </p>
          <div className="ng-twin">
            {buckets('Estabilidade S90', [
              ['Menos de 7 dias', (c) => c.s90 != null && c.s90 < 7],
              ['7 a 29 dias', (c) => !!c.s90 && c.s90 >= 7 && c.s90 < 30],
              ['30 dias ou mais', (c) => !!c.s90 && c.s90 >= 30],
            ])}
            {buckets('Dificuldade', [
              ['Até 4', (c) => c.difficulty != null && c.difficulty <= 4],
              ['Acima de 4 até 7', (c) => !!c.difficulty && c.difficulty > 4 && c.difficulty <= 7],
              ['Acima de 7', (c) => !!c.difficulty && c.difficulty > 7],
            ])}
            {buckets('Lembrança FSRS', [
              ['Abaixo de 80%', (c) => c.recall != null && c.recall < 0.8],
              ['80 a 89%', (c) => !!c.recall && c.recall >= 0.8 && c.recall < 0.9],
              ['90% ou mais', (c) => !!c.recall && c.recall >= 0.9],
            ])}
            {buckets('Próximo intervalo aplicado', [
              ['Menos de um dia', (c) => !!c.reps && c.due - c.last_review < 86400000],
              [
                '1 a 20 dias',
                (c) =>
                  !!c.reps && c.due - c.last_review >= 86400000 && c.due - c.last_review < 21 * 86400000,
              ],
              ['21 dias ou mais', (c) => !!c.reps && c.due - c.last_review >= 21 * 86400000],
            ])}
          </div>
        </>
      )}

      {tab === 3 && (
        <>
          <h4>Erros recorrentes · {failures.length} cartões</h4>
          {failures.slice(0, 12).map((c) => (
            <button key={c.id} className="ng-row" onClick={() => openCards([c.id])}>
              <span>
                {c.term} · {c.deck}
              </span>
              <b>
                {a.errors.get(c.id)} erros · {time(a.times.get(c.id) || 0)} ›
              </b>
            </button>
          ))}
          <h4>Repetições × estabilidade S90</h4>
          <table>
            <thead>
              <tr>
                <th>Tentativas</th>
                <th>Até 7 d</th>
                <th>7 a 30 d</th>
                <th>Acima de 30 d</th>
              </tr>
            </thead>
            <tbody>
              {[
                [1, 4],
                [5, 9],
                [10, Infinity],
              ].map(([min, max]) => (
                <tr key={min}>
                  <td>{max === Infinity ? '10+' : min + ' a ' + max}</td>
                  {[
                    [0, 7],
                    [7, 30],
                    [30, Infinity],
                  ].map(([lo, hi]) => {
                    const group = list.filter(
                      (c) => c.reps >= min && c.reps <= max && c.s90 && c.s90 > lo && c.s90 <= hi,
                    )
                    return (
                      <td key={lo}>
                        <button
                          className="textbtn"
                          disabled={!group.length}
                          onClick={() => openCards(group.map((c) => c.id))}
                        >
                          {group.length}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <h4>Maior tempo acumulado</h4>
          {[...list]
            .filter((c) => a.times.has(c.id))
            .sort((x, y) => a.times.get(y.id)! - a.times.get(x.id)!)
            .slice(0, 8)
            .map((c) => (
              <button className="ng-row" key={c.id} onClick={() => openCards([c.id])}>
                {c.term}
                <b>{time(a.times.get(c.id)!)} ›</b>
              </button>
            ))}
        </>
      )}
      {tab === 4 && (
        <>
          <p>
            Previsões registradas antes da resposta · {a.pairs.length} pares em {a.eligible} tentativas
            entre dias. Mesmo instante, FSRS-7 e RWKV sm113. Registros antigos ou sem par não entram no
            confronto.
          </p>
          <small>
            Exclusões · {a.excluded.missing} sem previsão, {a.excluded.reconstructed} recalculadas,{' '}
            {a.excluded.version} de outra versão ou política, {a.excluded.horizon} em instantes
            diferentes e {a.excluded.history} com histórico divergente.
          </small>
          {a.pairs.length > 0 && (
            <>
              <div className="ng-metrics">
                <Metric name="Observado" value={percent(mean('y'))} />
                <Metric name="FSRS" value={percent(mean('f'))} />
                <Metric name="RWKV" value={percent(mean('w'))} />
                <Metric name="Cobertura" value={percent(a.pairs.length / a.eligible)} />
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Modelo</th>
                    <th>Log Loss</th>
                    <th>RMSE por faixas</th>
                    <th>UM+</th>
                  </tr>
                </thead>
                <tbody>
                  {a.models.map((m) => (
                    <tr key={m.name}>
                      <th>{m.name}</th>
                      <td>{fmt(m.loss, 5)}</td>
                      <td>{fmt(m.rmse, 5)}</td>
                      <td>{fmt(m.um, 5)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <small>
                Menor indica menos erro nesta amostra. Log Loss penaliza erros confiantes. RMSE resume o
                desvio de calibração e UM+ agrupa divergências entre modelos em passos de 5 pontos
                percentuais.
              </small>
              <div className="ng-twin">
                {a.models.map((m) => (
                  <section key={m.name}>
                    <h4>{m.name} · calibração</h4>
                    <small>Previsão → observado · diferença em pontos percentuais · amostra</small>
                    {m.bins.map((b) => (
                      <button key={b.index} className="ng-row" onClick={() => openCards(b.ids)}>
                        {percent(b.expected)} → {percent(b.observed)} ·{' '}
                        {b.expected > b.observed ? '+' : ''}
                        {fmt((b.expected - b.observed) * 100)} pp
                        <b>
                          {b.n}
                          {b.n < 20 ? ' *' : ''} ›
                        </b>
                      </button>
                    ))}
                  </section>
                ))}
              </div>
              <small>* Menos de 20 respostas na faixa. Interprete com cautela.</small>
            </>
          )}
          {!a.pairs.length && (
            <p className="ng-note">
              Sem previsões comparáveis. A comparação começa quando os dois modelos registrarem a mesma
              tentativa antes da resposta.
            </p>
          )}
        </>
      )}
      {tab === 5 && (
        <Scenarios
          key={[deck, kind, level, work, frequency, days].join('|')}
          db={db}
          cards={list}
          deck={deck}
          ms={a.median}
        />
      )}
    </section>
  )
}
