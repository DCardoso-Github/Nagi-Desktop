import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { pager, rangeFor } from './catalogGrid.js'
import { Play, Star, ChevronRight, Headphones, BookOpen } from 'lucide-react'
import { meta } from './Catalog'
import { Artwork } from './Artwork'
import { type Work, call, url, num, time, notifyError } from './core'
import { libraryTitle, localInfo } from './identity'
import { partOf } from './series'
import { decision, plannedTitle } from './partPlan'
const labels: Record<string, string> = {
  FINISHED: 'Concluída',
  RELEASING: 'Em lançamento',
  NOT_YET_RELEASED: 'A estrear',
  CANCELLED: 'Cancelada',
  HIATUS: 'Em pausa',
  WINTER: 'Inverno',
  SPRING: 'Primavera',
  SUMMER: 'Verão',
  FALL: 'Outono',
  NOVEL: 'Novel',
  MOVIE: 'Filme',
  MANGA: 'Mangá',
}
export function workAuthor(m: ReturnType<typeof meta>, local: ReturnType<typeof localInfo>) {
  return m.staff?.find((x) => /Original|Story|Author|Director/i.test(x.role))?.node?.name?.full ||
    local?.author || ('author' in m && typeof m.author === 'string' ? m.author : undefined)
}
export function WorkInfo({ work, count, seconds }: { work: Work; count: number; seconds: number }) {
  const m = meta(work),
    local = localInfo(work)
  const [full, toggle] = useState(false)
  const author = workAuthor(m,local)
  const about = m.synopsis
    ?.replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replaceAll('&amp;', '&')
    .replaceAll('&#039;', "'")
    .replaceAll('&quot;', '"')
    .trim()
  const video = ['Vídeo', 'Série', 'Anime', 'Filme'].includes(work.kind)
  const info = [
    ['Formato', m.format ? labels[m.format] || m.format : m.kind || work.kind],
    ['Ano', [m.season && labels[m.season], m.year || local?.year].filter(Boolean).join(' ')],
    ['Publicação', m.status && labels[m.status]],
    ['Criação', author],
    ['Estúdio', m.studios?.map((x) => x.name).join(', ')],
    [video ? 'Episódios' : 'Volumes', m.total || work.total],
    ['Capítulos', m.chapters || work.chapterCount],
    ['Duração', m.duration && m.duration + ' min'],
    ['Léxico', m.words && num(m.words) + ' termos'],
    ['Na coleção', count + ' ' + (count === 1 ? 'item' : 'itens')],
    ['Imersão', seconds ? time(seconds) : ''],
    ['Catálogo', [m.provider, m.mal && 'MAL #' + m.mal].filter(Boolean).join(' · ')],
    ['Minha nota', work.rating && work.rating + '/10'],
  ].filter(([, v]) => v)
  return (
    <>
      <div className="genres">
        {m.score ? (
          <b>
            <Star fill="currentColor" />
            {m.score.toFixed(1)} / 10
          </b>
        ) : null}
        {m.genres?.map((g) => (
          <span key={g}>{g}</span>
        ))}
      </div>
      {about && (
        <div className="synopsis">
          <p className={full ? '' : 'short'}>{about}</p>
          {(about.length > 140 || about.includes('\n')) && (
            <button className="textbtn" onClick={() => toggle(!full)} aria-expanded={full}>
              {full ? 'Recolher' : 'Sinopse completa'}
            </button>
          )}
        </div>
      )}
      <dl className="work-facts">
        {info.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}
type Entry = { title: string; line?: number; start?: number }
function ChapterShelf({chapters, work, isBook, stage}: {
  chapters: Entry[]
  work: Work
  isBook: boolean
  stage: (work: Work) => void
}) {
  const current = chapters.findLastIndex(c => (c.line ?? c.start ?? Infinity) <= work.position)
  const perPage = 12
  const currentPage = Math.max(0, Math.floor(current / perPage))
  const [page, setPage] = useState(currentPage)
  const range = rangeFor(chapters.length, page, perPage)
  const bar = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLElement>(null)
  function showPage(n: number) {
    setPage(n)
    requestAnimationFrame(() => {
      const target = grid.current?.querySelector<HTMLButtonElement>('[aria-current=true]') ??
        grid.current?.querySelector('button')
      target?.focus({preventScroll:true})
      target?.scrollIntoView({block:'nearest'})
    })
  }
  useLayoutEffect(() => {
    if (bar.current) pager(bar.current, range, showPage)
  }, [range.page, range.pages])
  return (
    <>
      <div className="ep-heading part-heading chapter-heading">
        <h3>{isBook ? 'Sumário' : 'Faixas do audiobook'}</h3>
        <span>{chapters.length} {chapters.length === 1 ? 'capítulo' : 'capítulos'}</span>
        {current >= 0 && range.page !== currentPage && (
          <button className="secondary" onClick={() => showPage(currentPage)}>Ir ao atual</button>
        )}
        <div className="ng-pagination" ref={bar}/>
      </div>
      <section className="chapter-grid work-chapters" ref={grid}>
        {chapters.slice(range.start,range.end).map((c, offset) => {
          const i = range.start + offset
          return (
            <button key={i} aria-current={i === current ? 'true' : undefined}
              onClick={() => stage({ ...work, jumpTo: c.line ?? c.start })} title={c.title}>
              <span>{String(i + 1).padStart(2, '0')}</span>
              <b>{c.title || 'Capítulo ' + (i + 1)}</b>
              <small>{i === current && 'Atual · '}{c.start != null ? time(c.start) : 'Trecho ' + ((c.line ?? 0) + 1)}</small>
              {isBook ? <BookOpen /> : <Headphones />}
            </button>
          )
        })}
      </section>
    </>
  )
}
export function PartCards({
  items,
  emptyContents,
  work,
  stage,
  choose,
}: {
  items: Work[]
  emptyContents?: React.ReactNode
  work: Work
  stage: (w: Work) => void
  choose: (w: Work) => void
}) {
  const [chapters, set] = useState<Entry[]>([])
  const [error, fail] = useState('')
  const isBook = work.kind === 'Novel' && /\.epub$/i.test(work.path)
  const isAudio = work.kind === 'Escuta' && !!work.chapterCount
  const audioCount = items.filter(item => item.kind === 'Escuta').length
  const heading = audioCount === items.length
    ? 'Áudio'
    : audioCount ? 'Livro e áudio'
    : work.kind === 'Novel' || work.kind === 'Mangá' ? 'Volumes' : 'Partes'
  useEffect(() => {
    let active = true
    set([])
    fail('')
    async function load() {
      if (isBook) {
        const { path } = await call<{ path: string }>('openWork', { id: work.id })
        const res = await fetch(url(path))
        if (!res.ok) throw Error('Não foi possível abrir o sumário.')
        const data = await res.arrayBuffer()
        const book = await import('./book')
        if (active) set(book.epub(new Uint8Array(data)).chapters)
      } else if (isAudio) {
        const { chapters } = await call<{ chapters: Entry[] }>('annotations', { work: work.id })
        if (active) set(chapters)
      }
    }
    load().catch((e) => {
      if (active) fail(notifyError(e))
    })
    return () => {
      active = false
    }
  }, [work.id])
  return (
    <>
      {emptyContents && !chapters.length && emptyContents}
      {!emptyContents && (
        <>
          <div className="ep-heading part-heading">
            <h3>{heading}</h3>
            <span>{items.length} na coleção</span>
          </div>
          <section className="parts-grid work-editions">
            {items.map((x) => {
              const part = partOf(x)
              const available = !!x.path
              const info = localInfo(x)
              const reviewed = decision(x)
              const displayTitle = reviewed ? plannedTitle(reviewed,x.kind) : info && x.metadata ? libraryTitle(info, meta(x)) : x.title
              const label =
                part.number != null
                  ? part.label
                  : x.kind === 'Escuta'
                    ? 'Audiobook'
                    : x.kind === 'Novel'
                      ? 'Livro'
                      : x.kind === 'Mangá'
                        ? 'Volume sem número'
                        : x.kind
              return (
                <article data-work-id={x.id} key={x.id} className={x.id === work.id ? 'current' : ''}>
                  <button title={displayTitle} onClick={() => (available ? stage(x) : choose(x))}>
                    <span className="part-art">
                      <Artwork work={x} />
                      {available && <Play fill="currentColor" />}
                    </span>
                    <strong>{label}</strong>
                    <span>{reviewed?.title || displayTitle}</span>
                    {x.edition && <small>{x.edition}</small>}
                    <small>{x.progress || x.status}</small>
                  </button>
                  {items.length > 1 && (
                    <button aria-pressed={x.id === work.id} onClick={() => choose(x)} className="part-open">
                      {x.id === work.id ? 'Selecionado' : 'Ver detalhes'}
                      <ChevronRight />
                    </button>
                  )}
                </article>
              )
            })}
          </section>
        </>
      )}
      {error && <p className="error">{error}</p>}
      {chapters.length > 0 && (
        <ChapterShelf chapters={chapters} work={work} isBook={isBook} stage={stage}/>
      )}
    </>
  )
}
