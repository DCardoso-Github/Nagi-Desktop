import { ClipDetails } from './ClipDetails'
import { CardAudio } from './CardAudio'
import { DefinitionPicker } from './DefinitionPicker'
import type { Definition } from './definitionChoice'
import { cardCitation } from './partPlan'
import { useState } from 'react'
import { RichEditor, renderRich } from './RichText'
import { GlossText } from './CardAppearance'
import { Listen } from './ui'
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
import { type Card, type Data, type Example, url, call, notifyError } from './core'
import { correctCaption } from './japaneseCaption'

type Variant = {mode:'enhanced'|'original',file:string}
type Fragment = Pick<Example, 'id' | 'sentence' | 'target' | 'offset16'> & {voiceMode?: Variant['mode']}

function VoiceComparison({ex,mode,select}:{ex:Example,mode?:Variant['mode'],select:(mode?:Variant['mode'])=>void}) {
  const [other,setOther]=useState<Variant>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function prepare(){
    setBusy(true)
    setError('')
    try { setOther(await call<Variant>('voiceVariant',{example:ex.id})) }
    catch(e){setError(notifyError(e))}
    finally { setBusy(false) }
  }
  const label=other?.mode==='original'?'Áudio original':'Voz realçada'
  return <>
    <CardAudio label="Áudio atual" file={ex.voice} />
    {other && <CardAudio label={label} file={other.file}/>}
    <div className="line filters">
      {!other && <button type="button" className="secondary" disabled={busy} onClick={prepare}>
        {busy?'Preparando áudio…':'Comparar voz e original'}
      </button>}
      {other && <button type="button" className={mode?'secondary':'primary'} onClick={()=>select(mode?undefined:other.mode)}>
        {mode?'Manter áudio atual':other.mode==='original'?'Restaurar original':'Usar voz realçada'}
      </button>}
      {mode && <small role="status">{mode==='original'?'Áudio original':'Voz realçada'} ao salvar</small>}
      {error && <small role="alert">{error}</small>}
    </div>
  </>
}
export const fields = (c: Card) => ({
  definitionRich: c.definitionRich || '',
  term: c.term,
  reading: c.reading,
  definition: c.definition,
  source: c.source || '',
  deck: c.deck,
  labels: c.labels || '',
  exampleEdits: [] as Fragment[],
})
type Draft = ReturnType<typeof fields>
const date = (stamp: number) =>
  stamp ? new Date(stamp).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'
function hits(text: string, word: string) {
  const offsets: number[] = []
  if (word.trim())
    for (let n = text.indexOf(word); n >= 0; n = text.indexOf(word, n + 1)) offsets.push(n)
  return offsets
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
  const [notice, msg] = useState('')
  const examples = db.examples.filter((e) => e.card === card.id)
  const reviews = db.reviews.filter((r) => r.card === card.id).sort((a, b) => b.stamp - a.stamp)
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
      {tab === 1 &&
        (!examples.length ? (
          <p>Este cartão ainda não tem exemplos vinculados.</p>
        ) : (
          examples.map((ex, i) => {
            const { id, sentence, target, offset16 } = ex
            const item: Fragment = form.exampleEdits.find((f) => f.id === id) || { id, sentence, target, offset16 }
            const positions = hits(item.sentence, item.target)
            const save = (patch: Partial<Fragment>) => {
              const next = { ...item, ...patch }
              if ('sentence' in patch || 'target' in patch) {
                const matches = hits(next.sentence, next.target)
                next.offset16 = matches.includes(next.offset16) ? next.offset16 : (matches[0] ?? -1)
              }
              change({ ...form, exampleEdits: [...form.exampleEdits.filter((f) => f.id !== id), next] })
            }
            const start = item.offset16
            return (
              <section className="example-edit" key={id}>
                <strong>
                  {i + 1} ·{' '}
                  {cardCitation(
                    db.works.find((w) => w.id === ex.work) ?? db.sources?.find((w) => w.id === ex.work),
                  ) || 'Exemplo'}
                </strong>
                {ex.image && <img loading="lazy" alt="Imagem do exemplo" src={url(ex.image)} />}
                {ex.tts && ex.sentence === item.sentence && (
                  <small>VOICEVOX:{ex.tts === 3 ? 'ずんだもん' : '四国めたん'}</small>
                )}
                {ex.voice && !ex.synth ? (
                  <VoiceComparison key={ex.voice} ex={ex} mode={item.voiceMode} select={voiceMode=>save({voiceMode})}/>
                ) : ex.voice && ex.tts && ex.sentence === item.sentence ? (
                  <CardAudio label="Áudio da frase" file={ex.voice} />
                ) : (
                  <Listen file="" label="Ouvir com VOICEVOX" phrase={item.sentence} msg={msg} />
                )}
                {!!ex.has_clip && <ClipDetails key={ex.id} example={ex.id}/>}
                <div className="line filters">
                  <button type="button" className="secondary" onClick={()=>{
                    const fix=correctCaption(item.sentence,item.target,item.offset16)
                    if(!fix) return msg('Confira o trecho destacado antes de corrigir.')
                    if(fix.sentence===item.sentence && fix.target===item.target) return msg('A frase já está formatada.')
                    save(fix)
                    msg('Confira o texto e o destaque antes de salvar.')
                  }}>Corrigir formatação</button>
                  {item.sentence!==sentence && <button type="button" className="ghost" onClick={()=>{
                    save({sentence,target,offset16})
                    msg('')
                  }}>Restaurar texto</button>}
                </div>
                {notice && <small role="status">{notice}</small>}
                {positions.includes(start) && (
                  <p lang="ja">
                    {item.sentence.slice(0, start)}
                    <mark>{item.target}</mark>
                    {item.sentence.slice(start + item.target.length)}
                  </p>
                )}
                <label>
                  Frase
                  <textarea
                    lang="ja"
                    rows={3}
                    value={item.sentence}
                    onChange={(e) => save({ sentence: e.target.value })}
                  />
                </label>
                <label>
                  Trecho destacado
                  <input
                    lang="ja"
                    value={item.target}
                    onChange={(e) => save({ target: e.target.value })}
                  />
                </label>
                {positions.length > 1 && (
                  <label>
                    Ocorrência
                    <select value={start} onChange={(e) => save({ offset16: Number(e.target.value) })}>
                      {positions.map((n, j) => (
                        <option key={n} value={n}>
                          {j + 1}ª · posição {n + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!positions.includes(start) && (
                  <small role="alert">Insira um destaque que apareça na frase.</small>
                )}
              </section>
            )
          })
        ))}
      {tab === 2 && (
        <section className="card-history">
          <strong>
            <CalendarClock /> Agendamento
          </strong>
          {Object.entries({
            Modelo: card.anki || (card.kind === 'grammar' ? 'Gramática' : 'Vocabulário'),
            JLPT: card.level || 'Sem nível',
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
          <strong>
            <ListChecks /> Respostas · {reviews.length}
          </strong>
          {reviews.map((r, i) => (
            <div key={r.id || i}>
              <small>{date(r.stamp)}</small>
              <b>{['', 'Errei', 'Difícil', 'Bom', 'Fácil'][r.grade] || r.grade}</b>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
