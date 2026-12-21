import { useState, useEffect } from 'react'
import { FolderPlus, Pause, Play, RefreshCw, Trash2, ArrowUp } from 'lucide-react'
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
type Status = {
  paused: boolean
  folders: Notice[]
  jobs: Job[]
  problems: Notice[]
  proposals: Proposal[]
}
const name: Record<string, string> = {
  running: 'Processando',
  done: 'Concluído',
  queued: 'Na fila',
  error: 'Falha',
  waiting: 'Pendente',
  cancelled: 'Interrompido',
}
export function LibraryQueue({ api }: { api: Services }) {
  const [state, set] = useState<Status>(),
    [expanded, toggle] = useState(true)
  const reload = () =>
    library<Status>('status')
      .then(set)
      .catch((e) => api.msg(notifyError(e)))
  useEffect(() => {
    void reload()
    const timer = setInterval(reload, expanded ? 1800 : 5000)
    window.addEventListener('nagi-jobs', reload)
    return () => {
      clearInterval(timer)
      window.removeEventListener('nagi-jobs', reload)
    }
  }, [expanded])
  async function change(op: string, params: object = {}) {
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
      } else if (op !== 'scan') await library(op, params)
      wake()
      await reload()
    } catch (e) {
      api.msg(notifyError(e))
    }
  }
  const jobs = state?.jobs || []
  const known = new Set(
    api.db.cards
      .filter((c) => c.kind === 'term' && mastery(c) === 'Dominado')
      .map((c) => c.term + ' ' + c.reading),
  )
  const issues =
    (state?.proposals.length || 0) +
    (state?.problems.filter((x) => x.warning).length || 0) +
    jobs.filter((j) => ['error', 'waiting'].includes(j.state)).length
  return (
    <section className="panel" style={{ marginTop: 18 }}>
      <div className="row">
        <button className="textbtn grow" onClick={() => toggle(!expanded)} aria-expanded={expanded}>
          Fila de processamento · {jobs.filter((j) => j.state === 'done').length}/{jobs.length}
          {state?.paused ? ' · Pausada' : ''}
          {issues ? ' · ' + issues + ' pendências' : ''} {expanded ? '▴' : '▾'}
        </button>
        <button className="secondary" onClick={() => change('watch')}>
          <FolderPlus />
          Monitorar pasta
        </button>
        <button className="secondary" onClick={() => change('pause', { value: !state?.paused })}>
          {state?.paused ? <Play /> : <Pause />}
          {state?.paused ? 'Retomar' : 'Pausar'}
        </button>
      </div>
      {expanded && state && (
        <div className="stack" style={{ padding: '0 18px 15px' }}>
          <div className="line spread">
            <small>
              Verificação automática enquanto o Nagi estiver aberto. A pausa vale a partir da próxima
              página ou etapa.
            </small>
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
          <div style={{ maxHeight: 340, overflow: 'auto' }}>
            {jobs.map((j) => {
              const r = JSON.parse(j.report) as {
                words?: [string, string | null, number][]
                terms: number
                tokens: number
                grammar: number
                kanji: number
              }
              const hits = r.words?.filter(([t, l]) => l && known.has(t + ' ' + l)) || []
              return (
                <div className="row" key={j.work}>
                  <div className="grow">
                    <b>{j.title}</b>
                    <small>
                      {!j.online ? 'Arquivo desconectado' : name[j.state]} ·{' '}
                      {j.detail || (j.total ? j.done + ' / ' + j.total : 'Preparação local')}
                    </small>
                    {j.state === 'running' && (
                      <progress max={j.total || 1} value={j.total ? j.done : undefined} />
                    )}
                    {j.state === 'done' && r.words && (
                      <small>
                        JLPT · {hits.length}/{r.terms} termos dominados ·{' '}
                        {hits.reduce((n, x) => n + x[2], 0)}/{r.tokens} ocorrências conhecidas ·{' '}
                        {r.grammar} construções possíveis · {r.kanji} kanji distintos
                      </small>
                    )}
                  </div>
                  {j.state === 'queued' && (
                    <button
                      className="icon"
                      title="Priorizar"
                      onClick={() => change('priority', { work: j.work })}
                    >
                      <ArrowUp />
                    </button>
                  )}
                  {j.state !== 'running' && j.state !== 'queued' && (
                    <button
                      className="icon"
                      title="Reprocessar"
                      onClick={() => change('retry', { work: j.work })}
                    >
                      <RefreshCw />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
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
