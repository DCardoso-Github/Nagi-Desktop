import { useEffect, useState } from 'react'
import { save, open } from '@tauri-apps/plugin-dialog'
import { ArrowUpFromLine, ArrowDownToLine, Smartphone, Copy } from 'lucide-react'
import { call, notifyError, num } from './core'
import { Modal, type Services } from './ui'
import { setting } from './jlpt'
import { deckGroups } from './deckGroups'
import { deckPaths } from './browserSearch'
import './exchange.css'

type Stats = {
  cards?: number
  reviews?: number
  sessions?: number
  assets?: number
  missing?: number
  options?: Record<string, string>
}
type Ticket = { id: string; code: string; address: string; state: string; error?: string; stats?: Stats }
type Action = 'export' | 'import' | 'send' | 'receive'
const filters = [{ name: 'Pacote Nagi', extensions: ['nagi'] }]
const modes = {
  export: 'Exportar arquivo',
  import: 'Importar arquivo',
  send: 'Enviar ao Android',
  receive: 'Receber do Android',
}

export function Exchange({
  api,
  close,
  initial = '*',
  history = false,
}: {
  api: Services
  close: () => void
  initial?: string
  history?: boolean
}) {
  const { db } = api
  const [action, choose] = useState<Action>('export'),
    [deck, select] = useState(initial)
  const [media, attach] = useState(true),
    [progress, track] = useState(history),
    [dictionary, dict] = useState(false),
    [voiceBank, setBank] = useState(false)
  const [works, take] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    [ticket, show] = useState<Ticket>(),
    [result, done] = useState<Stats>()
  const prefix = 'nagi.15.' + (setting(db, 'showcase') === '1' ? 'demo.' : 'personal.') + 'deck-options.'
  const names = deckPaths(deckGroups(db).names)
  const group = (n: string) => deck === '*' || (deck !== '' && (n === deck || n.startsWith(deck + '::')))
  const count = db.cards.filter((c) => group(c.deck)).length
  const out = action === 'send' || action === 'export'
  const items = db.works.filter((w) => w.path)
  async function accept(s: Stats) {
    for (const [k, v] of Object.entries(s.options || {})) {
      if (typeof v === 'string' && !localStorage.getItem(prefix + k) && v.length < 5000) {
        try {
          if (typeof JSON.parse(v) === 'object') localStorage.setItem(prefix + k, v)
        } catch {
          /* ignore invalid preferences */
        }
      }
    }
    await api.refresh()
  }
  useEffect(() => {
    if (!ticket) return
    let stop = false,
      timer: number
    const poll = async () => {
      try {
        const next = await call<Ticket>('exchange', { op: 'status', id: ticket.id })
        if (stop) return
        if (next.state === 'error') throw Error(next.error)
        if (next.state === 'done') {
          if (!out) await accept(next.stats || {})
          done(next.stats || {})
          show(undefined)
          return
        }
        if (next.state !== ticket.state) {
          show({ ...ticket, state: next.state })
          return
        }
        timer = window.setTimeout(poll, 1300)
      } catch (e) {
        if (!stop) {
          fail(notifyError(e))
          show(undefined)
        }
      }
    }
    timer = window.setTimeout(poll, 700)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [ticket])
  async function run() {
    fail('')
    done(undefined)
    setBusy(true)
    try {
      const name = (deck && deck !== '*' ? deck : 'Nagi').replace(/[\\/:?*<>|"]/g, '-')
      const path =
        action === 'export'
          ? await save({ filters, defaultPath: name + '.nagi' })
          : action === 'import'
            ? await open({ filters })
            : null
      if (!path && (action === 'export' || action === 'import')) return
      const options = Object.fromEntries(
        Object.keys(localStorage)
          .filter((k) => k.startsWith(prefix) && group(k.slice(prefix.length)))
          .map((k) => [k.slice(prefix.length), localStorage.getItem(k)]),
      )
      const output = await call<Ticket & Stats>('exchange', {
        op: action,
        path,
        deck,
        media,
        progress,
        dictionary,
        voiceBank,
        works,
        options,
      })
      if (output.id) show(output)
      else {
        if (!out) await accept(output)
        done(output)
      }
    } catch (e) {
      fail(notifyError(e))
    } finally {
      setBusy(false)
    }
  }
  function dismiss() {
    if (busy || ticket?.state === 'moving') return
    if (ticket) void call('exchange', { op: 'cancel', id: ticket.id }).catch(() => {})
    close()
  }
  return (
    <Modal title="Transferir dados" close={dismiss}>
      <div className="stack exchange">
        {ticket ? (
          <section className="panel stack">
            <h2>
              <Smartphone /> {ticket.state === 'moving' ? 'Transferindo…' : 'Conectar Android'}
            </h2>
            <p>
              Na mesma rede Wi-Fi, abra <b>Transferir</b> no Nagi do aparelho e informe o endereço e o
              código abaixo.
            </p>
            <label>
              Endereço
              <input readOnly value={ticket.address} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <label>
              Código de uso único
              <input readOnly value={ticket.code} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <button
              className="secondary"
              onClick={() =>
                navigator.clipboard
                  .writeText(ticket.address + ' ' + ticket.code)
                  .catch(() => fail('Copie os dois campos manualmente.'))
              }
            >
              <Copy />
              Copiar conexão
            </button>
            <small>
              O código expira em cinco minutos. Mantenha o Nagi aberto e aceite apenas em seu próprio
              aparelho.
            </small>
          </section>
        ) : (
          <>
            <div className="exchange-modes">
              {(Object.keys(modes) as Action[]).map((a) => (
                <button
                  key={a}
                  aria-pressed={a === action}
                  disabled={busy}
                  onClick={() => {
                    choose(a)
                    done(undefined)
                    fail('')
                  }}
                >
                  {a === 'export' ? (
                    <ArrowUpFromLine />
                  ) : a === 'import' ? (
                    <ArrowDownToLine />
                  ) : (
                    <Smartphone />
                  )}
                  {modes[a]}
                </button>
              ))}
            </div>
            {out ? (
              <fieldset className="stack" disabled={busy}>
                <label>
                  Baralhos · {num(count)} cartões
                  <select value={deck} onChange={(e) => select(e.target.value)}>
                    <option value="*">Todos os baralhos</option>
                    <option value="">Sem cartões</option>
                    {names.map((n) => (
                      <option key={n} value={n}>
                        {n.replaceAll('::', ' › ')}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  Inclui sub-baralhos, exemplos, etiquetas, respostas e agendamento. A lixeira fica de
                  fora.
                </small>
                <label className="line">
                  <input type="checkbox" checked={media} onChange={(e) => attach(e.target.checked)} />{' '}
                  Imagens, áudios e anexos dos cartões
                </label>
                <label className="line">
                  <input type="checkbox" checked={progress} onChange={(e) => track(e.target.checked)} />{' '}
                  Progresso e histórico de todas as obras
                </label>
                <label className="line">
                  <input type="checkbox" checked={dictionary} onChange={(e) => dict(e.target.checked)} />{' '}
                  Todos os dicionários para Android
                </label>
                <label className="line">
                  <input
                    type="checkbox"
                    checked={voiceBank}
                    onChange={(e) => setBank(e.target.checked)}
                  />
                  Banco de pronúncias para Android
                </label>
                {(dictionary || voiceBank) && (
                  <small>
                    Para enviar só os recursos, escolha Sem cartões e desmarque o histórico. Reserve
                    espaço para o pacote e a cópia extraída.
                  </small>
                )}
                <details>
                  <summary>Arquivos de obras · {works.length} selecionados</summary>
                  <div className="exchange-works">
                    {items.length ? (
                      <button
                        type="button"
                        className="textbtn"
                        onClick={() => take(works.length === items.length ? [] : items.map((w) => w.id))}
                      >
                        {works.length === items.length ? 'Limpar' : 'Selecionar todas'}
                      </button>
                    ) : (
                      <small>Sem arquivos na coleção.</small>
                    )}
                    {items.map((w) => (
                      <label className="line" key={w.id}>
                        <input
                          type="checkbox"
                          checked={works.includes(w.id)}
                          onChange={(e) =>
                            take(e.target.checked ? [...works, w.id] : works.filter((id) => id !== w.id))
                          }
                        />
                        {w.title}
                      </label>
                    ))}
                  </div>
                </details>
                <small>
                  {action === 'send'
                    ? 'No Android, envie primeiro suas alterações pendentes. A nova seleção substituirá a coleção móvel.'
                    : 'O arquivo .nagi contém dados pessoais e mídia sem senha. Guarde-o em local seguro.'}
                </small>
              </fieldset>
            ) : (
              <p>
                {action === 'receive'
                  ? 'Receba as revisões, novos cartões e sessões registrados no Android. O Nagi atualiza os intervalos pelo histórico de respostas.'
                  : 'Abra um arquivo .nagi da sua coleção. Os cartões existentes serão preservados e as respostas inéditas serão incorporadas. Faça um backup antes de reunir coleções.'}
              </p>
            )}
            <button
              className="primary"
              disabled={
                busy || (out && !deck && !progress && !works.length && !dictionary && !voiceBank)
              }
              onClick={run}
            >
              {busy ? 'Preparando…' : modes[action]}
            </button>
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {result && (
          <div className="panel" role="status">
            <b>Transferência concluída</b>
            <p>
              {num(result.cards || 0)} cartões · {num(result.reviews || 0)} revisões ·{' '}
              {num(result.sessions || 0)} sessões
            </p>
            {!!result.missing && <small>{result.missing} anexos indisponíveis.</small>}
          </div>
        )}
      </div>
    </Modal>
  )
}
export function ExchangeButton({ api, history = false }: { api: Services; history?: boolean }) {
  const [opened, set] = useState(false)
  return (
    <>
      <button className="textbtn" onClick={() => set(true)}>
        <Smartphone />
        Transferir dados
      </button>
      {opened && (
        <Exchange api={api} initial={history ? '' : '*'} history={history} close={() => set(false)} />
      )}
    </>
  )
}
