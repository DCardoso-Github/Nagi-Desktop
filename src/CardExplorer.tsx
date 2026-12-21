import { deckGroups } from './deckGroups'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Layers3, BookOpen } from 'lucide-react'
import { type Data, type Card, type Entry, type Work, mastery, call, notifyError } from './core'
import { Flash, Modal, High, type Services } from './ui'
import { GlossText, glossPreview } from './CardAppearance'
import { type Browse } from './CardLinks'
import {
  cardIndex,
  characters,
  contexts,
  gallery,
  groupTerms,
  kanjiProgress,
  linksFor,
  pronunciation,
  spelling,
} from './cardWeb'

export type Location = { card: Card; tab?: string; example?: number }

function WordInfo({ term, kanji = false }: { term: string; kanji?: boolean }) {
  const [data, set] = useState<Entry[]>()
  const [problem, fail] = useState('')
  useEffect(() => {
    let live = true
    call<Entry[]>('lookup', { query: term, prefix: false })
      .then((entries) => {
        if (live) set(entries.filter((e) => e.term === term && (!kanji || e.kind === 'kanji')))
      })
      .catch((err) => {
        if (live) fail(notifyError(err))
      })
    return () => {
      live = false
    }
  }, [term, kanji])
  if (problem) return <small role="alert">{problem}</small>
  if (!data) return <div className="web-message">Consultando dicionários…</div>
  const bySource = new Map<string, Entry[]>()
  for (const entry of data) {
    const group = bySource.get(entry.source) || []
    group.push(entry)
    bySource.set(entry.source, group)
  }
  const main =
    [...bySource.keys()].find((s) => s.toUpperCase().includes('KANJIDIC')) || [...bySource.keys()][0]
  if (!main)
    return kanji ? null : <p className="web-message">Sem cartão ou definição local para este termo.</p>
  const entries = bySource.get(main)!
  return (
    <section className="kanji-local">
      <div>
        <b lang="ja">{term}</b>
        <span>{main}</span>
      </div>
      <div lang="ja">
        <strong>{[...new Set(entries.map((e) => e.reading).filter(Boolean))].join(' ・ ')}</strong>
        {kanji ? (
          <p>{[...new Set(entries.map((e) => e.definition))].join(' ・ ')}</p>
        ) : (
          <GlossText value={entries.map((e) => e.definition).join('\n')} />
        )}
      </div>
      {bySource.size > 1 && (
        <details>
          <summary>Outros dicionários · {bySource.size - 1}</summary>
          {[...bySource.entries()]
            .filter(([key]) => key !== main)
            .map(([name, terms]) => (
              <section key={name}>
                <small>{name}</small>
                <p lang="ja">{terms[0].reading}</p>
                <GlossText value={terms.map((e) => e.definition).join('\n')} />
              </section>
            ))}
        </details>
      )}
    </section>
  )
}

function WebPane({
  db,
  card,
  tab,
  go,
  select,
}: {
  db: Data
  card: Card
  tab: string
  go: Browse
  select: (page: Location) => void
}) {
  const [query, find] = useState(''),
    [limit, more] = useState(20)
  const index = cardIndex(db.cards)
  const term = spelling(card.term),
    sound = pronunciation(card),
    kanji = characters(card.term)
  const links = useMemo(() => linksFor(index, card), [index, card])
  const uses = useMemo(
    () =>
      db.examples.filter(
        (ex) => ex.card !== card.id && term && ex.sentence.normalize('NFKC').includes(term),
      ),
    [card.id, db.examples, term],
  )
  const same = index.terms.get(term)?.filter((c) => c.deck === card.deck) || []
  const homophones = (index.kana.get(sound) || []).filter((c) => spelling(c.term) !== term)
  const reference = tab.startsWith('ref:') ? tab.slice(4) : ''
  const byId = useMemo(() => new Map(db.cards.map((c) => [c.id, c])), [db.cards])
  const page = (id: string) => select({ card, tab: id })
  const options = [
    ...kanji.map((k) => [k, k] as const),
    ['links', 'Relacionadas'],
    ['word', 'Mesmo termo'],
    ...(sound ? [['reading', 'Mesma leitura']] : []),
    ['uses', 'Nas frases'],
  ]
  const rows = tab === 'word' ? same : tab === 'reading' ? homophones : index.han.get(tab) || []
  const progress = kanjiProgress(rows)
  const matches = (...values: string[]) =>
    spelling(values.join(' ')).toLowerCase().includes(spelling(query).toLowerCase())
  const linked = links.filter((l) => matches(l.term, l.reason, ...l.cards.map((c) => c.reading)))
  const occurrences = uses.filter((ex) => matches(ex.sentence))
  const listed = groupTerms(
    rows.filter((c) => matches(c.term, c.reading, c.definition, c.deck)),
    tab !== 'word',
  )
  const size = tab === 'links' ? linked.length : tab === 'uses' ? occurrences.length : listed.length
  const count = contexts(db.examples)
  const isChar = kanji.includes(tab)
  return (
    <section className="web-pane">
      <div className="web-heading">
        <div>
          <b lang="ja">{card.term}</b>
          <span lang="ja">{card.reading}</span>
        </div>
        <small>
          {same.length} {same.length === 1 ? 'cartão' : 'cartões'} ·{' '}
          {same.reduce((sum, c) => sum + (count.get(c.id)?.length || 0), 0)} exemplos
        </small>
      </div>
      <div className="web-tabs">
        {options.map(([id, label]) => (
          <button
            key={id}
            className={kanji.includes(id) ? 'han-tab' : ''}
            aria-pressed={tab === id}
            onClick={() => page(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {reference ? (
        <WordInfo key={reference} term={reference} />
      ) : (
        <>
          {isChar && (
            <>
              <WordInfo key={tab} term={tab} kanji />
              <div className="web-progress">
                <span>
                  {progress.known} de {progress.total} termos dominados
                </span>
                <progress value={progress.known} max={progress.total || 1} />
              </div>
            </>
          )}
          {tab === 'reading' && <h3 lang="ja">{sound}</h3>}
          {(query || size > 10) && (
            <input
              type="search"
              aria-label="Filtrar conexões"
              placeholder="Filtrar conexões"
              value={query}
              onChange={(e) => {
                find(e.target.value)
                more(20)
              }}
            />
          )}
          <div className="web-list">
            {tab === 'links'
              ? linked.slice(0, limit).map((link) => {
                  const [first] = link.cards
                  return (
                    <button
                      key={link.term}
                      onClick={() => (first ? go(first) : go(card, 'ref:' + link.term))}
                    >
                      <span className="web-word">
                        <b lang="ja">{link.term}</b>
                        <small>{first?.reading || 'Dicionário local'}</small>
                      </span>
                      <span className="web-desc">
                        <span>{first && glossPreview(first.definition)}</span>
                        <small>
                          {link.reason}
                          {link.cards.length > 1 ? ' · ' + link.cards.length + ' cartões' : ''}
                        </small>
                      </span>
                      {first ? <small>{mastery(first)}</small> : <BookOpen />}
                      <ChevronRight />
                    </button>
                  )
                })
              : tab === 'uses'
                ? occurrences.slice(0, limit).map((ex) => {
                    const owner = byId.get(ex.card)
                    if (!owner) return null
                    const at = ex.sentence.indexOf(card.term)
                    return (
                      <button
                        key={ex.id}
                        onClick={() =>
                          select({
                            card: owner,
                            example: count.get(owner.id)?.findIndex((e) => e.id === ex.id) || 0,
                          })
                        }
                      >
                        <span className="web-word">
                          <b lang="ja">{owner.term}</b>
                          <small>{owner.reading}</small>
                        </span>
                        <span className="web-sentence">
                          {at < 0 ? (
                            ex.sentence
                          ) : (
                            <High ex={{ sentence: ex.sentence, target: card.term, offset16: at }} />
                          )}
                        </span>
                        <ChevronRight />
                      </button>
                    )
                  })
                : listed.slice(0, limit).map(([c, ...rest]) => (
                    <button
                      key={c.id}
                      aria-current={c.id === card.id || rest.some((r) => r.id === card.id)}
                      onClick={() => go(c)}
                    >
                      <span className="web-word">
                        <b lang="ja">{c.term}</b>
                        <small>{c.reading}</small>
                      </span>
                      <span className="web-desc">
                        <span>{glossPreview(c.definition)}</span>
                        <small>
                          {rest.length ? rest.length + 1 + ' cartões' : c.deck} ·{' '}
                          {[c, ...rest].reduce((n, card) => n + (count.get(card.id)?.length || 0), 0)}{' '}
                          ex.
                        </small>
                      </span>
                      <small>{mastery(c)}</small>
                      <ChevronRight />
                    </button>
                  ))}
            {!size && (
              <p className="web-message">
                {query
                  ? 'Nenhuma correspondência.'
                  : tab === 'links'
                    ? 'Você pode vincular expressões no editor do cartão.'
                    : tab === 'uses'
                      ? 'Ainda não há outros exemplos com este termo.'
                      : 'Nenhum outro cartão encontrado.'}
              </p>
            )}
          </div>
          {size > limit && (
            <button className="textbtn" onClick={() => more(limit + 20)}>
              Mostrar mais · {size - limit}
            </button>
          )}
        </>
      )}
    </section>
  )
}

const original = (card: Card) => ({
  definition: card.definition,
  deck: card.deck,
  labels: card.labels || '',
  related: card.related || '',
  memo: card.memo || '',
})

export function CardExplorer({
  api,
  entry,
  close,
  source,
  grouped,
  selection,
  deck = '',
  work = '',
}: {
  api: Services
  entry: Location
  close: () => void
  source?: (w: Work) => void
  grouped: boolean
  selection?: Card[]
  deck?: string
  work?: string
}) {
  const { db, msg, refresh } = api
  const [trail, route] = useState<Location[]>([entry])
  const [drafts, update] = useState<Record<string, ReturnType<typeof original>>>({})
  const [busy, lock] = useState(false)
  const here = trail[trail.length - 1]
  const { card, tab } = here
  const form = drafts[card.id] || original(card)
  const field = (k: keyof typeof form, value: string) =>
    update({ ...drafts, [card.id]: { ...form, [k]: value } })
  const top = useRef<HTMLDivElement>(null)
  const change = (path: Location[]) => {
    route(path)
    top.current?.closest('.modal')?.scrollTo({ top: 0 })
  }
  const jump = (p: Location) => {
    const found = trail.findLastIndex(
      (loc) =>
        loc.card.id === p.card.id &&
        loc.tab === p.tab &&
        (p.example === undefined || p.example === loc.example),
    )
    change(found < 0 ? [...trail, p] : trail.slice(0, found + 1))
  }
  const go: Browse = (target, tab) => jump({ card: target, tab })
  const group = useMemo(
    () =>
      grouped
        ? trail.length === 1 && selection
          ? selection
          : cardIndex(db.cards)
              .terms.get(spelling(card.term))
              ?.filter((c) => c.deck === card.deck) || [card]
        : [card],
    [card, db.cards, selection, trail.length, grouped],
  )
  const scope = useMemo(
    () =>
      trail.length === 1 && selection && (deck || work)
        ? group.flatMap((c) => deckGroups(db).examples(c, deck, work))
        : db.examples,
    [db, group, deck, work, selection, trail.length],
  )
  const seq = useMemo(() => gallery(group, scope), [group, scope])
  const index = Math.max(
    0,
    seq.findIndex((s) => s.card.id === card.id && s.i === (here.example || 0)),
  )
  const step = (n: number) => change([...trail.slice(0, -1), { card: seq[n].card, example: seq[n].i }])
  const back = () => change(trail.slice(0, -1))
  async function save(mastery?: string) {
    lock(true)
    try {
      await call('edit', { card: card.id, ...form, mastery })
      await refresh()
      msg('Cartão atualizado.')
      close()
    } catch (err) {
      msg(notifyError(err))
    } finally {
      lock(false)
    }
  }
  return (
    <Modal wide title={tab ? 'Kanji Web' : 'Detalhes do cartão'} close={close}>
      <div className="card-route" ref={top}>
        {trail.length > 1 && (
          <button onClick={back} aria-label="Voltar ao cartão anterior">
            <ArrowLeft />
            {trail[trail.length - 2].card.term}
          </button>
        )}
        {!tab && (
          <button title="Ver cartões deste termo" onClick={() => go(card, 'word')}>
            <Layers3 />
            <span>{card.deck}</span>
          </button>
        )}
      </div>
      {tab ? (
        <WebPane
          key={card.id + tab}
          db={db}
          card={card}
          tab={tab}
          go={go}
          select={(p) =>
            p.tab && !p.tab.startsWith('ref:') ? change([...trail.slice(0, -1), p]) : jump(p)
          }
        />
      ) : (
        <>
          <Flash
            key={card.id + '-' + index}
            db={db}
            card={card}
            start={here.example}
            subset={contexts(scope).get(card.id)}
            msg={msg}
            browse={go}
            openSource={
              source &&
              ((w) => {
                close()
                source(w)
              })
            }
            sequence={{ index, total: seq.length, pick: step }}
          />
          <details className="card-edit" key={card.id}>
            <summary>Editar cartão e expressões relacionadas</summary>
            <div className="stack">
              <label>
                Expressões relacionadas
                <input
                  placeholder="欠点、短所、弱み"
                  value={form.related}
                  onChange={(e) => field('related', e.target.value)}
                />
              </label>
              <label>
                Nota pessoal
                <textarea rows={2} value={form.memo} onChange={(e) => field('memo', e.target.value)} />
              </label>
              <label>
                Definição
                <textarea
                  value={form.definition}
                  onChange={(e) => field('definition', e.target.value)}
                />
              </label>
              <label>
                Baralho
                <input
                  value={form.deck}
                  list="decknames"
                  onChange={(e) => field('deck', e.target.value)}
                />
              </label>
              <label>
                Etiquetas, separadas por vírgula
                <input value={form.labels} onChange={(e) => field('labels', e.target.value)} />
              </label>
              <div className="line">
                <button
                  disabled={busy}
                  className="secondary"
                  onClick={() => save(card.mastery ? '' : 'Dominado')}
                >
                  {card.mastery ? 'Restaurar automático' : 'Marcar como dominado'}
                </button>
                <button
                  disabled={busy || !form.deck.trim() || !form.definition.trim()}
                  className="primary"
                  onClick={() => save()}
                >
                  Salvar
                </button>
              </div>
            </div>
          </details>
        </>
      )}
    </Modal>
  )
}
