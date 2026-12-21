import { useEffect, useState } from 'react'
import { Trash2, Undo2 } from 'lucide-react'
import { call, notifyError, num } from './core'
import { Modal, type Services } from './ui'

type Item = {
  id: string
  kind: 'card' | 'deck'
  name: string
  deck: string
  stamp: number
  amount: number
}
type Request = { op: 'list' } | { op: 'deck'; deck: string } | { op: 'cards'; ids: string[] }
export function useCardTrash(api: Services, changed?: () => void) {
  const [request, show] = useState<Request>()
  return {
    openTrash: () => show({ op: 'list' }),
    removeCards: (ids: string[]) => show({ op: 'cards', ids }),
    removeDeck: (deck: string) => ({
      name: 'Excluir baralho',
      Icon: Trash2,
      danger: true,
      run: () => show({ op: 'deck', deck }),
    }),
    modal: request && (
      <TrashDialog request={request} api={api} close={() => show(undefined)} changed={changed} />
    ),
  }
}

function TrashDialog({
  api,
  request,
  close,
  changed,
}: {
  api: Services
  request: Request
  close: () => void
  changed?: () => void
}) {
  const [items, load] = useState<Item[]>(),
    [error, fail] = useState(''),
    [busy, lock] = useState(false)
  const [query, search] = useState(''),
    [filter, choose] = useState('')
  const [page, move] = useState(0)
  const [selected, select] = useState(new Set<string>())
  const listing = request.op === 'list'
  const deck = request.op === 'deck' ? request.deck : ''
  const count =
    request.op === 'cards'
      ? request.ids.length
      : deck
        ? api.db.cards.filter((c) => c.deck === deck || c.deck.startsWith(deck + '::')).length
        : 0
  useEffect(() => {
    if (listing)
      call<Item[]>('cardTrashList')
        .then(load)
        .catch((e) => fail(notifyError(e)))
  }, [listing])
  const matches = (items || []).filter(
    (r) =>
      (!filter || filter === r.kind) &&
      (r.name + ' ' + r.deck).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const offset = Math.min(page, Math.max(0, Math.floor((matches.length - 1) / 50) * 50))
  const visible = matches.slice(offset, offset + 50)
  async function run(rows: Item[] = []) {
    if (busy) return
    lock(true)
    fail('')
    try {
      await call(
        'cardTrash',
        listing
          ? { op: 'restore', ids: rows.map(({ kind, id }) => ({ kind, id })) }
          : { ...request, count },
      )
      await api.refresh()
      changed?.()
      if (listing) {
        load(items?.filter((r) => !rows.includes(r)))
        select(new Set())
        api.msg('Itens restaurados.')
      } else {
        if (deck) {
          const last = localStorage.getItem('nagi.deck')
          if (last === deck || last?.startsWith(deck + '::')) localStorage.removeItem('nagi.deck')
        }
        close()
        api.msg('Movido para a lixeira de cartões e baralhos.')
      }
    } catch (e) {
      fail(notifyError(e))
    } finally {
      lock(false)
    }
  }
  return (
    <Modal
      wide={listing}
      title={listing ? 'Lixeira de cartões e baralhos' : deck ? 'Excluir baralho' : 'Excluir cartões'}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="stack card-trash">
        {listing ? (
          <>
            <div className="line wrap">
              <input
                className="grow"
                type="search"
                placeholder="Buscar na lixeira"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  move(0)
                  select(new Set())
                }}
              />
              <select
                aria-label="Itens na lixeira"
                value={filter}
                onChange={(e) => {
                  choose(e.target.value)
                  move(0)
                  select(new Set())
                }}
              >
                <option value="">Todos</option>
                <option value="card">Cartões</option>
                <option value="deck">Baralhos</option>
              </select>
            </div>
            <small>
              A restauração devolve cada cartão ao baralho de origem. Se o nome já existir, o conteúdo
              será reunido.
            </small>
            <div className="trash-results">
              {!items && !error && 'Carregando…'}
              {items &&
                !visible.length &&
                (items.length ? 'Nenhum resultado.' : 'A lixeira está vazia.')}
              {visible.map((r) => (
                <div className="line" key={r.id}>
                  <label className="line grow">
                    <input
                      type="checkbox"
                      checked={selected.has(r.id)}
                      onChange={(e) => {
                        const ids = new Set(selected)
                        if (e.target.checked) ids.add(r.id)
                        else ids.delete(r.id)
                        select(ids)
                      }}
                    />
                    <span>
                      <b>{r.name}</b>
                      <small>
                        {r.kind === 'deck' ? 'Baralho · ' + num(r.amount) + ' cartões' : r.deck} ·{' '}
                        {new Date(r.stamp).toLocaleDateString('pt-BR')}
                      </small>
                    </span>
                  </label>
                  <button className="secondary" disabled={busy} onClick={() => run([r])}>
                    <Undo2 />
                    Restaurar
                  </button>
                </div>
              ))}
            </div>
            <div className="line wrap">
              <small className="grow">{num(matches.length)} itens</small>
              {matches.length > 50 && (
                <>
                  <button className="textbtn" disabled={!offset} onClick={() => move(offset - 50)}>
                    Anterior
                  </button>
                  <button
                    className="textbtn"
                    disabled={offset + 50 >= matches.length}
                    onClick={() => move(offset + 50)}
                  >
                    Próxima
                  </button>
                </>
              )}
              <button
                className="primary"
                disabled={busy || !selected.size}
                onClick={() => run(matches.filter((r) => selected.has(r.id)))}
              >
                Restaurar seleção ({num(selected.size)})
              </button>
            </div>
          </>
        ) : (
          <>
            {deck && <b>{deck}</b>}
            <p>
              {deck
                ? 'O baralho, seus sub-baralhos e ' +
                  num(count) +
                  ' cartões serão movidos para a lixeira.'
                : count === 1
                  ? 'O cartão selecionado será movido para a lixeira.'
                  : num(count) + ' cartões serão movidos para a lixeira.'}{' '}
              Você poderá restaurar o conteúdo, a mídia e o histórico de revisão.
            </p>
            <footer>
              <button className="secondary" disabled={busy} onClick={close}>
                Cancelar
              </button>
              <button className="primary" disabled={busy} onClick={() => run()}>
                <Trash2 />
                Mover para a lixeira
              </button>
            </footer>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
