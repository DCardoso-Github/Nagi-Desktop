import { useState } from 'react'
import { deckGroups } from './deckGroups'
import { FolderPlus, Trash2, Play, Volume2, TrendingUp } from 'lucide-react'
import { call, choose, notifyError, base, mastery, type Card, type Data } from './core'
import { Modal, type Services } from './ui'
export type Rules = {
  deck: string
  kind: string
  work: string
  state: string
  tag: string
  mistakes: boolean
  q: string
}
export const all: Rules = { deck: '', kind: '', work: '', state: '', tag: '', mistakes: false, q: '' }
export const tags = (s = '') =>
  Array.from(
    new Set(
      s
        .split(/[,，]/u)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  )
export function filtered(db: Data, r: Rules, now: number) {
  const deck = r.deck ? deckGroups(db).groups.get(r.deck) : undefined
  const errors = new Set(
    db.reviews.filter((x) => x.stamp >= now - 30 * 86400000 && x.grade === 1).map((x) => x.card),
  )
  const examples = new Set(db.examples.filter((x) => x.work === r.work).map((x) => x.card))
  return db.cards.filter(
    (c) =>
      (!r.deck || deck?.has(c)) &&
      (!r.kind ||
        c.kind === r.kind ||
        c.level === r.kind ||
        ((!c.level || c.anki) && /^N[1-5]$/.test(r.kind) && tags(c.labels).includes(r.kind))) &&
      (!r.state || mastery(c) === r.state) &&
      (!r.work || examples.has(c.id)) &&
      (!r.tag || tags(c.labels).includes(r.tag)) &&
      (!r.mistakes || errors.has(c.id)) &&
      [c.term, c.reading, c.definition, c.labels, c.memo]
        .join(' ')
        .toLowerCase()
        .includes(r.q.toLowerCase()),
  )
}
export function SavedRules({
  api,
  rules,
  change,
}: {
  api: Services
  rules: Rules
  change: (r: Rules) => void
}) {
  const [open, show] = useState(false),
    [name, type] = useState(''),
    [busy, lock] = useState(false)
  const smart: { name: string; rules: Rules }[] = JSON.parse(
    api.db.settings.find((x) => x.key === 'smart')?.value || '[]',
  )
  async function persist(list: typeof smart) {
    lock(true)
    try {
      await call('setting', { key: 'smart', value: JSON.stringify(list) })
      await api.refresh()
      show(false)
      type('')
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      lock(false)
    }
  }
  const labels = [...new Set(api.db.cards.flatMap((c) => tags(c.labels)))]
  return (
    <div className="smart line filters">
      <button className="secondary" onClick={() => change(all)}>
        Limpar filtros
      </button>
      <button
        className={'secondary ' + (rules.mistakes ? 'on' : '')}
        aria-pressed={rules.mistakes}
        onClick={() => change({ ...rules, mistakes: !rules.mistakes })}
      >
        Erros em 30 dias
      </button>
      {labels.length > 0 && (
        <select
          aria-label="Etiqueta"
          value={rules.tag}
          onChange={(e) => change({ ...rules, tag: e.target.value })}
        >
          <option value="">Todas as etiquetas</option>
          {labels.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      )}
      <button className="textbtn" onClick={() => show(true)}>
        <FolderPlus />
        Salvar baralho inteligente
      </button>
      {smart.map((s, i) => (
        <span className="saved" key={s.name}>
          <button onClick={() => change(s.rules)}>
            {s.name} · {filtered(api.db, s.rules, Date.now()).length}
          </button>
          <button
            title="Excluir somente o filtro salvo"
            disabled={busy}
            onClick={() => persist(smart.filter((_, n) => n !== i))}
          >
            <Trash2 />
          </button>
        </span>
      ))}
      {open && (
        <Modal title="Novo baralho inteligente" close={() => show(false)}>
          <div className="stack">
            <p>
              As regras atuais incluem automaticamente futuros cartões compatíveis. Cada cartão mantém
              uma única agenda.
            </p>
            <label>
              Nome
              <input
                placeholder="Por exemplo, gramática N3"
                value={name}
                maxLength={60}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={busy || !name.trim() || smart.some((x) => x.name === name.trim())}
              onClick={() => persist([...smart, { name: name.trim(), rules }])}
            >
              Salvar regras
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
export function Pronunciation({ api }: { api: Services }) {
  const path = api.db.settings.find((x) => x.key === 'pronunciation')?.value
  async function save(clear: boolean, detect = false) {
    try {
      const p = clear || detect ? '' : await choose(['db', 'sqlite', 'sqlite3'], 'Banco de pronúncias')
      if (p === null) return
      await call('setAudio', { path: p, detect })
      await api.refresh()
      api.msg(clear ? 'Banco desvinculado.' : 'Pronúncias configuradas.')
    } catch (e) {
      api.msg(notifyError(e))
    }
  }
  return (
    <section className="panel stack voice-bank">
      <h2><Volume2/> Pronúncias japonesas</h2>
      <p>
        Selecione o banco de áudio local. A Nagi procura a leitura na ordem abaixo. Para trocar a voz, use o menu de som do dicionário.
      </p>
      <ol className="voice-priority">{["NHK","Shinmeikai","Daijisen","JPod","Forvo"].map(name=><li key={name}>{name}</li>)}</ol>
      <div className="line wrap">
        <button className="secondary" onClick={() => save(false)}>
          <Volume2 />
          {path ? base(path) : 'Escolher banco de áudio'}
        </button>
        <button className="textbtn" onClick={() => save(false, true)}>
          Detectar Local Audio
        </button>
        {path && <button onClick={() => save(true)}>Desvincular</button>}
      </div>
      {path && (
        <small className="hint" style={{ display: 'block', overflowWrap: 'anywhere' }}>
          {path}
        </small>
      )}
    </section>
  )
}
export function Activity({ db }: { db: Data }) {
  const now = new Date()
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now)
    d.setDate(d.getDate() - 6 + i)
    return {
      day: d.toLocaleDateString('pt-BR', { weekday: 'short' }),
      n: db.reviews.filter((r) => new Date(r.stamp).toDateString() === d.toDateString()).length,
    }
  })
  const total = week.reduce((n, b) => n + b.n, 0),
    peak = Math.max(1, ...week.map((x) => x.n))
  const words = db.cards.filter((c) => c.kind === 'term'),
    grammar = db.cards.filter((c) => c.kind === 'grammar')
  return (
    <div className="activity">
      <section className="panel">
        <h3>Últimos 7 dias · {total} revisões</h3>
        <div className="week">
          {week.map((d) => (
            <div key={d.day}>
              <small>{d.n}</small>
              <i style={{ height: 3 + (54 * d.n) / peak }} />
              <small>{d.day}</small>
            </div>
          ))}
        </div>
      </section>
      <section className="panel">
        <h3>Domínio por cartão</h3>
        {[words, grammar].map((group, i) => (
          <div className="row" key={i}>
            <span className="grow">{i ? 'Gramática' : 'Vocabulário'}</span>
            <b>
              {group.filter((c) => mastery(c) === 'Dominado').length} / {group.length}
            </b>
          </div>
        ))}
        <small>
          {db.reviews.filter((r) => r.grade === 1).length} erros em {db.reviews.length} respostas
          registradas
        </small>
      </section>
    </div>
  )
}
