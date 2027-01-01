import { FullHistory } from './FullHistory'
import { ExampleEditor, type Fragment } from './ExampleEditor'
import { CardAudio } from './CardAudio'
import { DefinitionPicker } from './DefinitionPicker'
import type { Definition } from './definitionChoice'
import { useState } from 'react'
import { RichEditor, renderRich } from './RichText'
import { GlossText } from './CardAppearance'
import {
  BookOpen,
  BookOpenCheck,
  Undo2,
  CalendarClock,
  FileText,
  History,
  Languages,
  Layers3,
  ListChecks,
  MessageSquareText,
  PencilLine,
  Tags,
  TextCursorInput,
} from 'lucide-react'
import {arrange} from './cardCare'
import type { Card, Data } from './core'

export const fields = (c: Card) => ({
  definitionRich: c.definitionRich || '',
  term: c.term,
  reading: c.reading,
  definition: c.definition,
  source: c.source || '',
  deck: c.deck,
  labels: c.labels || '',
  exampleOrder: c.exampleOrder||'',
  exampleEdits: [] as Fragment[],
})
type Draft = ReturnType<typeof fields>
const date = (stamp: number) =>
  stamp ? new Date(stamp).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'
export function editPayload(form: Draft) {
  return {
    ...form,
    deck: form.deck.trim(),
    exampleEdits: form.exampleEdits.map(({ variant, ...text }) =>
      variant ? { ...text, voiceMode: variant.mode } : text,
    ),
  }
}

export function CardFields({
  db,
  card,
  form,
  change,
}: {
  db: Data
  card: Card
  form: Draft
  change: (v: Draft) => void
}) {
  const [tab, set] = useState(0)
  const [choosing, choose] = useState(false)
  const [revision, resetEditor] = useState(0)
  const [previous, remember] = useState<Definition>()
  function replaceDefinition(next: Definition, undo = false) {
    const { definition, definitionRich, source } = form
    remember(undo ? undefined : { definition, definitionRich, source })
    change({ ...form, ...next })
    resetEditor((n) => n + 1)
    choose(false)
  }
  const examples = arrange(db.examples.filter((e) => e.card === card.id),form.exampleOrder)
  const field = (
    key: Exclude<keyof Draft, 'exampleEdits'>,
    title: string,
    Icon: typeof Tags,
    tip = '',
  ) => {
    const props = {
      value: form[key],
      placeholder: tip,
      lang: ['term', 'reading'].includes(key) ? 'ja' : undefined,
    }
    const update = (value: string) => change({ ...form, [key]: value })
    return (
      <label className={'field-' + key}>
        <span>
          <Icon />
          {title}
        </span>
        <input
          {...props}
          list={key === 'deck' ? 'browser-decks' : undefined}
          onChange={(e) => update(e.target.value)}
        />
      </label>
    )
  }
  return (
    <>
      <nav className="card-switch">
        {(
          [
            [PencilLine, 'Campos'],
            [MessageSquareText, 'Exemplos · ' + examples.length],
            [History, 'Histórico'],
          ] as const
        ).map(([Icon, name], i) => (
          <button key={name} type="button" aria-pressed={tab === i} onClick={() => set(i)}>
            <Icon />
            {name}
          </button>
        ))}
      </nav>
      {tab === 0 && (
        <>
          <div className="field-pair">
            {field('term', 'Termo', TextCursorInput)}
            {field('reading', 'Leitura', Languages)}
          </div>
          {card.word_audio && <CardAudio label="Pronúncia" file={card.word_audio} />}
          <div className="rich-label def-toolbar">
            <span>
              <BookOpen />
              Definição
            </span>
            {form.source && <small title={form.source}>{form.source}</small>}
            {previous && (
              <button
                type="button"
                title="Desfazer troca"
                aria-label="Desfazer troca"
                onClick={() => replaceDefinition(previous, true)}
              >
                <Undo2 />
              </button>
            )}
            <button type="button" onClick={() => choose(true)}>
              <BookOpenCheck />
              Trocar definição
            </button>
          </div>
          {choosing && (
            <DefinitionPicker
              word={{ term: form.term, reading: form.reading, kind: card.kind }}
              current={form}
              apply={replaceDefinition}
              close={() => choose(false)}
            />
          )}
          <RichEditor
            key={revision}
            title="Definição"
            content={renderRich(form.definitionRich) ?? <GlossText value={form.definition} />}
            onChange={(definition, definitionRich) => change({ ...form, definition, definitionRich })}
          />
          {field('source', 'Fonte da definição', FileText, 'Dicionário ou referência')}
          <div className="field-pair">
            {field('deck', 'Baralho', Layers3)}
            {field('labels', 'Etiquetas', Tags, 'Separar por vírgula')}
          </div>
        </>
      )}
      {tab === 1 && (
        <ExampleEditor
          db={db}
          examples={examples}
          edits={form.exampleEdits}
          order={form.exampleOrder}
          previous={form.exampleOrder===(card.exampleOrder||'') ? card.previousOrder : card.exampleOrder||''}
          arrange={exampleOrder=>change({...form,exampleOrder})}
          change={(exampleEdits) => change({ ...form, exampleEdits })}
        />
      )}
      {tab === 2 && (
        <section className="card-history">
          <strong>
            <CalendarClock /> Agendamento
          </strong>
          {Object.entries({
            Modelo: card.anki || (card.kind === 'grammar' ? 'Gramática' : 'Vocabulário'),
            JLPT: card.levelEstimated ? card.level + ' · estimativa' : card.level || 'Sem nível',
            Criado: date(card.created),
            'Última revisão': date(card.last_review),
            'Próxima revisão': card.suspended ? 'Suspenso' : card.reps ? date(card.due) : 'Novo',
            Estabilidade: card.reps ? card.stability.toFixed(1) + ' dias' : '—',
            Revisões: card.reps,
          }).map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{v}</b>
            </div>
          ))}
          <FullHistory db={db} cards={[card]}>
            {complete => {
              const reviews = complete.reviews.filter(r => r.card === card.id).sort((a,b) => b.stamp-a.stamp)
              return <>
                <strong><ListChecks /> Respostas · {reviews.length}</strong>
                {reviews.map((r, i) => (
                  <div key={r.id || i}>
                    <small>{date(r.stamp)}</small>
                    <b>{['', 'Errei', 'Difícil', 'Bom', 'Fácil'][r.grade] || r.grade}</b>
                  </div>
                ))}
              </>
            }}
          </FullHistory>
        </section>
      )}
    </>
  )
}
