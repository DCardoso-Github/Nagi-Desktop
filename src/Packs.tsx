import { useState } from 'react'
import { BookOpenText, Layers3, Download, Search, ArrowRight, Plus, Check } from 'lucide-react'
import { call, notifyError, type Entry } from './core'
import { High, type Services } from './ui'
import { grammarLevel } from './jlpt'
import { choose } from './core'

export type Lesson = {
  term: string
  reading: string
  definition: string
  ref: string
  source: string
  kind: string
  target: string
  offset16: number
  sentence: string
  labels: string
  title: string
  deck: string
  audioUrl?: string
  imageUrl?: string
  card?: string
}
export function grammarLessons(rows: Entry[]): Lesson[] {
  return rows.flatMap((e) => {
    const level = grammarLevel(e.definition)
    const target = e.term.replace(/^[～〜~]/, '').trim()
    const examples = e.definition
      .split(/(?:^|\n)\s*例文/)
      .at(-1)!
      .split(/\r?\n/)
      .map((s) => s.trim())
    const sentence = examples
      .find((s) => s.startsWith('・') && s.includes(target))
      ?.slice(1)
      .trim()
    if (!level || !sentence || !target) return []
    const definition = e.definition.split(/(?:^|\n)\s*例文/)[0].trim()
    return [
      {
        ...e,
        definition,
        sentence,
        offset16: sentence.indexOf(target),
        target,
        labels: 'N' + level,
        title: e.source,
        deck: '日本語NET · N' + level,
      },
    ]
  })
}
type Result = { created: number; ignored: number; linked: number; warnings: number }
function summary(r: Result) {
  return (
    'Novos cartões · ' +
    r.created +
    '　Exemplos adicionados · ' +
    r.linked +
    '　Já existentes · ' +
    r.ignored +
    (r.warnings ? ' · ' + r.warnings + ' anexos indisponíveis' : '')
  )
}
async function install(api: Services, items: Lesson[], lazy = false) {
  const result = await call<Result>('installPack', { items, lazy })
  await api.refresh()
  return summary(result)
}
const optionalDecks = [
  {
    key: 'vocabulary',
    name: 'Vocabulário',
    file: 'Vocabulario.apkg',
    size: '164 MB',
    icon: Layers3,
    text: 'Palavras em contexto, leituras, imagens e gravações. Sub-baralhos de N5 a N1.',
  },
  {
    key: 'grammar',
    name: 'Gramática',
    file: 'Gramatica.apkg',
    size: '3,9 MB',
    icon: BookOpenText,
    text: 'Construções gramaticais, significado e exemplos alternáveis em japonês.',
  },
] as const

export function PackShelf({ api, view }: { api: Services; view: (s: string) => void }) {
  const [busy, lock] = useState('')
  const [message, report] = useState('')
  async function start(deck: (typeof optionalDecks)[number], download: boolean) {
    lock(deck.key)
    report('')
    try {
      if (download) {
        await call('components', { op: 'page', key: deck.key })
        report('Depois de baixar ' + deck.file + ', clique em Instalar arquivo e selecione o pacote.')
      } else {
        const path = await choose(['apkg'], 'Nagi · ' + deck.name)
        if (!path) return
        const result = await call<{ created: number; linked: number; duplicate: number }>('components', {
          op: 'deck',
          key: deck.key,
          path,
        })
        await api.refresh()
        report(
          deck.name +
            ' · ' +
            result.created.toLocaleString('pt-BR') +
            ' cartões novos · ' +
            result.linked +
            ' exemplos vinculados · ' +
            result.duplicate +
            ' já existentes',
        )
      }
    } catch (e) {
      report(notifyError(e))
    } finally {
      lock('')
    }
  }
  return (
    <div className="stack">
      <div className="line spread wrap">
        <p className="hint">
          Downloads opcionais · Entre no GitHub com acesso ao acervo privado para baixar. Cada arquivo é
          instalado separadamente.
        </p>
        <button className="textbtn" onClick={() => view('anki')}>
          Importar outro baralho <ArrowRight />
        </button>
      </div>
      <div className="deck-options-grid">
        {optionalDecks.map((deck) => {
          const Icon = deck.icon
          const exists = api.db.cards.some(
            (c) => c.deck === 'Nagi · ' + deck.name || c.deck.startsWith('Nagi · ' + deck.name + '::'),
          )
          return (
            <section key={deck.key} className="panel stack">
              <div className="line">
                <Icon />
                <h3 className="grow">Nagi · {deck.name}</h3>
                <span className="tag">{exists ? 'Na coleção' : deck.size}</span>
              </div>
              <p className="grow">{deck.text}</p>
              <div className="line wrap">
                <button className="primary" disabled={!!busy} onClick={() => start(deck, true)}>
                  <Download /> Baixar {deck.name}
                </button>
                <button className="secondary" disabled={!!busy} onClick={() => start(deck, false)}>
                  {busy === deck.key ? 'Aguarde…' : 'Instalar arquivo'}
                </button>
              </div>
            </section>
          )
        })}
      </div>
      {message && (
        <p role="status" className="panel">
          {message}
        </p>
      )}
    </div>
  )
}
type Jiten = {
  wordId: number
  readingIndex: number
  text: string
  rubyText?: string
  meanings: string[]
  senses?: { index: number; meanings: string[] }[]
}
type Clip = {
  sentence: string
  title: string
  target: string
  offset16: number
  imageUrl?: string
  audioUrl?: string
}
type Sentence = {
  sentenceId: number
  text: string
  wordPosition: number
  wordLength: number
  sourceDeckParent?: { originalTitle: string }
  sourceDeck?: { originalTitle: string }
}
type Segment = {
  textJa: { content: string }
  mediaPublicId: string
  episode: number
  publicId: string
  urls?: { imageUrl: string; audioUrl: string }
}
export const jitenReading = (t: string) =>
  t.replace(/[\p{Script=Han}々]+\[([^\]]+)\]/gu, '$1').replace(/\s/g, '')
export function fromSentence(s: Sentence, term: string): Clip | undefined {
  let offset16 = s.text.indexOf(term, s.wordPosition)
  if (offset16 < 0) offset16 = s.text.indexOf(term)
  const target = offset16 < 0 ? s.text.slice(s.wordPosition, s.wordPosition + s.wordLength) : term
  if (!target) return
  return {
    target,
    offset16: offset16 < 0 ? s.wordPosition : offset16,
    sentence: s.text,
    title:
      'Jiten · ' +
      ([s.sourceDeckParent?.originalTitle, s.sourceDeck?.originalTitle].filter(Boolean).join(' · ') ||
        s.sentenceId),
  }
}
export function nadeshikoClips(data: { segments: Segment[] }, term: string): Clip[] {
  return data.segments.flatMap((s) => {
    const sentence = s.textJa.content
    const offset16 = sentence.indexOf(term)
    return offset16 >= 0
      ? [
          {
            title: 'Nadeshiko · ' + s.mediaPublicId + ' · Ep. ' + s.episode + ' · ' + s.publicId,
            sentence,
            offset16,
            target: term,
            ...s.urls,
          },
        ]
      : []
  })
}
export function WebCards({ api }: { api: Services }) {
  const [provider, choose] = useState('Jiten')
  const [term, type] = useState('')
  const [token, secret] = useState('')
  const [media, kind] = useState(1)
  const [words, load] = useState<Jiten[]>([])
  const [form, pick] = useState<Jiten>()
  const [clips, show] = useState<Clip[]>([])
  const [entry, set] = useState<Entry>()
  const [deck, name] = useState('Imersão')
  const [senses, options] = useState<Entry[]>([])
  const [note, status] = useState('')
  const [busy, lock] = useState(false)
  const native = provider === 'Nadeshiko'
  const [dest, link] = useState('')
  function clear() {
    load([])
    show([])
    status('')
    set(undefined)
    pick(undefined)
    options([])
    link('')
  }
  async function run(fn: () => Promise<void>) {
    lock(true)
    status('')
    try {
      await fn()
    } catch (e) {
      status(notifyError(e))
    } finally {
      lock(false)
    }
  }
  function meanings(list: Entry[]) {
    options(list)
    set(list.length === 1 ? list[0] : undefined)
    link('')
  }
  async function search() {
    const q = term.trim()
    clear()
    if (!native) {
      const data = await call<{ results: Jiten[] }>('packQuery', { op: 'dictionary', term: q })
      load(data.results)
      if (!data.results.length) status('Nenhum verbete encontrado.')
    } else {
      const data = await call<{ segments: Segment[] }>('packQuery', { op: 'nadeshiko', term: q, token })
      const matches = nadeshikoClips(data, q)
      if (!matches.length) {
        status('Nenhuma frase com a grafia exata.')
        return
      }
      const entries = await call<Entry[]>('lookup', { query: q })
      const exact = entries.filter((e) => e.term === q && e.kind === 'term')
      meanings(
        exact.length
          ? exact
          : [{ term: q, reading: '', definition: '', source: 'Pessoal', kind: 'term', ref: 'manual' }],
      )
      show(matches)
    }
  }
  async function selectForm(w: Jiten) {
    pick(w)
    show([])
    const rows = w.senses?.length ? w.senses : [{ meanings: w.meanings, index: 0 }]
    meanings(
      rows.map((s) => ({
        term: w.text,
        reading: jitenReading(w.rubyText || w.text),
        definition: s.meanings.join(' · '),
        ref: 'jiten:' + w.wordId + ':' + w.readingIndex + ':' + s.index,
        source: 'Jiten',
        kind: 'term',
      })),
    )
    const data = await call<Sentence[]>('packQuery', {
      op: 'jiten',
      id: w.wordId,
      reading: w.readingIndex,
      media,
    })
    const sentences = data.map((s) => fromSentence(s, w.text)).filter((v): v is Clip => !!v)
    show(sentences)
    if (!sentences.length)
      status('Sem exemplos nesta mídia. Escolha outro tipo e selecione o verbete novamente.')
  }
  const existing = api.db.cards.filter(
    (c) =>
      c.deck === deck.trim() &&
      c.term === entry?.term &&
      c.reading === entry.reading &&
      c.kind === 'term',
  )
  return (
    <div className="stack">
      <div className="switch">
        {['Jiten', 'Nadeshiko'].map((p) => (
          <button
            key={p}
            disabled={busy}
            className={p === provider ? 'active' : ''}
            onClick={() => {
              clear()
              choose(p)
              secret('')
            }}
          >
            {p}
          </button>
        ))}
      </div>
      <p>
        Ao buscar, o termo vai para o serviço selecionado. Escolha a leitura, a acepção e a frase para
        montar o cartão.{' '}
        {native
          ? 'Imagem e áudio são solicitados ao salvar, quando a API os fornece.'
          : 'O Jiten fornece a frase e a origem. O áudio é preparado localmente.'}
      </p>
      {native && (
        <label>
          Chave da API do Nadeshiko · somente nesta tela
          <input
            autoComplete="off"
            type="password"
            disabled={busy}
            value={token}
            onChange={(e) => secret(e.target.value)}
          />
        </label>
      )}
      <form
        className="line filters"
        onSubmit={(e) => {
          e.preventDefault()
          void run(search)
        }}
      >
        <div className="search">
          <Search />
          <input
            disabled={busy}
            value={term}
            placeholder="Palavra em japonês"
            onChange={(e) => {
              clear()
              type(e.target.value)
            }}
          />
        </div>
        {!native && (
          <select
            disabled={busy}
            value={media}
            aria-label="Fonte das frases"
            onChange={(e) => {
              kind(+e.target.value)
              pick(undefined)
              show([])
              status('')
            }}
          >
            {[
              'Anime',
              'Dorama',
              'Filme',
              'Novel',
              'Não ficção',
              'Jogo',
              'Visual novel',
              'Web novel',
              'Mangá',
              'Áudio',
              'YouTube',
            ].map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        )}
        <button className="primary" disabled={busy || !term.trim() || (native && !token.trim())}>
          {busy ? 'Aguarde…' : 'Buscar'}
        </button>
      </form>
      {note && (
        <div role="status" className="panel">
          {note}
        </div>
      )}
      {!!words.length && (
        <div className="line wrap">
          {words.map((w, i) => (
            <button
              key={i}
              className={'secondary ' + (w === form ? 'on' : '')}
              disabled={busy}
              onClick={() => run(() => selectForm(w))}
            >
              {w.text} · {jitenReading(w.rubyText || w.text)}
            </button>
          ))}
        </div>
      )}
      {!!clips.length && (
        <>
          <label>
            Acepção
            <select
              disabled={busy}
              aria-label="Acepção"
              value={entry?.ref || ''}
              onChange={(e) => {
                set(senses.find((s) => s.ref === e.target.value))
                link('')
              }}
            >
              <option value="">Selecione o significado</option>
              {senses.map((e, i) => (
                <option key={i} value={e.ref}>
                  {e.reading} · {e.source} · {e.definition.slice(0, 120)}
                </option>
              ))}
            </select>
          </label>
          {entry && (
            <>
              <div className="two">
                <label>
                  Leitura
                  <input
                    disabled={busy}
                    value={entry.reading}
                    onChange={(e) => {
                      set({ ...entry, reading: e.target.value })
                      link('')
                    }}
                  />
                </label>
                <label>
                  Baralho
                  <input
                    disabled={busy}
                    list="decknames"
                    value={deck}
                    onChange={(e) => {
                      link('')
                      name(e.target.value)
                    }}
                  />
                </label>
              </div>
              <label>
                Definição
                <textarea
                  disabled={busy}
                  value={entry.definition}
                  onChange={(e) => set({ ...entry, definition: e.target.value })}
                />
              </label>
              {!!existing.length && (
                <label>
                  Cartão de destino
                  <select disabled={busy} value={dest} onChange={(e) => link(e.target.value)}>
                    <option value="">Identificar pela definição</option>
                    {existing.map((c) => (
                      <option value={c.id} key={c.id}>
                        Acrescentar exemplo · {c.definition.slice(0, 80)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          <div className="panel">
            {clips.map((clip, i) => (
              <div className="row" key={i}>
                <div className="grow quote">
                  <High ex={clip} />
                  <small>{clip.title}</small>
                </div>
                <button
                  className="secondary"
                  disabled={busy || !entry?.definition.trim() || !entry.reading.trim() || !deck.trim()}
                  onClick={() =>
                    run(async () => {
                      if (!entry) return
                      const row = { ...entry, ...clip, deck: deck.trim(), labels: provider, card: dest }
                      const result = await install(api, [row])
                      status(result)
                      api.msg(result)
                    })
                  }
                >
                  <Plus />
                  {dest ? 'Adicionar exemplo' : 'Salvar cartão'}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
