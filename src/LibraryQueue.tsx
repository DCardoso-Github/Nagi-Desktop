import { useMemo, useState, useEffect, useRef } from 'react'
import { FolderPlus, Pause, Play, RefreshCw, Trash2, Cpu, ListChecks } from 'lucide-react'
import { mountPassages, type PassageState, type Passage } from './passageDesk.js'
import { usePanelState } from './StageControls'
import { QueueList } from './QueueList'
import { open } from '@tauri-apps/plugin-dialog'
import { time, call, notifyError, mastery, type Cue } from './core'
import type { Services } from './ui'
import { library, wake, type Job } from './processing'
type Notice = { path: string; warning: string }
type Proposal = {
  example: string
  candidates: string
  title: string
  sentence: string
  pos: number
  reason: string
}
export type QueueStatus = {
  paused: boolean
  folders: Notice[]
  jobs: Job[]
  problems: Notice[]
  proposals: Proposal[]
}
type Props = {
  route?:object
  api: Services
  state?: QueueStatus
  reload: () => Promise<void>
  hardware: () => void
  acceleration: string
  device?: string
  busy: boolean
  open: (id: string) => void
}
export function LibraryQueue({
  route,
  api,
  state,
  reload,
  hardware,
  acceleration,
  device,
  busy,
  open: showWork,
}: Props) {
  const [folders, showFolders] = usePanelState(route,'folders',false)
  const [pending, lock] = useState(false)
  async function change(op: string, params: object = {}) {
    if (pending) return
    lock(true)
    try {
      if (op === 'watch') {
        const path = await open({
          directory: true,
          multiple: false,
          title: 'Monitorar mídia e subpastas',
        })
        if (!path) return
        params = { path }
        showFolders(true)
      }
      if (op === 'resolve') {
        await call('resolveExample', params)
        await api.refresh()
      } else if (op === 'batch') {
        const count = await library<number>('batch', params)
        api.msg(
          !count
            ? 'A fila já mudou. Confira o estado atual.'
            : count === 1
              ? 'Uma tarefa atualizada.'
              : count + ' tarefas atualizadas.',
        )
      } else if (op !== 'scan') await library(op, params)
      wake()
      await reload()
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      lock(false)
    }
  }
  const jobs = state?.jobs || []
  const origins = useMemo(() => new Map(api.db.works.map((w) => [w.id, w.path])), [api.db.works])
  const known = useMemo(
    () =>
      new Set(
        api.db.cards
          .filter((c) => c.kind === 'term' && mastery(c) === 'Dominado')
          .map((c) => c.term + ' ' + c.reading),
      ),
    [api.db.cards],
  )
  const issues = (state?.proposals.length || 0) + (state?.problems.length || 0)
  return (
    <section className="panel queue-panel" aria-label="Fila de processamento">
      <div className="queue-top">
        <div className="queue-views" role="group" aria-label="Exibição da fila">
        <button className="queue-heading" onClick={() => showFolders(false)} aria-pressed={!folders}>
          <ListChecks/> Processamento
        </button>
        <button className="queue-heading" onClick={() => showFolders(true)} aria-pressed={folders}>
          <FolderPlus/> Pastas e pendências {issues>0?'· '+issues:''}
        </button>
        </div>
        <button className="textbtn" onClick={hardware} disabled={busy} title={device || 'Configurar processamento local'}><Cpu/>{acceleration}</button>
        <button className="secondary" onClick={() => change('watch')} disabled={pending}>
          <FolderPlus />
          Monitorar pasta
        </button>
        <button
          className="secondary"
          disabled={pending || !state}
          onClick={() => change('pause', { value: !state?.paused })}
        >
          {state?.paused ? <Play /> : <Pause />}
          {state?.paused ? 'Retomar fila' : 'Pausar fila'}
        </button>
      </div>
      <div className="queue-device" role="status">
        <span>
          {!state
            ? 'Consultando fila…'
            : state.paused
              ? jobs.some((j) => j.state === 'running')
                ? 'Pausando após a etapa atual'
                : 'Fila pausada'
              : ''}
          {issues > 0 && (state?.paused?' · ':'') + issues + ' para conferir'}
        </span>
      </div>
      {state && (
        <div className="queue-body">
          {!folders ? <QueueList route={route}
            jobs={jobs}
            known={known}
            change={change}
            busy={pending}
            open={showWork}
            origins={origins}
            paused={state.paused}
          /> : <div className="ops-watch">
          <div className="queue-folders">
            <div>
              <b>Pastas monitoradas · {state.folders.length}</b>
              <small>
                Verificação automática com a Nagi aberta. A pausa ocorre entre páginas ou etapas.
              </small>
            </div>
            <button className="textbtn" onClick={() => change('scan')}>
              <RefreshCw />
              Verificar agora
            </button>
          </div>
          {state.folders.map((f) => (
            <div className="line" key={f.path}>
              <div className="grow" style={{ overflowWrap: 'anywhere' }}>
                {f.path}
                {f.warning && <small>Indisponível · {f.warning}</small>}
              </div>
              <button
                className="icon"
                title="Parar de monitorar e manter as obras"
                onClick={() => change('forget', f)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {issues > 0 && <h3>Conferir arquivos e exemplos</h3>}
          {state.problems.map((f) => (
            <div key={f.path} style={{ overflowWrap: 'anywhere' }}>
              <b>{f.warning || 'Aguardando a cópia estabilizar'}</b>
              <small>{f.path}</small>
              {f.warning.startsWith('O conteúdo') && (
                <button className="secondary" onClick={() => change('confirm', f)}>
                  Confirmar nova versão da mesma parte
                </button>
              )}
              {f.warning.startsWith('Mais de uma') &&
                jobs
                  .filter((j) => !j.online)
                  .map((j) => (
                    <button
                      className="secondary"
                      key={j.work}
                      onClick={() => change('confirm', { ...f, work: j.work })}
                    >
                      Vincular a {j.title}
                    </button>
                  ))}
            </div>
          ))}
          {state.proposals.map((x) => (
            <div key={x.example}>
              <b>
                {x.title} · {x.reason}
              </b>
              <p>
                {time(x.pos)} · {x.sentence}
              </p>
              {(JSON.parse(x.candidates) as Cue[]).map((v, index) => (
                <button
                  className="secondary"
                  key={index}
                  onClick={() => change('resolve', { ...x, index })}
                >
                  Usar {time(v.s)} · {v.body}
                </button>
              ))}
              <button className="textbtn" onClick={() => change('resolve', x)}>
                Manter e proteger este exemplo
              </button>
            </div>
          ))}
          </div>}
        </div>
      )}
    </section>
  )
}
export function PassageSearch({
  api,
  state,
  read,
}: {
  api: Services
  state: PassageState
  read: (w: import('./core').Work) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const action = useRef(read)
  action.current = read
  const { works, settings } = api.db
  useEffect(
    () =>
      mountPassages(ref.current!, {
        works: works.filter((w) => !w.archived && w.kind !== 'Estudo'),
        settings,
        state,
        index: async () =>
          (await library<{ work: string }[]>('passageIndex', {})).map((row) => row.work),
        load: (query, ids, offset, limit) => library<Passage[]>('find', { query, ids, offset, limit }),
        open: (w, jumpTo) => action.current({ ...w, jumpTo }),
      }),
    [works, settings, state],
  )
  return <div className="ng-passage-host" ref={ref} />
}
