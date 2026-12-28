import { useMemo, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  CircleStop,
  Clock3,
  ListChecks,
  RefreshCw,
  Search,
  Activity,
  Unplug,
  X,
  Copy,
  ChevronDown,
} from 'lucide-react'
import { coverage, groupOf, jobFacts, queueView, type QueueFilter } from './queueModel'
import type { Job } from './processing'
import './queue.css'

const filters = [
  ['all', 'Todas', ListChecks],
  ['running', 'Em curso', Activity],
  ['queued', 'Na fila', Clock3],
  ['attention', 'Atenção', CircleAlert],
  ['done', 'Prontas', CheckCircle2],
] as const
const chunk = 40

type Props = {
  jobs: Job[]
  paused: boolean
  origins: Map<string, string>
  known: Set<string>
  busy: boolean
  change: (op: string, params: object) => void
  open?: (id: string) => void
}

function Vocabulary({ report, known }: { report: string; known: Set<string> }) {
  const stats = useMemo(() => coverage(report, known), [report, known])
  if (!stats) return null
  return (
    <small className="queue-coverage">
      JLPT · {stats.words}/{stats.terms} termos dominados · {stats.hits}/{stats.tokens} ocorrências
      conhecidas
      {' · '}
      {stats.grammar} construções possíveis · {stats.kanji} kanji distintos
    </small>
  )
}

export function QueueList({ jobs, known, busy, change, open, origins, paused }: Props) {
  const [expanded, expand] = useState('')
  const [notice, inform] = useState('')
  const [filter, pick] = useState<QueueFilter>('all')
  const [query, set] = useState('')
  const [limit, show] = useState(chunk)
  const ordered = useMemo(()=>{
    const rank={running:0,attention:1,queued:2,done:3}
    return [...jobs].sort((a,b)=>rank[groupOf(a)]-rank[groupOf(b)])
  },[jobs])
  const { counts, total, visible, failures } = useMemo(
    () => queueView(ordered, filter, query, limit),
    [ordered, filter, query, limit],
  )
  const ready=visible.filter(j=>groupOf(j)==='done')
  const focus=ordered.find(j=>groupOf(j)!=='done')
  const completed=ordered.filter(j=>groupOf(j)==='done').length
  function renderJob(j:Job){
          const group = groupOf(j)
          const Icon = !j.online
            ? Unplug
            : group === 'attention'
              ? CircleAlert
              : group === 'done'
                ? CheckCircle2
                : group === 'running'
                  ? Activity
                  : Clock3
          const facts = jobFacts(j, paused)
          const status = facts.state
          const text = !j.online
            ? 'Reconecte o arquivo e verifique a pasta.'
            : j.detail || 'Preparação local'
          const active = j.state === 'running' || j.state === 'queued'
          return (
            <div key={j.work} role="listitem" className="queue-item" data-group={group}>
              <span className="queue-status">
                <Icon />
                {status}
              </span>
              <div className="queue-summary">
                {open ? (
                  <button className="queue-title" onClick={() => open(j.work)}>
                    {j.title}
                    <ArrowUpRight />
                  </button>
                ) : (
                  <b>{j.title}</b>
                )}
                <small>
                  {j.kind} · {text}
                  {j.total > 0 && active ? ' · ' + facts.units : ''}
                </small>
                {group==='attention'&&!!j.online&&<small className="task-next">{facts.next}</small>}
                {j.online > 0 && j.state === 'running' && (
                  <progress
                    aria-label={'Avanço de ' + j.title}
                    max={j.total || 1}
                    value={j.total ? j.done : undefined}
                  />
                )}
                {j.state === 'done' && <Vocabulary known={known} report={j.report} />}
              </div>
              <div className="queue-actions">
                <button
                  className="icon"
                  aria-expanded={expanded === j.work}
                  title="Detalhes do processamento"
                  aria-label={'Detalhes do processamento de ' + j.title}
                  onClick={() => {
                    inform('')
                    expand(expanded === j.work ? '' : j.work)
                  }}
                >
                  <ChevronDown />
                </button>
                {j.online > 0 && j.state === 'queued' && (
                  <button
                    className="icon"
                    disabled={busy}
                    title="Priorizar"
                    aria-label={'Priorizar ' + j.title}
                    onClick={() => change('priority', { work: j.work })}
                  >
                    <ArrowUp />
                  </button>
                )}
                {active ? (
                  <button
                    className="icon"
                    disabled={busy}
                    title="Interromper processamento"
                    aria-label={'Interromper ' + j.title}
                    onClick={() => change('batch', { action: 'cancel', ids: [j.work] })}
                  >
                    <CircleStop />
                  </button>
                ) : (
                  <button
                    className="icon"
                    disabled={busy || !j.online}
                    title={j.online ? 'Reprocessar' : 'Arquivo desconectado'}
                    aria-label={'Reprocessar ' + j.title}
                    onClick={() => change('batch', { action: 'retry', ids: [j.work] })}
                  >
                    <RefreshCw />
                  </button>
                )}
              </div>
              {expanded === j.work && (
                <div className="queue-receipt">
                  <dl>
                    <div>
                      <dt>Origem</dt>
                      <dd>{origins.get(j.work)?.split(/[\\/]/).pop() || 'Sem arquivo'}</dd>
                    </div>
                    <div>
                      <dt>Motor registrado</dt>
                      <dd>{facts.engine}</dd>
                    </div>
                    <div>
                      <dt>Processamento</dt>
                      <dd>{facts.units}</dd>
                    </div>
                  </dl>
                  <div className="prep-state" aria-label="Preparo da parte">
                    <small data-ready={!!j.online}>{j.online?'Disponível para abrir':'Reconectar arquivo'}</small>
                    <small data-ready={!!(j.indexed||j.availableText)}>{j.indexed||j.availableText?'Texto para consulta':'Aguardando texto'}</small>
                    <small data-ready={!!j.indexed}>{j.indexed?'Busca disponível':j.state==='error'?'Falha no índice':'Busca depende do índice'}</small>
                    {j.kind!=='Novel'&&<small data-ready={!!j.online}>{j.online?'Recorte local':'Recorte depende do arquivo'}</small>}
                    {!!j.pageCount&&<small>{j.pageCount} páginas salvas</small>}
                  </div>
                  <p>{facts.next}</p>
                  <div className="line wrap">
                    <button
                      className="secondary"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(facts.diagnostic)
                          inform('Diagnóstico copiado.')
                        } catch {
                          inform('Não foi possível copiar. Selecione o texto abaixo.')
                        }
                      }}
                    >
                      <Copy />
                      Copiar diagnóstico
                    </button>
                    <small role="status">{notice || 'Sem títulos, caminhos ou trechos da obra.'}</small>
                  </div>
                  {notice.startsWith('Não') && <pre>{facts.diagnostic}</pre>}
                </div>
              )}
            </div>
          )
  }
  function reset() {
    set('')
    pick('all')
    show(chunk)
  }
  return (
    <div className="queue-board">
      <section className="task-focus">
        <div>
          <small>{paused?'Fila pausada':focus?jobFacts(focus,paused).state:'Processamento local'}</small>
          <h2>{focus?.title || (completed?'Tudo pronto':'Prepare sua biblioteca')}</h2>
          <span>{focus ? focus.total>0 && focus.state==='running' ? jobFacts(focus,paused).units :
            jobFacts(focus,paused).next : completed?'Os resultados estão disponíveis nas obras.':'Importe uma obra ou escolha uma pasta para acompanhar.'}</span>
        </div>
        <div className="task-meter">
          <b>{completed} / {jobs.length}</b><span>concluídas</span>
          <progress max={jobs.length||1} value={completed} aria-label="Tarefas concluídas"/>
        </div>
      </section>
      <div className="queue-stats" role="group" aria-label="Filtrar processamento">
        {filters.map(([key, label, Icon]) => (
          <button
            key={key}
            data-group={key}
            aria-pressed={key === filter}
            onClick={() => {
              pick(key)
              show(chunk)
            }}
          >
            <Icon />
            <span>{label}</span>
            <strong>{counts[key]}</strong>
          </button>
        ))}
      </div>
      <div className="queue-tools">
        <div className="queue-query">
          <Search />
          <input
            type="text"
            aria-label="Buscar na fila"
            placeholder="Buscar obra, formato ou etapa"
            value={query}
            onChange={(e) => {
              set(e.target.value)
              show(chunk)
            }}
          />
          {query && (
            <button
              className="icon"
              aria-label="Limpar busca"
              onClick={() => {
                set('')
                show(chunk)
              }}
            >
              <X />
            </button>
          )}
        </div>
        {failures.length > 0 && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => change('batch', { action: 'missing', ids: failures })}
          >
            <RefreshCw />
            Repetir falhas visíveis ({failures.length})
          </button>
        )}
      </div>
      <div className="queue-items" role="list" aria-label="Tarefas de processamento">
        {visible.filter(j=>groupOf(j)!=='done').map(renderJob)}
        {ready.length>0 && (filter==='all'&&!query ?
          <details className="task-completed">
            <summary>Concluídas · {counts.done}</summary>
            {ready.map(renderJob)}
          </details> : ready.map(renderJob))}
      </div>
      {!total && (
        <div className="queue-empty">
          <ListChecks />
          <b>{jobs.length ? 'Nenhuma tarefa com esses filtros' : 'A fila está vazia'}</b>
          {jobs.length ? (
            <button className="textbtn" onClick={reset}>
              Limpar filtros
            </button>
          ) : (
            <small>Adicione uma obra ou monitore uma pasta para começar.</small>
          )}
        </div>
      )}
      {visible.length < total && (
        <button className="textbtn" onClick={() => show(limit + chunk)}>
          Mostrar mais · {visible.length} de {total}
        </button>
      )}
    </div>
  )
}
