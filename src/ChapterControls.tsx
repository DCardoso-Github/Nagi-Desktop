import { useEffect, useMemo, useReducer, useState } from 'react'
import { ChevronDown, Clapperboard, ScanLine, SkipForward } from 'lucide-react'
import { call, time, type Data, type Work } from './core'
import { partOf } from './series'
import { meta } from './Catalog'
import { activeChapter, chapterName, createChapterIndex, type Job } from './episodeChapters.js'
import './episodeChapters.css'

const index = createChapterIndex((action, args) => call(action, args), localStorage)
const available = (w: Work) => w.kind === 'Vídeo' && !!w.path && w.fileOnline !== 0
const enabled = (db: Data) => !db.settings.some((s) => s.key === 'identifyOnline' && s.value === 'no')
function job(w: Work, online: boolean): Job {
  let info: ReturnType<typeof meta> = {}
  try {
    info = meta(w)
  } catch {
    /* A damaged catalog entry must not block opening a video. */
  }
  return {
    id: w.id,
    file: JSON.stringify([w.path, w.fileRevision]),
    online,
    mal: info.mal,
    anilist: Number((info.alias || info.key || '').match(/^anilist:(\d+)$/)?.[1]) || undefined,
    episode: partOf(w).number,
  }
}

export function observeVideos(db: Data) {
  const online = enabled(db)
  index.observe(db.works.filter(available).map((w) => job(w, online)))
}

export function useReport(w: Work, db: Data, playing = false) {
  const online = enabled(db)
  const task = useMemo(() => job(w, online), [w, online])
  useEffect(() => {
    if (playing && available(w) && !index.read(task)) void index.analyze(task)
  }, [task, playing, w])
  const [version, refresh] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    const unsubscribe = index.subscribe(refresh)
    window.addEventListener('storage', refresh)
    return () => {
      unsubscribe()
      window.removeEventListener('storage', refresh)
    }
  }, [])
  return useMemo(() => index.read(task), [task, version])
}

export function SkipChapter({
  work,
  db,
  t,
  jump,
}: {
  work: Work
  db: Data
  t: number
  jump: (end: number) => void
}) {
  const report = useReport(work, db)
  const mark = activeChapter(report?.marks || [], t)
  if (!mark) return null
  return (
    <button
      type="button"
      className="episode-skip"
      onClick={(event) => {
        event.stopPropagation()
        jump(mark.end)
      }}
      title={'Ir para ' + time(mark.end)}
    >
      <SkipForward size={18} /> Pular {chapterName(mark.type).toLowerCase()}
    </button>
  )
}

export function ChapterActions({ work, items, db }: { work: Work; items: Work[]; db: Data }) {
  const report = useReport(work, db)
  const videos = items.filter(available)
  const [busy, setBusy] = useState(false)
  const [result, show] = useState('')
  if (!videos.length) return null
  const online = enabled(db)
  async function scan(rows: Work[]) {
    setBusy(true)
    let found = 0,
      issues = 0,
      done = 0
    try {
      for (const row of rows) {
        show('Analisando vídeo ' + ++done + ' de ' + rows.length + '…')
        const current = await index.analyze(job(row, online), true)
        if (current.marks.length) found++
        if (current.issue) issues++
      }
      show(
        rows.length === 1
          ? ''
          : found +
              ' de ' +
              rows.length +
              ' vídeos com marcações.' +
              (issues ? ' Análise incompleta em ' + issues + '.' : ''),
      )
    } finally {
      setBusy(false)
    }
  }
  const marks = report?.marks ?? []
  return (
    <details className="episode-chapters">
      <summary>
        <Clapperboard /> Capítulos do episódio
        {marks.map((m) => (
          <span key={m.type}>
            {chapterName(m.type)} · {time(m.start)} – {time(m.end)}
          </span>
        ))}
        <ChevronDown />
      </summary>
      <div className="episode-choices">
        <div>
          <p>
            {online
              ? 'Usa os capítulos do vídeo e consulta o AniSkip pela duração, pelo número do episódio e pelo ID da série. Se necessário, resolve o ID pelo AniList.'
              : 'Usa os capítulos do vídeo. As consultas online estão desativadas.'}
          </p>
          {report?.issue === 'file' ? (
            <small>Não foi possível ler o vídeo. Verifique o arquivo e tente novamente.</small>
          ) : report?.issue === 'network' ? (
            <small>Não foi possível consultar o AniSkip. As marcações disponíveis foram mantidas.</small>
          ) : report && !marks.length ? (
            <small>Nenhuma marcação compatível neste vídeo.</small>
          ) : null}
          {marks.map((m) => (
            <small key={m.type}>
              {chapterName(m.type)} · {m.source === 'file' ? 'No arquivo' : m.source === 'estimate' ? 'Estimativa local' : 'AniSkip'}
            </small>
          ))}
          {available(work) &&
            online &&
            marks.length < 2 &&
            (!(job(work, online).mal || job(work, online).anilist) || !partOf(work).number) && (
              <small>
                Para consultar o AniSkip, identifique a série e confira a numeração do episódio.
              </small>
            )}
          <div role="status">{result}</div>
        </div>
        {available(work) && (
          <button className="secondary" disabled={busy} onClick={() => scan([work])}>
            <ScanLine /> Analisar episódio
          </button>
        )}
        {(videos.length > 1 || !available(work)) && (
          <button className="secondary" disabled={busy} onClick={() => scan(videos)}>
            Analisar {videos.length} {videos.length === 1 ? 'vídeo' : 'vídeos'}
          </button>
        )}
      </div>
    </details>
  )
}
