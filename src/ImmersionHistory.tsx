import { useState, useMemo } from 'react'
import { ChevronRight, Search, Pencil } from 'lucide-react'
import { time, num, type Work, type Data, type Session } from './core'
import { historyByWork } from './immersionStats'
import { Artwork } from './Artwork'
import { titleOf } from './Shelves'

export function ImmersionHistory({ db, log }: { db: Data; log: (w: Work, s: Session) => void }) {
  const [days, range] = useState(0),
    [kind, filter] = useState(''),
    [query, search] = useState('')
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const since = days ? today.setDate(today.getDate() - days + 1) : 0
  const total = useMemo(() => historyByWork(db, since, kind, query), [db, since, kind, query])
  const values = [
    ['Obras', num(total.rows.length)],
    ['Imersão', time(total.seconds)],
    ['Escuta', time(total.listening)],
    ['Caracteres lidos', num(total.chars)],
    ['Páginas de mangá', num(total.pages)],
    ['Sessões', num(total.count)],
  ]
  return (
    <section className="history-view">
      <div className="line wrap">
        <label className="search">
          <Search />
          <input
            aria-label="Filtrar obras"
            value={query}
            placeholder="Pesquisar no histórico"
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select aria-label="Tipo de obra" value={kind} onChange={(e) => filter(e.target.value)}>
          <option value="">Todos os tipos</option>
          {total.kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select
          aria-label="Período"
          value={days}
          onChange={(e) => {
            range(+e.target.value)
            filter('')
          }}
        >
          <option value="0">Todo o período</option>
          <option value="1">Hoje</option>
          <option value="7">Últimos 7 dias</option>
          <option value="30">Últimos 30 dias</option>
          <option value="365">Últimos 365 dias</option>
        </select>
      </div>
      <div className="panel history-totals">
        {values.map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="line spread wrap">
        <small>
          {total.days} {total.days === 1 ? 'dia ativo' : 'dias ativos'} · Média de{' '}
          {time(total.seconds / Math.max(total.days, 1))} por dia ativo
        </small>
        <details className="history-note">
          <summary>Como calculamos</summary>
          <p>
            A escuta faz parte da imersão e inclui vídeo, áudio e narração. A leitura é estimada pelos
            trechos visíveis de novels e pelo texto reconhecido nas páginas de mangá, uma vez por sessão
            e sem espaços. Sessões anteriores ou manuais sem contagem ficam de fora da leitura.
          </p>
          {!!total.estimated && (
            <p>
              {time(total.estimated)} de escuta foram estimados pela duração de sessões automáticas
              antigas de vídeo e áudio.
            </p>
          )}
        </details>
      </div>
      {!total.rows.length ? (
        <div className="panel">Nenhuma sessão para esta seleção.</div>
      ) : (
        <div className="panel history-works">
          {total.rows.map((row) => {
            const first = row.items[0],
              w = row.work
            return (
              <details key={row.id}>
                <summary>
                  {w ? (
                    <div className="history-cover">
                      <Artwork work={w} />
                    </div>
                  ) : (
                    <span />
                  )}
                  <div>
                    <b>{w ? titleOf(w) : first.title}</b>
                    <small>
                      {first.kind} · {new Date(first.stamp).toLocaleDateString('pt-BR')} ·{' '}
                      {row.items.length} {row.items.length === 1 ? 'sessão' : 'sessões'}
                    </small>
                  </div>
                  <div>
                    <b>{time(row.seconds)}</b>
                    <small>Imersão</small>
                  </div>
                  <div>
                    <b>{time(row.listening)}</b>
                    <small>Escuta</small>
                  </div>
                  <div>
                    <b>{row.tracked ? num(row.chars) : '—'}</b>
                    <small>Caracteres</small>
                  </div>
                  <div>
                    <b>{row.tracked ? num(row.pages) : '—'}</b>
                    <small>Páginas</small>
                  </div>
                  <ChevronRight />
                </summary>
                {row.items.map((s) => (
                  <div key={s.id} className="history-line line wrap">
                    <span>
                      {new Date(s.stamp).toLocaleString('pt-BR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                    <small className="grow">
                      {s.note || (s.manual ? 'Manual' : 'Automática')}
                      {s.chars != null && ' · ' + num(s.chars) + ' caracteres'}
                      {!!s.pages && ' · ' + s.pages + ' pág.'}
                      {!!s.listening && ' · ' + time(s.listening) + ' de escuta'}
                    </small>
                    <b>{s.seconds === null ? 'Sem duração' : time(s.seconds)}</b>
                    {w && (
                      <button className="icon" title="Corrigir sessão" onClick={() => log(w, s)}>
                        <Pencil />
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )
          })}
        </div>
      )}
    </section>
  )
}
