import { useState } from 'react'
import { Modal, type Services } from './ui'
import { call, notifyError, type Work } from './core'
import { seriesSetting, collections } from './series'
export function GroupDialog({ w, api, close }: { w: Work; api: Services; close: () => void }) {
  const { db } = api
  const current = collections(db.works, db.settings).find((g) => g.items.some((x) => x.id === w.id))!
  const [title, change] = useState(current.title)
  const [selected, pick] = useState(current.items.map((x) => x.id))
  const [query, search] = useState('')
  const [busy, wait] = useState(false)
  async function save(value: string) {
    wait(true)
    try {
      const groups = new Map(db.settings.map((s) => [s.key, s.value]))
      for (const x of db.works) {
        const key = seriesSetting(x)
        const next = value
          ? selected.includes(x.id)
            ? value
            : current.items.includes(x)
              ? '-'
              : undefined
          : current.items.includes(x)
            ? ''
            : undefined
        if (next !== undefined && groups.get(key) !== next) await call('setting', { key, value: next })
      }
      await api.refresh()
      close()
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="Agrupar por obra" close={close}>
      <div className="stack">
        <label>
          Nome da obra
          <input value={title} onChange={(e) => change(e.target.value)} maxLength={130} />
        </label>
        <input
          placeholder="Buscar episódios, volumes ou capítulos"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <div className="group-pick">
          {db.works
            .filter((x) => x.title.toLowerCase().includes(query.trim().toLowerCase()))
            .map((x) => (
              <label className="line" key={x.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(x.id)}
                  disabled={x.id === w.id}
                  onChange={(e) =>
                    pick(e.target.checked ? [...selected, x.id] : selected.filter((y) => y !== x.id))
                  }
                />
                <span>
                  {x.title}
                  <small>{x.kind}</small>
                </span>
              </label>
            ))}
        </div>
        <div className="line spread">
          <button className="textbtn" disabled={busy} onClick={() => save('')}>
            Restaurar automático
          </button>
          <button
            className="primary"
            disabled={busy || !title.trim()}
            onClick={() => save(selected.length === 1 ? '-' : title.trim())}
          >
            {selected.length === 1 ? 'Manter separado' : 'Agrupar ' + selected.length + ' itens'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
