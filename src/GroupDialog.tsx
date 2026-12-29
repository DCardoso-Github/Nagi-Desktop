import { useRef, useState } from 'react'
import { ArrowLeft, Check, Search } from 'lucide-react'
import { Modal, type Services } from './ui'
import { notifyError, type Work, type Data } from './core'
import { library } from './processing'
import { collections, groupSummary, partOf } from './series'
import { franchiseOf, searchKey } from './libraryIndex'
import { Artwork } from './Artwork'
import { titleOf } from './Shelves'

export type GroupTarget = { work: Work; scope: 'adaptation' | 'franchise'; suggested?:string[] }

function choices(db: Data, w: Work, family: boolean) {
  const series = collections(db.works, db.settings)
  const current = series.find((s) => s.items.some((v) => v.id === w.id))
  const anchor = db.works.find((item) => item.id === w.id) ?? w
  const group = family ? current && franchiseOf(current)?.id : anchor.adaptationId
  const previous = group
    ? db.works.filter((item) => (family ? item.franchiseId : item.adaptationId) === group)
    : (current?.items.filter((x) => family || x.kind === anchor.kind) ?? [])
  const options = family
    ? series.map((s) => ({
        key: s.key,
        title: s.items.length === 1 ? titleOf(s.resume) : s.title,
        items: s.items,
        cover: s.resume,
        info: [
          s.resume.kind,
          s.items.length > 1 ? groupSummary(s.items) : s.resume.edition,
          franchiseOf(s)?.id !== group ? franchiseOf(s)?.title : undefined,
        ]
          .filter(Boolean)
          .join(' · '),
      }))
    : db.works
        .filter((item) => item.kind === anchor.kind)
        .map((item) => ({
          key: item.id,
          title: item.title,
          items: [item],
          cover: item,
          info: [
            item.kind,
            partOf(item).label,
            item.edition,
            item.adaptationId !== group ? item.adaptationTitle : undefined,
          ]
            .filter(Boolean)
            .join(' · '),
        }))
  const before = new Set(previous.map((v) => v.id))
  return {
    group: group || '',
    before,
    options,
    revision: db.libraryRevision ?? 0,
    title:
      (family ? previous[0]?.franchiseTitle : anchor.adaptationTitle) || current?.title || anchor.title,
  }
}

export function GroupDialog({
  target,
  api,
  close,
}: {
  target: GroupTarget
  api: Services
  close: () => void
}) {
  const { work: w, scope } = target
  const family = scope === 'franchise'
  const [base, rebase] = useState(() => choices(api.db, w, family))
  const [title, change] = useState(base.title)
  const [selected, pick] = useState(
    () =>
      new Set(
        base.options
          .filter((o) => o.items.some((v) => base.before.has(v.id) || target.suggested?.includes(v.id)))
          .flatMap((o) => o.items.map((v) => v.id)),
      ),
  )
  const [q, search] = useState('')
  const [busy, lock] = useState(false)
  const [error, fail] = useState('')
  const [conflict, warn] = useState(false)
  const [preview, show] = useState<'save' | 'clear' | null>(null)
  const request = useRef('')
  const rows = base.options.filter((o) =>
    searchKey([o.title, o.info, ...o.items.map((x) => x.title)].join(' ')).includes(searchKey(q)),
  )
  const chosen = base.options.filter((o) => o.items.every((v) => selected.has(v.id)))
  const affected = base.options.filter((o) =>
    o.items.some((v) => base.before.has(v.id) || (preview === 'save' && selected.has(v.id))),
  )
  const latest = conflict ? choices(api.db, w, family) : null
  const changed = latest
    ? latest.options.filter((o) =>
        o.items.some((i) => latest.before.has(i.id) !== base.before.has(i.id)),
      )
    : []
  const clear = preview === 'clear'
  function review(mode: 'save' | 'clear') {
    request.current = crypto.randomUUID()
    fail('')
    show(mode)
  }
  async function save() {
    lock(true)
    fail('')
    try {
      const result = await library<{ conflict?: boolean; revision: number }>('linkTitles', {
        scope,
        request: request.current,
        revision: base.revision,
        id: base.group,
        title: title.trim(),
        selected: clear ? [] : [...selected],
        previous: [...base.before],
        automatic: clear,
      })
      if (result.conflict) {
        warn(true)
        await api.refresh()
        return
      }
      await api.refresh()
      close()
      api.msg(
        clear
          ? family
            ? 'Franquia desvinculada.'
            : 'Agrupamento automático restaurado.'
          : family
            ? 'Franquia atualizada.'
            : 'Agrupamento atualizado.',
      )
    } catch (e) {
      fail(notifyError(e))
    } finally {
      lock(false)
    }
  }
  function compare() {
    const next = choices(api.db, w, family)
    const available = new Set(next.options.flatMap((o) => o.items.map((x) => x.id)))
    const keep = next.options.filter((o) =>
      o.items.every((v) => selected.has(v.id) && available.has(v.id)),
    )
    pick(new Set(keep.flatMap((o) => o.items.map((v) => v.id))))
    rebase(next)
    warn(false)
    show(null)
    fail('')
    search('')
  }
  return (
    <Modal wide
      title={preview ? 'Conferir alterações' : family ? 'Organizar franquia' : 'Agrupar por obra'}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="hy-edit">
        {!preview ? (
          <>
            <label>
              {family ? 'Nome da franquia' : 'Título da adaptação'}
              <input value={title} onChange={(e) => change(e.target.value)} maxLength={160} />
            </label>
            <small>
              {family
                ? 'Reúna adaptações mantendo a posição de cada uma.'
                : 'Selecione os volumes ou episódios que formam uma única obra.'}
            </small>
            <label className="hy-search">
              <Search />
              <input
                aria-label="Buscar no agrupamento"
                type="search"
                value={q}
                placeholder={family ? 'Buscar adaptações' : 'Buscar arquivos'}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          </>
        ) : (
          <div className="hy-notice">
            <b>
              {clear
                ? family
                  ? 'Desvincular franquia'
                  : 'Restaurar agrupamento automático'
                : title.trim()}
            </b>
            <small>As posições, os cartões e os arquivos serão mantidos.</small>
          </div>
        )}
        <div className="hy-picks" data-preview={preview}>
          {(preview ? affected : rows).map((o) => {
            const checked = o.items.every((x) => selected.has(x.id))
            const was = o.items.some((x) => base.before.has(x.id))
            return (
              <label key={o.key}>
                {!preview && (
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = new Set(selected)
                      for (const x of o.items)
                        if (checked) next.delete(x.id)
                        else next.add(x.id)
                      pick(next)
                    }}
                  />
                )}
                <Artwork work={o.cover} />
                <span>
                  <b>{o.title}</b>
                  <small>{o.info}</small>
                </span>
                {preview && (
                  <strong>
                    {clear
                      ? family
                        ? 'Separar'
                        : 'Restaurar'
                      : checked
                        ? was
                          ? 'Manter'
                          : 'Vincular'
                        : 'Separar'}
                  </strong>
                )}
              </label>
            )
          })}
          {!preview && !rows.length && <small>Nenhum resultado para a busca.</small>}
        </div>
        {conflict && (
          <div role="alert">
            Outra janela alterou os vínculos. Sua seleção foi preservada.
            {latest && latest.title !== base.title && <p>Título atual · {latest.title}</p>}
            {changed.map((o) => (
              <p key={o.key}>
                {o.items.some((i) => latest?.before.has(i.id)) ? 'Incluído' : 'Retirado'} · {o.title} ·{' '}
                {o.info}
              </p>
            ))}
            <button
              className="textbtn"
              disabled={busy || (api.db.libraryRevision ?? 0) === base.revision}
              onClick={compare}
            >
              Revisar com os dados atuais
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="hy-actions">
          {preview ? (
            <>
              <button className="secondary" disabled={busy || conflict} onClick={() => show(null)}>
                <ArrowLeft />
                Voltar
              </button>
              <button className="primary" disabled={busy || conflict} onClick={save}>
                <Check />
                Confirmar alterações
              </button>
            </>
          ) : (
            <>
              <button
                className="textbtn"
                disabled={busy || (family && !base.group)}
                onClick={() => review('clear')}
              >
                {family ? 'Desvincular franquia' : 'Restaurar automático'}
              </button>
              <button
                className="primary"
                disabled={!title.trim() || busy || chosen.length < (family ? 2 : 1) || !base.before.size}
                onClick={() => review('save')}
              >
                Conferir seleção ({chosen.length})
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
