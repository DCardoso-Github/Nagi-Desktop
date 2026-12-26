import { libraryTitle, identifyName, localInfo } from './identity'
import { DiscoverFeed, enabled, hub } from './DiscoverFeed'
import {showTitle} from './mediaHub.js'
import { useState } from 'react'
import { Search, Plus, BookOpen, Check, Globe2, Star, Clock3, LibraryBig } from 'lucide-react'
import { call, num, notifyError, statuses, time, seen, type Work, type Data } from './core'
import { type Services, iconOf } from './ui'
export const providers: Record<string, string> = {
  Jiten: 'Jiten',
  Anime: 'AniList · Anime',
  Mangá: 'AniList · Mangá e novel',
  'MAL Anime': 'MyAnimeList · Anime',
  'MAL Mangá': 'MyAnimeList · Mangá e novel',
  TMDB: 'TMDB · Cinema e séries',
  TVmaze: 'TVmaze · Séries',
  Livros: 'NDL · Livros',
}
type Result = {
  status?: string
  duration?: number
  studios?: { name: string }[]
  staff?: { role: string; node?: { name?: { full: string } } }[]
  season?: string
  format?: string
  genres?: string[]
  synopsis?: string
  score?: number
  chapters?: number
  english?: string

  provider: string
  key: string
  alias?: string
  title: string
  alt?: string
  kind: string
  year?: string
  cover?: string
  mal?: number
  words?: number
  difficulty?: number
  total?: number
}
export const meta = (w: Work): Partial<Result> => (w.metadata ? JSON.parse(w.metadata) : {})
export function sourceInfo(w: Work) {
  const m = meta(w)
  return [
    m.provider,
    m.format,
    m.score ? m.score.toFixed(1) + ' / 10' : null,
    m.year,
    m.mal ? 'MAL #' + m.mal : null,
    m.difficulty ? 'Jiten ' + m.difficulty : null,
    m.words ? num(m.words) + ' termos' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}
export function books(xml: string): Result[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error('Resposta inválida da biblioteca japonesa.')
  return [...doc.querySelectorAll('item')]
    .map((e) => {
      const get = (prop: string) => e.getElementsByTagNameNS('*', prop)[0]?.textContent?.trim() || ''
      return {
        key: 'ndl:' + (get('guid') || get('link') || get('identifier')),
        title: get('title'),
        alt: [get('creator'), get('publisher')].filter(Boolean).join(' · '),
        year: get('date').slice(0, 4),
        provider: 'NDL Search',
        kind: 'Novel',
      }
    })
    .filter((b) => b.key.length > 4 && b.title)
}
export function Explorer({ api, close, visit }: { visit:(w:Work)=>void; api: Services; close: () => void }) {
  const [q, query] = useState(''),
    [provider, pick] = useState('Anime'),
    [status, stage] = useState('Planejada')
  const [advanced,configure]=useState(false)
  const [list, results] = useState<Result[]>([]),
    [target, link] = useState(''),
    [busy, working] = useState(false),
    [notice, msg] = useState('')
  async function search() {
    if (!q.trim() || busy) return
    working(true)
    msg('')
    results([])
    try {
      const data = await call<Result[] | { xml: string }>('explore', { query: q, provider })
      const found = Array.isArray(data) ? data : books(data.xml)
      results(found)
      if (provider.startsWith('MAL') && found[0]?.provider === 'AniList')
        msg('Jikan indisponível. Mostrando fichas do AniList com referência ao MyAnimeList.')
      if (!found.length) msg('Nenhuma obra encontrada. Tente o título original ou outra fonte.')
    } catch (e) {
      msg(notifyError(e))
    } finally {
      working(false)
    }
  }
  async function add(item: Result) {
    working(true)
    try {
      const entry = api.db.works.find((w) => w.id === target)
      if (entry?.identity) {
        await call('identify', {
          op: 'save',
          work: entry.linkedBook || entry.id,
          local: JSON.parse(entry.identity),
          copyTitle: libraryTitle(JSON.parse(entry.identity), item),
          result: item,
          state: 'manual',
          suggestions: list,
        })
        await api.refresh()
        close()
        api.msg('Ficha vinculada à obra.')
        return
      }
      const response = await call<{ known: boolean }>('catalogAdd', {
        ...item,
        title: item.title || item.alt,
        copyTitle: entry ? libraryTitle(localInfo(entry) || identifyName(entry), item) : undefined,
        status,
        work: target,
      })
      await api.refresh()
      close()
      api.msg(
        response.known
          ? 'Ficha atualizada. O progresso foi mantido.'
          : target
            ? 'Ficha vinculada à obra.'
            : 'Obra adicionada à biblioteca.',
      )
    } catch (e) {
      msg(notifyError(e))
    } finally {
      working(false)
    }
  }
  return (
    <>
    {enabled(api)&&<section className="stream-search">
      <label>
        <select
          aria-label="Catálogo"
          disabled={busy}
          value={provider}
          onChange={(e) => {
            pick(e.target.value)
            results([])
            msg('')
          }}
        >
          {Object.entries(providers).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault()
          search()
        }}
      >
        <div className="search">
          <Search />
          <input
            maxLength={100}
            value={q}
            onChange={(e) => {query(e.target.value);if(!e.target.value){results([]);msg('')}}}
            placeholder={
              ['TVmaze','TMDB'].includes(provider) ? 'Título ou ID do IMDb' : provider === 'Livros' ? 'Título em japonês' : 'Título em japonês, inglês ou romaji'
            }
          />
        </div>
        <button disabled={busy || !q.trim()} className="primary">
          {busy ? 'Aguarde…' : 'Pesquisar'}
        </button>
      </form>
      <button className="textbtn" aria-expanded={advanced} onClick={()=>configure(!advanced)}>Vincular ficha {advanced?'▴':'▾'}</button>
      {advanced && <div className="two">
        <label>
          Destino
          <select value={target} onChange={(e) => link(e.target.value)}>
            <option value="">Nova obra</option>
            {api.db.works
              .filter((w) => !w.metadata || w.identification)
              .map((w) => (
                <option value={w.id} key={w.id}>
                  {w.title}
                </option>
              ))}
          </select>
        </label>
        <label>
          Estante
          <select disabled={!!target} value={status} onChange={(e) => stage(e.target.value)}>
            {statuses.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>}
      {advanced && <p className="hint">
        Fonte ·{' '}
        {provider === 'Livros'
          ? 'NDL Search, Biblioteca Nacional da Dieta do Japão'
          : provider === 'Jiten'
            ? 'Jiten · dificuldade e vocabulário'
            : provider === 'TMDB'
              ? 'TMDB · Título ou ID do IMDb. Configure em Ajustes → Identificação'
              : provider==='TVmaze' ? 'TVmaze · Séries por título ou ID do IMDb'
              : provider.startsWith('MAL')
                ? 'MyAnimeList via Jikan'
                : 'AniList · inclui o identificador MyAnimeList quando disponível'}
        . A busca envia o título consultado. Seu progresso fica neste dispositivo.
      </p>}
      {notice && <p className="hint">{notice}</p>}
      <div className="find-grid">
        {list.map((m) => {
          const Icon = iconOf(m.kind)
          const exists = api.db.works.some((w) => {
            const a = meta(w)
            return a.key && [m.key, m.alias].filter(Boolean).some((x) => x === a.key || x === a.alias)
          })
          return (
            <button
              key={m.key}
              className="found"
              disabled={
                busy || (!!target && exists && !api.db.works.find((w) => w.id === target)?.identity)
              }
              onClick={() => advanced?add(m):showTitle(m,hub(api,visit))}
            >
              {m.cover ? (
                <img src={m.cover} loading="lazy" referrerPolicy="no-referrer" alt="" />
              ) : (
                <span className="badge">
                  <Icon />
                </span>
              )}
              <span className="grow">
                <small>
                  {[m.kind, m.year, m.mal ? 'MAL #' + m.mal : ''].filter(Boolean).join(' · ')}
                </small>
                <b>{m.title || m.alt}</b>
                <small>{m.alt}</small>
                {m.words && (
                  <small>
                    Jiten {m.difficulty} · {num(m.words)} termos
                  </small>
                )}
                {m.total && (
                  <small>
                    {m.total} {m.kind === 'Anime' ? 'episódios' : 'volumes'}
                  </small>
                )}
                <span className="textbtn">
                  {advanced ? exists ? <Check /> : <Plus /> : null}
                  {!advanced?'Ver obra':exists ? 'Atualizar ficha' : target ? 'Vincular' : 'Adicionar'}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </section>}
    {!list.length ? <DiscoverFeed api={api} visit={visit}/> : <button className="textbtn" onClick={()=>{results([]);msg('');query('')}}>← Voltar aos destaques</button>}
    </>
  )
}
export function WorkDetails({ work: w, db }: { work: Work; db: Data }) {
  const units = w.units || 0,
    total = w.total || meta(w).total || 0,
    rating = w.rating || 0
  const recorded = seen(db.sessions.filter((s) => s.work === w.id))
  return (
    <div className="work-meta">
      <small>
        {[
          w.kind,
          w.status,
          w.progress,
          units || total
            ? units +
              (total ? ' / ' + total : '') +
              ' ' +
              (w.unit || (['Anime', 'Vídeo', 'Série'].includes(w.kind) ? 'episódios' : 'volumes'))
            : '',
          rating ? '★ ' + rating + '/10' : '',
          recorded ? time(recorded) : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
      {!!total && (
        <div className="meter">
          <i style={{ width: Math.min(100, (100 * units) / total) + '%' }} />
        </div>
      )}
      {w.metadata && <small>{sourceInfo(w)}</small>}
    </div>
  )
}
export function LibrarySummary({ db }: { db: Data }) {
  const list = db.works
  return (
    <div className="stats overview">
      {[
        [LibraryBig, 'Na biblioteca', list.length],
        [Check, 'Concluídas', list.filter((w) => w.status === 'Concluída').length],
        [Clock3, 'Tempo de imersão', time(seen(db.sessions))],
      ].map(([Icon, label, value]) => {
        const Symbol = Icon as typeof LibraryBig
        return (
          <div className="panel line" key={String(label)}>
            <span className="badge">
              <Symbol />
            </span>
            <div>
              <small>{String(label)}</small>
              <strong>{String(value)}</strong>
            </div>
          </div>
        )
      })}
    </div>
  )
}
