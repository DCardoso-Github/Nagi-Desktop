import {reorder} from './cardCare'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Image,
  LoaderCircle,
  MessageSquareText,
  Minimize2,
  Expand,
  PencilLine,
  RotateCcw,
  Sparkles,
  TextQuote,
  Volume2,
  WandSparkles,
} from 'lucide-react'
import { call, notifyError, url, type Data, type Example } from './core'
import { cardCitation } from './partPlan'
import { correctCaption } from './japaneseCaption'
import { CardAudio } from './CardAudio'
import { ClipDetails } from './ClipDetails'
import { High, Listen } from './ui'
import './exampleEditor.css'

type Variant = { mode: 'enhanced' | 'original'; file: string }
export type Fragment = Pick<Example, 'id' | 'sentence' | 'target' | 'offset16'> & { variant?: Variant }

function hits(text: string, word: string) {
  const offsets: number[] = []
  if (word.trim())
    for (let n = text.indexOf(word); n >= 0; n = text.indexOf(word, n + 1)) offsets.push(n)
  return offsets
}

function Recording({
  ex,
  selected,
  choose,
}: {
  ex: Example
  selected?: Variant
  choose: (choice?: Variant) => void
}) {
  const saved = ex.voice_enhanced ? 'enhanced' : 'original'
  const current = selected?.mode ?? saved
  const [cached, cache] = useState(selected)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  // The text may have been edited while the audio was processing.
  const latest = useRef<typeof choose | null>(null)
  useLayoutEffect(() => {
    latest.current = choose
    return () => {
      latest.current = null
    }
  }, [choose])
  async function switchTo(mode: Variant['mode']) {
    if (mode === current || busy) return
    fail('')
    if (mode === saved) return choose()
    if (cached?.mode === mode) return choose(cached)
    wait(true)
    try {
      const next = await call<Variant>('voiceVariant', { example: ex.id })
      if (next.mode !== mode || !next.file) throw Error('A gravação mudou. Reabra o cartão.')
      cache(next)
      latest.current?.(next)
    } catch (e) {
      fail(notifyError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="example-row">
        <strong>
          <AudioLines /> Áudio da frase
        </strong>
        <div role="group" aria-label="Versão do áudio" className="voice-switch" aria-busy={busy}>
          {(['original', 'enhanced'] as const).map((mode) => {
            const Icon =
              busy && mode !== current ? LoaderCircle : mode === 'original' ? Volume2 : Sparkles
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={current === mode}
                disabled={busy}
                onClick={() => switchTo(mode)}
                title={
                  mode === 'original'
                    ? 'Usar a gravação original'
                    : 'Atenuar música e efeitos para destacar a fala'
                }
              >
                <Icon className={Icon === LoaderCircle ? 'spin' : ''} />
                {mode === 'original' ? 'Original' : 'Voz realçada'}
              </button>
            )
          })}
        </div>
      </div>
      <CardAudio
        file={selected?.file || ex.voice}
        label={current === 'original' ? 'Original' : 'Voz realçada'}
      />
      {busy && <small role="status">Preparando áudio…</small>}
      {error && <small role="alert">{error}</small>}
    </>
  )
}

export function ExampleEditor({
  db,
  examples,
  edits,
  order,previous,arrange,
  change,
}: {
  db: Data
  examples: Example[]
  order:string
  previous?:string|null
  arrange:(order:string)=>void
  edits: Fragment[]
  change: (edits: Fragment[]) => void
}) {
  const [id, pick] = useState('')
  if (!examples.length)
    return (
      <div className="no-examples">
        <MessageSquareText />
        Este cartão ainda não tem exemplos vinculados.
      </div>
    )
  const index = Math.max(
    0,
    examples.findIndex((e) => e.id === id),
  )
  const ex = examples[index]
  const changed = edits.find((e) => e.id === ex.id)
  const work = db.works.find((w) => w.id === ex.work) ?? db.sources?.find((w) => w.id === ex.work)
  const title = cardCitation(work) || 'Exemplo ' + (index + 1)
  const Source = work?.kind === 'Vídeo' ? Clapperboard : ex.image ? Image : TextQuote
  function move(i: number) {
    pick(examples[i].id)
  }
  return (
    <section className="example-edit">
      <div className="example-row example-source">
        <Source />
        {examples.length === 1 ? (
          <strong title={title}>{title}</strong>
        ) : (
          <>
            <select
              aria-label="Escolher exemplo"
              value={index}
              onChange={(e) => move(Number(e.target.value))}
            >
              {examples.map((sample, i) => (
                <option key={sample.id} value={i}>
                  {edits.some((e) => e.id === sample.id) ? '• ' : ''}
                  {i + 1} · {sample.sentence.slice(0, 48)}
                </option>
              ))}
            </select>
            <button
              type="button"
              title="Exemplo anterior"
              disabled={!index}
              onClick={() => move(index - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              title="Próximo exemplo"
              disabled={index === examples.length - 1}
              onClick={() => move(index + 1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      {examples.length > 1 && <>
        <small className="example-work">{title}</small>
        <div className="variant-actions">
          <button type="button" className="secondary" disabled={index===0&&!!order} onClick={()=>{pick(ex.id);arrange(reorder(examples,index,0))}}>
            {index===0&&order?'Exemplo principal':'Fixar como principal'}
          </button>
          <button type="button" title="Mover para antes" disabled={!index} onClick={()=>{pick(ex.id);arrange(reorder(examples,index,index-1))}}>↑</button>
          <button type="button" title="Mover para depois" disabled={index===examples.length-1} onClick={()=>{pick(ex.id);arrange(reorder(examples,index,index+1))}}>↓</button>
          {previous!=null&&previous!==order&&<button type="button" className="textbtn" onClick={()=>arrange(previous)}>Restaurar ordem anterior</button>}
        </div>
      </>}
      <ExampleContent
        key={ex.id}
        ex={ex}
        item={changed ?? ex}
        onChange={(next) => {
          const rest = edits.filter((e) => e.id !== ex.id)
          if (
            next.variant ||
            next.sentence !== ex.sentence ||
            next.target !== ex.target ||
            next.offset16 !== ex.offset16
          )
            rest.push(next)
          change(rest)
        }}
      />
    </section>
  )
}

function ExampleContent({
  ex,
  item,
  onChange,
}: {
  ex: Example
  item: Fragment
  onChange: (item: Fragment) => void
}) {
  const { sentence, target, offset16, variant } = item
  const positions = hits(sentence, target)
  const valid = positions.includes(offset16)
  const dirty = sentence !== ex.sentence || target !== ex.target || offset16 !== ex.offset16
  const [edit, setEdit] = useState(!valid)
  const [large, expand] = useState(false)
  const [notice, msg] = useState('')
  const [audioNotice, audioMsg] = useState('')
  function save(patch: Partial<Fragment>) {
    const next = { id: ex.id, sentence, target, offset16, variant, ...patch }
    const matches = hits(next.sentence, next.target)
    if (!matches.includes(next.offset16)) next.offset16 = matches[0] ?? -1
    onChange(next)
    msg('')
  }
  function correct() {
    const fix = correctCaption(sentence, target, offset16)
    if (!fix) {
      setEdit(true)
      return msg('Confira o trecho destacado.')
    }
    if (fix.sentence === sentence && fix.target === target && fix.offset16 === offset16)
      return msg('A frase já está formatada.')
    save(fix)
    msg('Formatação corrigida.')
  }
  const original = () => save({ sentence: ex.sentence, target: ex.target, offset16: ex.offset16 })
  return (
    <>
      {(ex.image || !!ex.has_clip) && (
        <div className="example-media">
          {ex.image && (
            <button
              className="example-image"
              type="button"
              aria-expanded={large}
              title={large ? 'Reduzir imagem' : 'Ampliar imagem'}
              onClick={() => expand(!large)}
            >
              <img alt="Imagem do exemplo" src={url(ex.image)} />
              <span>{large ? <Minimize2 /> : <Expand />}</span>
            </button>
          )}
          {!!ex.has_clip && <ClipDetails example={ex.id} />}
        </div>
      )}
      <section className="example-section">
        <div className="example-row">
          <strong>
            <TextQuote /> Frase
          </strong>
          <div className="example-actions">
            {dirty && (
              <button
                type="button"
                title="Restaurar texto"
                aria-label="Restaurar texto"
                onClick={original}
              >
                <RotateCcw />
              </button>
            )}
            <button
              type="button"
              title="Corrigir formatação"
              aria-label="Corrigir formatação"
              onClick={correct}
            >
              <WandSparkles /> Corrigir
            </button>
            <button type="button" aria-expanded={edit} onClick={() => setEdit(!edit)}>
              {edit ? (
                <>
                  <Check /> Pronto
                </>
              ) : (
                <>
                  <PencilLine /> Editar
                </>
              )}
            </button>
          </div>
        </div>
        <div className="example-caption" lang="ja">
          {valid ? <High ex={item} /> : sentence}
        </div>
        {notice && <small role="status">{notice}</small>}
        {(edit || !valid) && (
          <div className="example-inputs">
            <label>
              Frase
              <textarea
                lang="ja"
                rows={2}
                value={sentence}
                onChange={(e) => save({ sentence: e.target.value })}
              />
            </label>
            <div className="example-target">
              <label>
                Trecho destacado
                <input
                  lang="ja"
                  aria-invalid={!valid}
                  value={target}
                  onChange={(e) => save({ target: e.target.value })}
                />
              </label>
              {positions.length > 1 && (
                <label>
                  Ocorrência
                  <select value={offset16} onChange={(e) => save({ offset16: Number(e.target.value) })}>
                    {positions.map((pos, i) => (
                      <option key={pos} value={pos}>
                        {i + 1}ª · posição {pos + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!valid && <small role="alert">Insira um destaque que apareça na frase.</small>}
          </div>
        )}
      </section>
      <section className="example-section">
        {ex.voice && !ex.synth ? (
          <Recording
            key={ex.voice}
            ex={ex}
            selected={variant}
            choose={(choice) => save({ variant: choice })}
          />
        ) : (
          <>
            <div className="example-row">
              <strong>
                <AudioLines /> Áudio da frase
              </strong>
              {!!ex.tts && ex.sentence === sentence && (
                <small>VOICEVOX · {ex.tts === 3 ? 'ずんだもん' : '四国めたん'}</small>
              )}
            </div>
            {ex.voice && ex.tts && ex.sentence === sentence ? (
              <CardAudio label="Áudio da frase" file={ex.voice} />
            ) : (
              <Listen label="Ouvir com VOICEVOX" file="" phrase={sentence} msg={audioMsg} />
            )}
            {audioNotice && <small role="status">{audioNotice}</small>}
          </>
        )}
      </section>
    </>
  )
}
