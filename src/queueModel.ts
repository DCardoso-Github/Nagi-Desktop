import type { Job } from './processing'
import { normalized } from './readerContext'

export const jobLabels: Record<string, string> = {
  running: 'Processando',
  queued: 'Na fila',
  waiting: 'Pendente',
  cancelled: 'Interrompido',
  done: 'Pronto',
  error: 'Falha',
}
export type QueueFilter = 'all' | 'running' | 'queued' | 'attention' | 'done'

// Build a shareable receipt from a closed list of fields. A path or a phrase
// from the user's book can occur anywhere in the worker's detail / report.
export function jobFacts(job: Job, paused: boolean) {
  const running = job.state === 'running'
  const waiting = job.state === 'queued'
  const state = !job.online
    ? 'Desconectado'
    : paused && running
      ? 'Pausando'
      : paused && waiting
        ? 'Em pausa'
        : jobLabels[job.state] || 'Indisponível'
  const kind = ['Mangá', 'Novel', 'Escuta', 'Vídeo'].includes(job.kind) ? job.kind : 'Mídia'
  const step = kind === 'Mangá' ? 'páginas' : 'trechos'
  const units = job.total > 0 ? job.done + ' de ' + job.total + ' ' + step : 'Sem total informado'
  const engines = [
    'CUDA',
    'CPU',
    'DirectML',
    'Tesseract.js',
    'SubThx',
    'Kitsune',
    'Kanaria',
    'Mokuro',
  ].filter((name) => new RegExp('\\b' + name.replace('.', '\\.') + '\\b', 'i').test(job.detail))
  const engine = engines.join(' · ') || 'Sem registro'
  const fallback = kind === 'Mangá' && /modelos locais de mangá|Tesseract|manga-ocr/i.test(job.detail)
  const next = !job.online
    ? 'Reconecte o arquivo na Biblioteca.'
    : paused && running
      ? 'A pausa será aplicada ao concluir a etapa em curso.'
      : paused && waiting
        ? 'Retome a fila para continuar.'
        : running
          ? 'Acompanhe o progresso ou pause a fila.'
          : waiting
            ? 'Priorize esta obra para processá-la antes das demais.'
            : fallback
              ? 'Confira o OCR de mangá em Ajustes → Componentes. Você pode ler as imagens enquanto isso.'
              : job.state === 'done'
                ? 'Abra a obra para conferir o resultado.'
                : job.state === 'cancelled'
                  ? 'Reprocesse para continuar com as páginas e correções salvas.'
                  : job.state === 'waiting'
                    ? 'Confira a origem e os componentes em Ferramentas.'
                    : 'Confira a causa da falha e repita a tarefa.'
  const diagnostic = [
    'Nagi · ' + kind + ' · ' + state,
    'Revisão da tarefa ' + job.revision,
    units,
    'Motor · ' + engine,
    next,
  ].join('\n')
  return { state, units, engine, next, diagnostic }
}

export function groupOf(job: Job): Exclude<QueueFilter, 'all'> {
  if (!job.online) return 'attention'
  switch (job.state) {
    case 'running':
    case 'queued':
    case 'done':
      return job.state
    default:
      return 'attention'
  }
}

export function queueView(jobs: Job[], filter: QueueFilter, search: string, limit: number) {
  const counts = { all: 0, running: 0, queued: 0, attention: 0, done: 0 }
  const query = normalized(search)
  const visible: Job[] = []
  const failures: string[] = []
  let total = 0
  for (const j of jobs) {
    if (query && !normalized([j.title, j.kind, j.detail].join(' ')).includes(query)) continue
    const group = groupOf(j)
    counts.all++
    counts[group]++
    if (filter !== 'all' && group !== filter) continue
    total++
    if (visible.length >= limit) continue
    visible.push(j)
    if (j.online && j.state === 'error') failures.push(j.work)
  }
  return { counts, total, visible, failures }
}

type Report = {
  words?: [string, string | null, number][]
  terms: number
  tokens: number
  grammar: number
  kanji: number
}
export function coverage(report: string, known: Set<string>) {
  if (!report) return
  try {
    const r = JSON.parse(report) as Report
    if (!Array.isArray(r?.words) || ![r.terms, r.tokens, r.grammar, r.kanji].every(Number.isFinite))
      return
    let words = 0,
      hits = 0
    for (const [term, reading, n] of r.words) {
      if (!reading || !known.has(term + ' ' + reading)) continue
      words++
      hits += n
    }
    return { words, hits, terms: r.terms, tokens: r.tokens, grammar: r.grammar, kanji: r.kanji }
  } catch {
    // An unreadable report from an older profile must not hide other jobs.
    return
  }
}
