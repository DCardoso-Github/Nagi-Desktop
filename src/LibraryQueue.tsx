import { useMemo, useState, useEffect } from 'react'
import { FolderPlus, Pause, Play, RefreshCw, Trash2, Cpu, ChevronDown, ListChecks } from 'lucide-react'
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
type Props={
  api:Services
  state?:QueueStatus
  reload:()=>Promise<void>
  hardware:()=>void
  acceleration:string
  device?:string
  busy:boolean
  open:(id:string)=>void
}
export function LibraryQueue({api,state,reload,hardware,acceleration,device,busy,open:showWork}:Props) {
  const [expanded,toggle]=useState(true)
  const [pending,lock]=useState(false)
  async function change(op: string, params: object = {}) {
    if(pending)return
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
        toggle(true)
      }
      if (op === 'resolve') {
        await call('resolveExample', params)
        await api.refresh()
      } else if(op==='batch'){
        const count=await library<number>('batch',params)
        api.msg(!count?'A fila já mudou. Confira o estado atual.':
          count===1?'Uma tarefa atualizada.':count+' tarefas atualizadas.')
      } else if (op !== 'scan') await library(op, params)
      wake()
      await reload()
    } catch (e) {
      api.msg(notifyError(e))
    } finally {lock(false)}
  }
  const jobs = state?.jobs || []
  const origins = useMemo(()=>new Map(api.db.works.map(w=>[w.id,w.path])),[api.db.works])
  const known = useMemo(()=>new Set(
    api.db.cards
      .filter((c) => c.kind === 'term' && mastery(c) === 'Dominado')
      .map((c) => c.term + ' ' + c.reading),
  ),[api.db.cards])
  const issues=(state?.proposals.length||0)+(state?.problems.length||0)
  return (
    <section className="panel queue-panel" aria-label="Fila de processamento">
      <div className="queue-top">
        <button className="queue-heading" onClick={()=>toggle(!expanded)} aria-expanded={expanded}>
          <ListChecks/>Fila de processamento<ChevronDown/>
        </button>
        <button className="secondary" onClick={()=>change('watch')} disabled={pending}>
          <FolderPlus/>Monitorar pasta
        </button>
        <button className="secondary" disabled={pending||!state} onClick={()=>change('pause',{value:!state?.paused})}>
          {state?.paused?<Play/>:<Pause/>}
          {state?.paused?'Retomar fila':'Pausar fila'}
        </button>
      </div>
      <div className="queue-device">
        <span>{!state?'Consultando fila…':state.paused?(jobs.some(j=>j.state==='running')?'Pausando após a etapa atual':'Fila pausada'):
          expanded?'':jobs.filter(j=>j.state==='done').length+' de '+jobs.length+' tarefas concluídas'}
          {issues>0&&' · '+issues+' para conferir'}
        </span>
        <button className="textbtn" onClick={hardware} disabled={busy} title={device||'Configurar processamento local'}>
          <Cpu/>{acceleration}
        </button>
      </div>
      {expanded && state && (
        <div className="queue-body">
          <QueueList jobs={jobs} known={known} change={change} busy={pending} open={showWork}
            origins={origins} paused={state.paused}/>
          <div className="queue-folders">
            <div>
              <b>Pastas monitoradas · {state.folders.length}</b>
              <small>Verificação automática com a Nagi aberta. A pausa ocorre entre páginas ou etapas.</small>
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
          {issues>0&&<h3>Conferir arquivos e exemplos</h3>}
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
        </div>
      )}
    </section>
  )
}
type Passage = {
  work: string
  title: string
  kind: string
  position: number
  body: string
  line: number
  online: number
}
export function PassageSearch({
  api,
  seed = '',
  read,
}: {
  api: Services
  seed?: string
  read: (w: import('./core').Work) => void
}) {
  const [query, change] = useState(seed),
    [work, select] = useState(''),
    [matches, show] = useState<Passage[]>(),
    [busy, lock] = useState(false)
  const sources = api.db.works.filter((w) => w.path)
  async function find() {
    const term = query.trim()
    if (!term) return
    lock(true)
    try {
      const imported = await library<Passage[]>('find', { query: term, work })
      show(imported)
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      lock(false)
    }
  }
  useEffect(() => {
    if (seed) void find()
  }, [seed])
  return (
    <details open className="panel" style={{ padding: '14px 18px', marginTop: 10 }}>
      <summary>Buscar frases nas obras</summary>
      <form
        className="line filters"
        onSubmit={async (e) => {
          e.preventDefault()
          await find()
        }}
      >
        <input
          lang="ja"
          aria-label="Palavra ou trecho"
          placeholder="Palavra ou trecho em japonês"
          disabled={busy}
          value={query}
          onChange={(e) => {
            change(e.target.value)
            show(undefined)
          }}
        />
        <select
          disabled={busy}
          aria-label="Buscar em"
          value={work}
          onChange={(e) => {
            select(e.target.value)
            show(undefined)
          }}
        >
          <option value="">Todas as obras processadas</option>
          {sources.map((w) => (
            <option key={w.id} value={w.id}>
              {w.title}
            </option>
          ))}
        </select>
        <button className="primary" disabled={!query.trim() || busy}>
          Buscar frases
        </button>
      </form>
      {matches && (
        <div style={{ maxHeight: 320, overflow: 'auto' }}>
          <small>
            {matches.length > 100 ? 'Primeiros 100 resultados' : matches.length + ' resultado(s)'} ·
            Busca exata e local
          </small>
          {matches.slice(0, 100).map((m) => (
            <button
              key={m.work + '-' + m.line}
              disabled={!m.online}
              className="row widebtn"
              onClick={() => {
                const item = sources.find((w) => w.id === m.work)
                if (item) read({ ...item, position: m.position })
              }}
            >
              <div style={{ whiteSpace: 'normal', textAlign: 'left' }}>
                <small>
                  {m.title} ·{' '}
                  {['Vídeo', 'Escuta'].includes(m.kind)
                    ? time(m.position)
                    : (m.kind === 'Mangá' ? 'Página ' : 'Trecho ') + (m.line + 1)}
                  {!m.online ? ' · Desconectado' : ''}
                </small>
                <div lang="ja">
                  {m.body.split(query.trim()).map((part, i) => (
                    <span key={i}>
                      {i > 0 && <mark>{query.trim()}</mark>}
                      {part}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </details>
  )
}
