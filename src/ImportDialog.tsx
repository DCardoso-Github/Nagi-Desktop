import { useState, useMemo } from 'react'
import {
  ArrowLeft,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  Check,
  CircleCheck,
  Layers3,
  Copy,
  Link2,
  ArrowDown01,
  ArchiveRestore,
  Undo2,
  AlertCircle,
  Files,
  Save,
  Trash2,
  ChevronRight,
  Clock3,
  LibraryBig,
  History,
  X,
} from 'lucide-react'
import { Modal, iconOf } from './ui'
import { base, num } from './core'
import { catalogGroups, compareRows, pending, needsReader, type ImportRow } from './batchImport'
import { useBatchImport, type ImportProps } from './useBatchImport'
import { ImportDetails, sizeText } from './ImportDetails'
import type { Candidate } from './identity'
import { identityFor, partName } from './partPlan'
import { CatalogPicker, IdentityDialog, online } from './Identification'
import { pendingCatalogGroups } from './importIdentity'
import './design/intake.css'

const perPage = 45
type Tab = 'all' | 'ready' | 'copies' | 'drafts' | 'done'
const unit = (n: number, label: string, plural = label + 's') =>
  num(n) + ' ' + (n === 1 ? label : plural)
export function BatchImport(props: ImportProps) {
  const m = useBatchImport(props)
  const { rows, receipts, review, external, undo, busy, catalog } = m
  const { issues, duplicates, executable, drafts } = review
  const [discard, confirm] = useState('')
  const [selection, select] = useState('')
  const [tab, filter] = useState<Tab>('all')
  const [groupPath, chooseGroup] = useState('')
  const [page, turn] = useState(0)
  const [sorted, order] = useState(true)
  const [wizard, showWizard] = useState<{groups:ImportRow[][]; step:number; picks:Map<string,Candidate>}>()
  const [chosen, choose] = useState<Candidate>()
  const live = receipts.filter((i) => !i.trashed)
  const trashed = receipts.length - live.length
  const eligible = rows.filter((r) => pending(r) && !!r.inspection)
  const waiting = rows.some(pending)
  const active = rows.length > 0 || receipts.length > 0
  const copies = rows.filter((r) => duplicates.has(r.path) || r.state === 'exists')
  const completed = rows.filter((r) => r.state === 'done')
  const groups = { all: rows, ready: executable, copies, drafts, done: completed }
  const counts: [Tab, typeof Files, string][] = [
    ['all', Files, 'Todos · ' + rows.length],
    ['ready', CircleCheck, unit(executable.length, 'pronto')],
    ['copies', Copy, unit(copies.length, 'cópia')],
    ['drafts', Clock3, unit(drafts.length, 'rascunho')],
    ['done', LibraryBig, unit(completed.length, 'importado')],
  ]
  const currentTab = groups[tab].length ? tab : 'all'
  const preview=useMemo(()=>catalogGroups(groups[currentTab]),[groups[currentTab]])
  const activeGroup=preview.find(group=>group.some(row=>row.path===groupPath))
  const list = activeGroup??groups[currentTab]
  const ordered = useMemo(() => (sorted ? [...list].sort(compareRows) : list), [list, sorted])
  const current = Math.min(page, Math.max(0, Math.ceil(ordered.length / perPage) - 1))
  const visible = ordered.slice(current * perPage, (current + 1) * perPage)
  const focus = visible.find((r) => r.path === selection) ?? visible[0]
  function reset(next: Tab = 'all') {
    filter(next)
    chooseGroup('')
    turn(0)
    select('')
  }
  const hide = () => {
    if (!busy) {
      if (undo) m.cancelUndo()
      else if (waiting) void m.save()
      else props.close()
    }
  }
  const add = (source: 'folder' | 'files') => {
    reset()
    void m.add(source)
  }
  const pendingGroups = useMemo(() => pendingCatalogGroups(props.api.db.works, m.newIds),
    [props.api.db.works, m.newIds])
  if (wizard && !busy) {
    const {groups,step,picks} = wizard
    const group = groups[step], row = group[0]
    const local = identityFor(row.plan,row.kind)
    const finish = (item?:Candidate) => {
      const next = new Map(picks)
      if (item) for (const part of group) next.set(part.path,item)
      choose(undefined)
      if (step+1 < groups.length) showWizard({groups, step:step+1, picks:next})
      else {
        showWizard(undefined)
        void m.run(next)
      }
    }
    const back = () => { choose(undefined); showWizard(undefined) }
    return <Modal wide title="Identificar obra" close={back}>
      <section className="id-review">
        <div className="id-context">
          <div><b lang="ja">{local.title}</b>
            <small>{[row.kind,local.season && 'Temporada '+local.season,row.plan.edition,unit(group.length,'arquivo')].filter(Boolean).join(' · ')}</small>
          </div>
          <span className="tag">Obra {step+1} de {groups.length}</span>
        </div>
        <details className="int-targets">
          <summary>{base(row.path)}{group.length>1?' e mais '+(group.length-1):''}</summary>
          {group.map(part=><div key={part.path}>{base(part.path)}{part.inspection?.subtitle && <small> · {base(part.inspection.subtitle)}</small>}</div>)}
        </details>
        <CatalogPicker key={row.path} local={local} enabled selected={chosen} change={choose}/>
      </section>
      <footer>
        <button className="textbtn" onClick={back}>Voltar ao lote</button>
        <button className="secondary" onClick={()=>finish()}>Identificar depois</button>
        <button className="primary" disabled={!chosen} onClick={()=>finish(chosen)}><Check/>
          {step+1===groups.length?'Confirmar e importar':'Confirmar e continuar'}
        </button>
      </footer>
    </Modal>
  }
  if (!busy && !undo && online(props.api) && pendingGroups.length) {
    const [work, ...parts] = pendingGroups[0]
    const skip = () => {
      const reviewed = new Set(pendingGroups[0].map(w => w.id))
      m.reviewNew(m.newIds.filter(id => !reviewed.has(id)))
    }
    return <IdentityDialog key={work.id} api={props.api} w={work} parts={parts}
      remaining={pendingGroups.length} close={() => m.reviewNew([])} next={skip}/>
  }
  const controls = (
    <div className="int-line">
      <button className={active ? 'secondary' : 'primary'} disabled={busy} onClick={() => add('files')}>
        <FilePlus2 />
        Adicionar arquivos
      </button>
      <button className="secondary" disabled={busy} onClick={() => add('folder')}>
        <FolderOpen />
        Incluir pasta
      </button>
    </div>
  )
  function line(row: ImportRow) {
    const Icon = iconOf(row.kind)
    const copy = duplicates.get(row.path)
    const issue = row.error || issues.get(row.path)
    const flag =
      row.state === 'done'
        ? 'done'
        : row.state === 'exists' || copy
          ? 'copies'
          : issue || !row.checked
            ? 'drafts'
            : 'ready'
    const label =
      row.state === 'done'
        ? 'Importado'
        : row.state === 'exists'
          ? row.inspection?.duplicate === 'trash'
            ? 'Na Lixeira'
            : 'Já existe'
          : copy
            ? 'Cópia'
            : row.reconfirm
              ? 'Origem alterada'
              : row.error
                ? 'Verificar'
                : !row.checked
                  ? 'Rascunho'
                  : needsReader(row)
                    ? 'Escolher leitor'
                    : issue
                      ? 'Conferir'
                      : 'Pronto'
    const { number, season, axis } = row.plan
    const meta = copy
      ? 'Mesmo conteúdo de ' + base(copy)
      : [
          needsReader(row) ? 'EPUB' : row.kind,
          season ? 'Temp. ' + season : '',
          number != null ? partName[axis] + ' ' + number : '',
          row.plan.edition,
          row.inspection?.subtitle ? 'Com legenda' : '',
          row.inspection && sizeText(row.inspection.bytes),
        ]
          .filter(Boolean)
          .join(' · ')
    return (
      <article className="import-file" data-current={row === focus} data-flag={flag} key={row.path}>
        {pending(row) ? (
          <input
            type="checkbox"
            aria-label={'Incluir ' + base(row.path)}
            disabled={!row.inspection || !!row.error}
            checked={row.checked}
            onChange={(e) => m.patch({ ...row, checked: e.target.checked })}
          />
        ) : (
          <Check />
        )}
        <button
          className="int-row"
          aria-pressed={row === focus}
          onClick={() => select(row.path)}
          title={row.path}
        >
          <span className="int-icon" data-axis={axis}>
            <Icon />
          </span>
          <span className="int-name">
            <b>{base(row.path)}</b>
            <small>{meta}</small>
          </span>
          <span className="int-tag">{label}</span>
          <ChevronRight />
        </button>
        {pending(row) && (
          <button
            className="icon int-remove"
            aria-label={'Retirar ' + base(row.path)}
            title="Retirar do lote"
            onClick={() => m.set(rows.filter((r) => r.path !== row.path))}
          >
            <X />
          </button>
        )}
      </article>
    )
  }
  return (
    <Modal
      title="Importar em lote"
      wide
      close={hide}
      heading={
        <span className="dialog-name">
          {undo ? <Undo2 /> : <FolderPlus />}
          {undo ? 'Desfazer importação' : active ? 'Conferir importação' : 'Importar em lote'}
        </span>
      }
    >
      <div className="import-view intake">
        {undo ? (
          <>
            <div className="int-hint">
              <b>Enviar {unit(undo.items.length, 'item', 'itens')} à Lixeira?</b>
              <p>
                Somente estes itens ativos do lote serão removidos. Os originais, os cartões e os
                rascunhos serão preservados.
              </p>
            </div>
            <div className="arrange-list">
              {undo.items.map((item) => {
                const choice = item.plan ? JSON.parse(item.plan) : null
                return (
                  <div className="arrange-line" key={item.work}>
                    <ArchiveRestore />
                    <div>
                      <strong>{item.title}</strong>
                      <small>
                        {[item.kind, choice?.edition, item.path].filter(Boolean).join(' · ')}
                      </small>
                    </div>
                  </div>
                )
              })}
            </div>
            <footer>
              <button className="secondary" disabled={busy} onClick={m.cancelUndo}>
                Cancelar
              </button>
              <button className="primary danger" disabled={busy} onClick={() => void m.revert()}>
                <Trash2 />
                Enviar à lixeira
              </button>
            </footer>
          </>
        ) : (
          <>
            {!active && !busy && (
              <>
                <div className="int-start">
                  <span className="int-icon">
                    <Layers3 />
                  </span>
                  <h2>Adicione obras à Biblioteca</h2>
                  <p>
                    Escolha vídeos, mangás, livros e áudios juntos. Confira a ordem e as cópias antes de
                    importar.
                  </p>
                  {controls}
                </div>
                {!!catalog.list.length && (
                  <section className="int-drafts" aria-label="Rascunhos">
                    <b>Continuar uma importação</b>
                    {catalog.list.map((d) => (
                      <article key={d.batch}>
                        <Clock3 />
                        <div>
                          <b>{d.title || 'Sem título'}</b>
                          <small>
                            {discard === d.batch
                              ? 'Os itens importados serão mantidos.'
                              : unit(d.total, 'arquivo') +
                                ' · ' +
                                new Date(d.saved).toLocaleString('pt-BR')}
                          </small>
                        </div>
                        {discard === d.batch ? (
                          <>
                            <button className="textbtn" onClick={() => confirm('')}>
                              Cancelar
                            </button>
                            <button className="secondary" onClick={() => void m.recover(d, true)}>
                              Descartar pendências
                            </button>
                          </>
                        ) : (
                          <>
                            <button className="textbtn" onClick={() => confirm(d.batch)}>
                              Descartar
                            </button>
                            <button className="secondary" onClick={() => void m.recover(d)}>
                              Retomar lote
                            </button>
                          </>
                        )}
                      </article>
                    ))}
                  </section>
                )}
                {!!catalog.recent?.length && (
                  <details className="int-drafts">
                    <summary>Importações recentes · {catalog.recent.length}</summary>
                    {catalog.recent.map((d) => (
                      <article key={d.batch}>
                        <History />
                        <div>
                          <b>{d.title}</b>
                          <small>{unit(d.total, 'item ativo', 'itens ativos')}</small>
                        </div>
                        <button className="secondary" onClick={() => void m.showUndo(d.batch)}>
                          <Undo2 />
                          Desfazer lote
                        </button>
                      </article>
                    ))}
                  </details>
                )}
              </>
            )}
            {active && (
              <>
                <div className="int-top">
                  {controls}
                  <div className="int-storage" role="group" aria-label="Armazenamento do lote">
                    <button
                      aria-pressed={!external}
                      disabled={busy || !!receipts.length}
                      onClick={() => m.link(false)}
                    >
                      <Copy />
                      Copiar para a biblioteca
                    </button>
                    <button
                      aria-pressed={external}
                      disabled={busy || !!receipts.length}
                      onClick={() => m.link(true)}
                    >
                      <Link2 />
                      Manter na origem
                    </button>
                  </div>
                </div>
                {!!receipts.length && (
                  <div className="int-summary" role="status">
                    <CircleCheck />
                    {unit(live.length, 'item ativo', 'itens ativos')} neste lote
                    {trashed > 0 && ' · ' + trashed + ' na Lixeira'}
                    {drafts.length > 0 && ' · ' + unit(drafts.length, 'pendência')}
                  </div>
                )}
                <div className="int-filters" role="group" aria-label="Filtrar lote">
                  {preview.length>1&&<select aria-label="Obra no lote" value={activeGroup?.[0]?.path??''}
                    onChange={e=>{chooseGroup(e.target.value);turn(0);select('')}}>
                    <option value="">Todas as obras · {preview.length} grupos</option>
                    {preview.map(([r,...others])=><option key={r.path} value={r.path}>
                      {[r.plan.title||r.title,r.kind,r.plan.season && 'T'+r.plan.season,r.plan.edition,unit(others.length+1,'arquivo')].filter(Boolean).join(' · ')}
                    </option>)}
                  </select>}
                  {counts.map(
                    ([key, Icon, label]) =>
                      (key === 'all' || !!groups[key].length) && (
                        <button key={key} aria-pressed={key === currentTab} onClick={() => reset(key)}>
                          <Icon />
                          {label}
                        </button>
                      ),
                  )}
                </div>
                {!!rows.length && (
                  <div className="int-layout" inert={busy}>
                    <div className="int-index">
                      <div className="int-heading">
                        <label>
                          <input
                            type="checkbox"
                            disabled={!eligible.length}
                            checked={!!eligible.length && eligible.every((r) => r.checked)}
                            onChange={(e) =>
                              m.set(
                                rows.map((r) =>
                                  pending(r) && r.inspection ? { ...r, checked: e.target.checked } : r,
                                ),
                              )
                            }
                          />
                          Selecionar todo o lote
                        </label>
                        <button
                          className="textbtn"
                          aria-pressed={sorted}
                          onClick={() => {
                            order(!sorted)
                            turn(0)
                          }}
                        >
                          <ArrowDown01 />
                          {sorted ? 'Por parte' : 'Ordem dos arquivos'}
                        </button>
                      </div>
                      <div className="int-scroll" key={currentTab + current}>
                        {visible.map(line)}
                      </div>
                      {ordered.length > perPage && (
                        <div className="int-line">
                          <button
                            className="textbtn"
                            disabled={!current}
                            onClick={() => turn(current - 1)}
                          >
                            Anterior
                          </button>
                          <small>
                            {current + 1} / {Math.ceil(ordered.length / perPage)}
                          </small>
                          <button
                            className="textbtn"
                            disabled={(current + 1) * perPage >= ordered.length}
                            onClick={() => turn(current + 1)}
                          >
                            Próxima
                          </button>
                        </div>
                      )}
                    </div>
                    {focus && <ImportDetails key={focus.path} row={focus} m={m} props={props} />}
                  </div>
                )}
              </>
            )}
            {busy && (
              <progress
                aria-label="Progresso do lote"
                max={m.total || 1}
                value={m.total ? m.done : undefined}
              />
            )}
            {m.status && <small role="status">{m.status}</small>}
            <footer>
              {busy ? (
                <>
                  <span className="grow">{m.total ? m.done + ' / ' + m.total : ''}</span>
                  {m.total > 0 && (
                    <button className="secondary" onClick={m.interrupt}>
                      Interromper
                    </button>
                  )}
                </>
              ) : (
                <>
                  {!!live.length ? (
                    <button className="textbtn" onClick={() => void m.showUndo()}>
                      <Undo2 />
                      Desfazer lote
                    </button>
                  ) : (
                    !active && (
                      <button className="textbtn" onClick={props.back}>
                        <ArrowLeft />
                        Voltar
                      </button>
                    )
                  )}
                  <div className="grow">
                    {waiting && (
                      <small>
                        {external
                          ? 'A origem precisa continuar acessível.'
                          : sizeText(review.bytes) + ' em cópias · Originais preservados'}
                        {drafts.length > 0 && (
                          <span>{unit(drafts.length, 'item ficará', 'itens ficarão')} em rascunho</span>
                        )}
                      </small>
                    )}
                  </div>
                  {waiting ? (
                    <>
                      <button className="secondary" onClick={() => void m.save()}>
                        <Save />
                        Salvar rascunho
                      </button>
                      <button
                        className="primary"
                        disabled={!executable.length}
                        onClick={() => {
                          reset()
                          if (online(props.api)) showWizard({groups:catalogGroups(executable),step:0,picks:new Map()})
                          else void m.run()
                        }}
                      >
                        {online(props.api)?'Identificar e importar':'Importar'} {num(executable.length)}
                        <ChevronRight />
                      </button>
                    </>
                  ) : (
                    <button className="primary" onClick={props.close}>
                      Fechar
                    </button>
                  )}
                </>
              )}
            </footer>
          </>
        )}
        {m.error && (
          <div role="alert">
            <AlertCircle />
            {m.error}
          </div>
        )}
      </div>
    </Modal>
  )
}
