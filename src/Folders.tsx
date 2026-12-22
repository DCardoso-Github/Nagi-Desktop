import { useState } from 'react'
import { Check, ChevronRight, FolderOpen, FolderPlus, FolderMinus, Plus, Search } from 'lucide-react'
import { Artwork } from './Artwork'
import { titleOf } from './Shelves'
import { type Work, notifyError } from './core'
import { Modal, type Services } from './ui'
import { library } from './processing'

export const shelvesOf = (w: Work) => w.shelves?.split('\n').filter(Boolean) || []
export const foldersOf = (works: Work[]) =>
  Array.from(new Set(works.flatMap(shelvesOf))).sort((a, b) =>
    a.localeCompare(b, 'pt-BR', { numeric: true }),
  )
export function Folders({
  api,
  visit,
  create,
}: {
  api: Services
  visit: (n: string) => void
  create: () => void
}) {
  const folders = foldersOf(api.db.works)
  return (
    <>
      <div className="line spread wrap">
        <p>Agrupe as obras por tema ou objetivo sem mover os arquivos.</p>
        <button className="secondary" disabled={!api.db.works.length} onClick={create}>
          <FolderPlus />
          Nova pasta
        </button>
      </div>
      {!folders.length && (
        <div className="studio-empty">
          <FolderOpen />
          <b>Organize a primeira pasta</b>
          <small>
            {api.db.works.length
              ? 'Selecione uma ou mais obras em “Nova pasta”.'
              : 'Adicione uma obra para começar.'}
          </small>
        </div>
      )}
      <div className="folder-grid">
        {folders.map((n) => {
          const list = api.db.works.filter((w) => shelvesOf(w).includes(n))
          return (
            <button className="panel" key={n} onClick={() => visit(n)}>
              <span className="folder-thumb">
                {list
                  .slice(0, 3)
                  .reverse()
                  .map((w) => (
                    <Artwork key={w.id} work={w} />
                  ))}
              </span>
              <span className="grow">
                <b>{n}</b>
                <small>
                  {list.length} {list.length === 1 ? 'obra' : 'obras'}
                </small>
              </span>
              <ChevronRight />
            </button>
          )
        })}
      </div>
    </>
  )
}

export function FolderEdit({
  api,
  one,
  ids,
  folder,
  close,
  visit,
}: {
  api: Services
  one?: Work
  ids?: string[]
  folder?: string
  close: () => void
  visit: (s: string) => void
}) {
  const [name, rename] = useState(folder || ''),
    [q, search] = useState(''),
    [selected, pick] = useState(one ? [one.id] : ids ?? []),
    [busy, lock] = useState(false),
    [error, fail] = useState('')
  const works = api.db.works,
    all = foldersOf(works)
  const list = works.filter((w) =>
    [w.title, titleOf(w)].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  async function save(n: string, remove = false) {
    lock(true)
    fail('')
    try {
      await library('batch', { ids: selected, action: remove ? 'remove' : 'add', name: n.trim() })
      await api.refresh()
      close()
      if (!one) visit(n.trim())
      api.msg(remove ? 'Obra retirada da pasta.' : 'Pasta atualizada.')
    } catch (e) {
      fail(notifyError(e))
    } finally {
      lock(false)
    }
  }
  return (
    <Modal
      title={one ? 'Organizar em pastas' : folder || ids ? 'Adicionar à pasta' : 'Nova pasta'}
      close={close}
    >
      <div className="stack studio-form">
        {one && <b>{titleOf(one)}</b>}
        {!folder ? (
          <label>
            Nome da pasta
            <input
              autoFocus
              list={ids?'hy-existing-folders':undefined}
              value={name}
              maxLength={100}
              onChange={(e) => rename(e.target.value)}
              placeholder="Ex. Leituras para o N3"
            />
            {ids&&<datalist id="hy-existing-folders">{all.map(n=><option value={n} key={n}/>)}</datalist>}
          </label>
        ) : (
          <b>{folder}</b>
        )}
        {one ? (
          <div className="scroll-items">
            {all.map((n) => {
              const has = shelvesOf(one).includes(n)
              return (
                <button key={n} className="row widebtn" disabled={busy} onClick={() => save(n, has)}>
                  <FolderOpen />
                  <b className="grow">{n}</b>
                  {has ? (
                    <>
                      <FolderMinus />
                      Retirar
                    </>
                  ) : (
                    <>
                      <Plus />
                      Adicionar
                    </>
                  )}
                </button>
              )
            })}
          </div>
        ) : (
          <>
            <div className="search">
              <Search />
              <input value={q} placeholder="Buscar obras" onChange={(e) => search(e.target.value)} />
            </div>
            <div className="scroll-items">
              {list.filter(w=>!ids||ids.includes(w.id)).map((w) => {
                const has = !!folder && shelvesOf(w).includes(folder)
                return (
                  <button
                    type="button"
                    key={w.id}
                    disabled={has}
                    aria-pressed={has || selected.includes(w.id)}
                    className="row widebtn"
                    onClick={() =>
                      pick(
                        selected.includes(w.id)
                          ? selected.filter((id) => id !== w.id)
                          : [...selected, w.id],
                      )
                    }
                  >
                    <span className="mini-cover">
                      <Artwork work={w} />
                    </span>
                    <b className="grow">{titleOf(w)}{ids&&<small> · {w.kind} · {w.title}</small>}</b>
                    {(has || selected.includes(w.id)) && <Check />}
                  </button>
                )
              })}
            </div>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <button
          className="primary"
          disabled={busy || !name.trim() || !selected.length}
          onClick={() => save(name)}
        >
          <FolderPlus />
          {one ? 'Adicionar à pasta' : 'Adicionar seleção · ' + selected.length}
        </button>
        <small>Uma obra pode estar em várias pastas. Pastas vazias desaparecem automaticamente.</small>
      </div>
    </Modal>
  )
}
