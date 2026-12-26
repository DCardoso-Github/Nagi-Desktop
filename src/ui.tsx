import {install,useOperation} from './Operations'
import { cardCitation } from './partPlan'
import { normalizePlayback, prepareSpeech } from './leveling'
import { GrammarInfo, standardVocabulary } from './GrammarInfo'
import { playMedia, pauseMedia } from './audioFocus'
import { Connections, LinkedTerm, type Browse } from './CardLinks'
import { renderRich } from './RichText'
import { CardFrame, GlossText } from './CardAppearance'
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react'
import {ClipAdjust,adjusted} from './ClipAdjust'
import type {Adjustments} from './clipStudio'
import { Artwork } from './Artwork'
import { AnkiDetail } from './AnkiDetail'
import { useEntry } from './DictionaryEntry'
import { DictionaryFlow } from './GlossaryView'
import { shortName } from './senseNavigation'
import { PanelControl } from './PanelAdjust'
import type { PanelDraft, Bounds } from './panelCrop'
import { MiningPopup } from './MiningPopup'
import { entryContext, destination, senses } from './mining'
import { Frequency } from './Dictionaries'
import { grammarIndex } from './language'
import { useRef, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  X,
  BookOpen,
  Clapperboard,
  LibraryBig,
  Headphones,
  Plus,
  Volume2,
  Pause,
  LoaderCircle,
} from 'lucide-react'
import {
  type Data,
  type Capture,
  type Entry,
  type Card,
  type Example,
  call,
  url,
  choose,
  voices,
  base,
  notifyError,
  mastery,
} from './core'
import * as Dialog from '@radix-ui/react-dialog'
export type Services = { db: Data; refresh: () => Promise<void>; msg: (s: string) => void }
export const iconOf = (w: string) =>
  w === 'Escuta' ? Headphones : w === 'Novel' ? BookOpen : w === 'Mangá' ? LibraryBig : Clapperboard
export function Modal({
  title,
  close,
  children,
  wide = false,
  heading,
}: {
  heading?: ReactNode
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  // This controlled dialog has no Radix Trigger. Preserve its real opener,
  // without taking focus away from a replacement dialog or a new screen.
  const opener = useRef<HTMLElement | null>(null)
  return (
    <Dialog.Root
      open
      onOpenChange={(o) => {
        if (!o) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="veil" />
        <Dialog.Content
          onEscapeKeyDown={(event) => {
            if (event.isComposing || event.keyCode === 229) event.preventDefault()
          }}
          aria-describedby={undefined}
          className={'modal ' + (wide ? 'wide' : '')}
          onOpenAutoFocus={() => {
            const active = document.activeElement
            if (active instanceof HTMLElement && active !== document.body) opener.current = active
          }}
          onCloseAutoFocus={(event) => {
            const target = opener.current
            if (target?.isConnected && document.activeElement === document.body) {
              event.preventDefault()
              target.focus({ preventScroll: true })
            }
          }}
        >
          <header>
            <Dialog.Title>{heading ?? title}</Dialog.Title>
            <Dialog.Close className="icon" aria-label="Fechar">
              <X />
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
import { phrases } from './japaneseCaption'
function splitJapanese(text:string) {
  return phrases(text).map((part,i)=>part.trim() && part.length<=9
    ? <span key={i} className="jp-phrase">{part}</span> : part)
}
export function High({
  ex,
  hint,
}: {
  hint?: string
  ex: Pick<Example, 'sentence' | 'offset16' | 'target'>
}) {
  return (
    <span lang="ja" className="jp-sentence">
      {splitJapanese(ex.sentence.slice(0, ex.offset16))}
      <mark className={(hint || ex.target).length<=9?'jp-phrase':undefined}>{hint || ex.target}</mark>
      {splitJapanese(ex.sentence.slice(ex.offset16 + ex.target.length))}
    </span>
  )
}
const voiceId = () => localStorage.getItem('nagi.voicevox')==='3'?3:2
const credit = (n:number) => n===3?'VOICEVOX:ずんだもん':'VOICEVOX:四国めたん'
const speak = (sentence:string) => call<string>('speak',{sentence,speaker:voiceId()})

export function VoicePanel({api}:{api:Services}) {
  const [ready,set]=useState(false)
  const [waiting,lock]=useState(false)
  const [speaker,choose]=useState<number>(voiceId)
  const [auto,toggle]=useState(localStorage.getItem('nagi.autoVoice')==='yes')
  const [error,fail]=useState('')
  const task=useOperation('install')
  useEffect(()=>{void call<{voicevox:boolean}>('components',{op:'status'}).then(x=>set(x.voicevox)).catch(e=>fail(notifyError(e)))},[task?.state])
  return <section className="panel stack voice-panel">
    <h2><Volume2/> Leitura de frases em japonês</h2>
    <p>Use uma voz local quando a frase não tiver gravação. O texto fica neste computador.</p>
    <div className="line filters">
      <label>Voz<select value={speaker} onChange={e=>{
        localStorage.setItem('nagi.voicevox',e.target.value)
        choose(Number(e.target.value))
      }}><option value="2">四国めたん · Shikoku Metan</option><option value="3">ずんだもん · Zundamon</option></select></label>
      {ready ? <Listen label="Testar voz" file="" phrase="日本語の練習をしましょう。" msg={api.msg}/> :
        <button type="button" className="primary" disabled={waiting} onClick={async()=>{
          fail('');lock(true)
          try{
            await install('voicevox','Vozes japonesas')
            await speak('日本語の練習をしましょう。')
            set(true)
          } catch(e){fail(notifyError(e))} finally{lock(false)}
        }}>{waiting?'Preparando vozes…':'Instalar vozes japonesas · 89 MB'}</button>}
    </div>
    <label className="extra-files"><input type="checkbox" disabled={!ready} checked={auto} onChange={e=>{
      localStorage.setItem('nagi.autoVoice',e.target.checked?'yes':'no');toggle(e.target.checked)
    }}/>Ouvir frases sem gravação na revisão com áudio automático</label>
    <small>{credit(speaker)} · Se compartilhar o áudio, inclua este crédito.</small>
    {error && <p role="alert">{error}</p>}
  </section>
}

let playing: HTMLAudioElement | undefined
let attempt = 0
export function Listen({
  voice,
  file,
  generated,
  preview = true,
  term,
  iconOnly,
  automatic,
  label,
  phrase,
  msg,
}: {
  file: string
  voice?: string
  generated?: number
  term?: string
  iconOnly?: boolean
  automatic?: boolean
  preview?: boolean
  label: string
  phrase: string
  msg: (s: string) => void
}) {
  const [manualState, update] = useState<'idle' | 'loading' | 'playing'>('idle')
  const state = automatic ? 'playing' : manualState
  const [origin, setOrigin] = useState('')
  const previous = useRef({ term, phrase, voice })
  const own = useRef(0)
  useEffect(() => {
    setOrigin('')
    update('idle')
    const old = previous.current
    previous.current = { term, phrase, voice }
    // Only audition explicit voice changes for the same word, after React
    // has committed the new choice and cancelled the preceding request.
    if (preview && old.term === term && old.phrase === phrase && old.voice !== voice) void play(true)
    return () => {
      if (own.current && own.current === attempt) {
        attempt++
        pauseMedia(playing)
      }
      own.current = 0
    }
  }, [file, phrase, term, voice])
  async function play(audition = false) {
    const pause = !audition && (state === 'playing' || automatic)
    const request = ++attempt
    own.current = request
    pauseMedia(playing)
    if (pause) {
      update('idle')
      return
    }
    try {
      update('loading')
      let native = generated ? '' : file
      if (!native && !term && phrase.trim()) native = await speak(phrase)
      if (!native && term) {
        native =
          (await call<string | null>('pronunciation', { term, reading: phrase, voice }).catch(
            () => null,
          )) || ''
        if (voice && !native) throw new Error('A gravação selecionada não está disponível.')
      }
      if (request !== attempt) {
        if (own.current === request) update('idle')
        return
      }
      if (!native) throw new Error('Gravação indisponível.')
      const path = native
      if (request !== attempt) {
        if (own.current === request) update('idle')
        return
      }
      if (term) setOrigin('Gravação')
      const audio = new Audio()
      audio.crossOrigin='anonymous'
      audio.src=url(path)
      normalizePlayback(audio)
      playing = audio
      audio.onpause = audio.onended = () => {
        if (own.current === request) update('idle')
      }
      audio.onplaying = () => {
        if (request === attempt) update('playing')
      }
      await prepareSpeech(audio)
      if (request !== attempt) return
      await playMedia(audio, true)
    } catch (e) {
      if (own.current !== request) return
      update('idle')
      if (request !== attempt) return
      msg(notifyError(e))
    }
  }
  if (!term && !file && !phrase.trim()) return null
  const tts=!term && (!!generated || !file)
  if (iconOnly)
    return (
      <button
        type="button"
        className={'listen lexiconbutton ' + state + (tts?' tts-audio':'')}
        aria-label={tts?'Ouvir frase com '+credit(voiceId()):'Ouvir ' + label}
        title={
          state === 'playing'
            ? 'Pausar'
            : tts ? 'Ler em japonês · '+credit(voiceId()) : label === 'Palavra' || label === 'Frase'
              ? 'Ouvir ' + label.toLowerCase() + (origin ? ' · ' + origin : '')
              : (origin || 'Ouvir pronúncia') + (label === 'Pronúncia' ? ' · P' : '')
        }
        onClick={() => play()}
        disabled={state === 'loading'}
      >
        {state === 'playing' ? (
          <Pause />
        ) : state === 'loading' ? (
          <LoaderCircle className="popspin" />
        ) : (
          <Volume2 />
        )}
      </button>
    )
  return (
    <button type="button"
      disabled={state === 'loading'}
      className={'listen ' + state + ' ' + (label === 'Frase' ? 'coral' : '')}
      onClick={() => play()}
      title={term ? 'Ouvir pronúncia' + (label === 'Pronúncia' ? ' · P' : '') : label}
      aria-label={'Ouvir ' + label}
    >
      <Volume2 />
      {label}
      <small>{state === 'loading' ? 'Preparando…' : state === 'playing' ? 'Pausar' : origin}</small>
    </button>
  )
}
// Both tracks share one focus claim, so a paused film cannot resume between them.
function useAnswerAudio(enabled: boolean, card: Card, ex?: Example) {
  const [track, setTrack] = useState<'word' | 'sentence'>()
  const first = useRef(ex?.id)
  useEffect(() => {
    if (!enabled || first.current !== ex?.id) return
    const request = ++attempt
    pauseMedia(playing)
    const audio = new Audio()
    audio.crossOrigin='anonymous'
    normalizePlayback(audio)
    playing = audio
    const original = (!ex?.synth || ex?.tts) && ex?.voice
    const synthetic = !original && ex?.sentence && localStorage.getItem('nagi.autoVoice')==='yes'
      ? speak(ex.sentence).catch(()=>null) : undefined
    let closed = false
    const current = () => !closed && request === attempt
    function close() {
      if (closed) return
      closed = true
      audio.onended = audio.onerror = audio.onpause = null
      pauseMedia(audio)
      setTrack(undefined)
    }
    audio.onpause = () => {
      if (!audio.ended && !audio.error) close()
    }
    async function start() {
      const word =
        (!card.word_synth && card.word_audio) ||
        (await call<string | null>('pronunciation', {
          term: card.term,
          reading: card.reading || card.term,
        }).catch(() => null))
      if (!current()) return
      let claimed = false
      async function nextSentence() {
        const path=original || await synthetic
        if(!current())return
        if(path) await play(path,'sentence')
        else close()
      }
      async function play(path: string, kind: 'word' | 'sentence') {
        if (!current()) return
        let advanced = false
        function advance() {
          if (advanced || closed) return
          advanced = true
          if (current() && kind === 'word') { void nextSentence() }
          else close()
        }
        audio.onended = advance
        audio.onerror = advance
        setTrack(kind)
        try {
          audio.src = url(path)
          await prepareSpeech(audio)
          if (!current() || advanced) return
          if (claimed) await audio.play()
          else {
            await playMedia(audio, true, true)
            claimed = true
          }
        } catch {
          advance()
        }
      }
      if (word) await play(word, 'word')
      else await nextSentence()
    }
    void start()
    return close
  }, [enabled, card.id, ex?.id])
  return track
}

export function Flash({
  card,
  db,
  msg,
  start = 0,
  browse,
  sequence,
  autoplay = false,
  subset,
}: {
  card: Card
  db: Data
  msg: (s: string) => void
  start?: number
  browse: Browse
  autoplay?: boolean
  subset?: Example[]
  sequence?: { index: number; total: number; pick: (n: number) => void }
}) {
  const items = subset ?? db.examples.filter((e) => e.card === card.id)
  const [n, pick] = useState(start)
  const [zoom, enlarge] = useState(false)
  const at = items.length ? n % items.length : 0
  const page = sequence?.index ?? at,
    total = sequence?.total ?? items.length
  const turn = sequence?.pick ?? pick
  const [revealed, reveal] = useState<string>()
  const ex = items[at]
  const masked = (ex?.id || card.id) !== revealed
  const work =
    ex && (db.works.find((w) => w.id === ex.work) || db.sources?.find((w) => w.id === ex.work))
  const pic = ex?.image ? url(ex.image) : undefined
  const art = pic ? (
    <img className={work?.kind==='Mangá'?'manga-frame':undefined} src={pic} alt="Imagem do trecho" />
  ) : work && (work.cover || work.autoCover) ? (
    <Artwork work={work} />
  ) : null
  const grammar = card.kind === 'grammar'
  const vocabulary = standardVocabulary(card)
  const automatic = useAnswerAudio(autoplay && !grammar && card.anki !== 'writing', card, ex)
  return (
    <CardFrame key={card.deck} deck={card.deck}>
      {(look) => {
        const hidden = masked && (look.blur || /\bnsfw\b/i.test(card.labels || ''))
        return (
          <>
            {grammar ? (
              <GrammarInfo
                key={'grammar:' + card.id}
                card={card}
                sentence={ex?.sentence}
                translate={look.translation}
              />
            ) : (
              <div className={'card-hero' + (look.layout === 'texto' || !art ? ' plain' : '')}>
                <div className="card-term">
                  {look.reading && card.reading !== card.term && (
                    <div lang="ja" className="card-kana">
                      {card.reading}
                    </div>
                  )}
                  <div className="term-row">
                    <LinkedTerm card={card} browse={browse} />
                    <Listen
                      iconOnly
                      automatic={automatic === 'word'}
                      file={card.word_audio}
                      term={card.term}
                      label="Palavra"
                      generated={card.word_synth}
                      phrase={card.reading || card.term}
                      msg={msg}
                    />
                  </div>
                  {look.pitch && <Frequency term={card.term} reading={card.reading} mode="pitch" />}
                </div>
                {look.layout !== 'texto' && art && (
                  <button
                    className={'card-photo' + (hidden ? ' concealed' : '')}
                    title={hidden ? 'Revelar imagem' : 'Ampliar imagem'}
                    aria-label={hidden ? 'Revelar imagem' : 'Ampliar imagem'}
                    onClick={() => (hidden ? reveal(ex?.id || card.id) : enlarge(true))}
                  >
                    {art}
                    <Maximize2 />
                  </button>
                )}
              </div>
            )}
            {ex && (
              <div className="card-example">
                <div className="card-sentence">
                  <High ex={ex} />
                  <Listen
                    iconOnly
                    automatic={automatic === 'sentence'}
                    file={ex.voice}
                    generated={ex.tts ? 0 : ex.synth || (!ex.voice ? 1 : 0)}
                    label={ex.tts ? 'Frase · '+credit(ex.tts) : 'Frase'}
                    phrase={ex.sentence}
                    msg={msg}
                  />
                </div>
                {look.translation && ex.translation && <p>{ex.translation}</p>}
                {((look.source && work && !grammar && !vocabulary) || total > 1) && (
                  <div className="card-citation">
                    {look.source && !grammar && !vocabulary && work && (
                      <span className="card-source" dir="auto">{cardCitation(work)}</span>
                    )}
                    {total > 1 && (
                      <div className="card-paging">
                        <button
                          title="Exemplo anterior"
                          aria-label="Exemplo anterior"
                          onClick={() => turn((page + total - 1) % total)}
                        >
                          <ChevronLeft />
                        </button>
                        <small>
                          {page + 1} / {total}
                        </small>
                        <button
                          title="Próximo exemplo"
                          aria-label="Próximo exemplo"
                          onClick={() => turn((page + 1) % total)}
                        >
                          <ChevronRight />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="card-gloss">
              {!grammar && (
                <>
                  <div className="gloss-labels">
                    <span>{vocabulary && (!card.source || card.source==='Anki · Ankidrone Essentials V9') ? 'Nagi · Vocabulário' : card.source || 'Pessoal'}</span>
                    {card.level && <b title={card.levelEstimated?'Nível estimado':undefined}>{card.levelEstimated?'≈':''}{card.level}</b>}
                    <small>{mastery(card)}</small>
                  </div>
                  {renderRich(card.definitionRich)??<GlossText value={card.definition} />}
                </>
              )}
              {look.memo && card.memo && <div className="study-memo">{renderRich(card.memoRich)??card.memo}</div>}
              {ex && card.anki && !vocabulary && !grammar && (
                <AnkiDetail key={card.id} card={card} example={ex} />
              )}
              {!grammar && look.frequencies && (
                <Frequency term={card.term} reading={card.reading} mode="freq" />
              )}
            </div>
            <Connections db={db} card={card} browse={browse} showLinks={look.links} />
            {zoom && (
              <Modal title={work?.title || card.term} close={() => enlarge(false)} wide>
                <div className="art-inspect">{art}</div>
              </Modal>
            )}
          </>
        )
      }}
    </CardFrame>
  )
}
export function CaptureDialog({
  initialRef,
  panelDraft,
  cap,
  close,
  api,
  anchor,
  reviewRange,
}: {
  initialRef?: string
  reviewRange?: Range
  panelDraft?: PanelDraft
  cap: Capture
  close: () => void
  api: Services
  anchor?: HTMLElement
}) {
  const [quick, showQuick] = useState(true)
  const savingRef = useRef(false)
  const { refresh, msg } = api
  const [matching, setMatching] = useState<Pick<Data,'cards'|'examples'|'deckNames'>>()
  const db = matching ? { ...api.db, ...matching } : api.db
  const [sentence, setSentence] = useState(cap.sentence),
    [q, query] = useState(cap.lookup || cap.target),
    [results, found] = useState<Entry[]>([]),
    [chosen, select] = useState<Entry | null>(null)
  const [term, setTerm] = useState(''),
    [reading, setRead] = useState(''),
    [def, define] = useState(''),
    [deck, setDeck] = useState(localStorage.getItem('nagi.deck') || 'Imersão'),
    [target, highlight] = useState(cap.target),
    [offset, setOffset] = useState(cap.offset16)
  const [kind, type] = useState('term'),
    [wordFile, word] = useState(''),
    [enhanceVoice, enhance] = useState(() => localStorage.getItem('nagi.voice.clips') === 'on'),
    [phraseFile, phrase] = useState(''),
    [selected, link] = useState(''),
    [saving, busy] = useState(false),
    [err, error] = useState('')
  const [labels, addLabels] = useState('')
  const [adjustments,prepare]=useState<Adjustments>()
  const [crop,adjustCrop]=useState<{rect:Bounds;image:string}>()
  const mediaControl=panelDraft?<PanelControl draft={panelDraft} image={crop?.image??cap.image??''}
    bounds={crop?.rect??panelDraft.suggested} disabled={saving}
    commit={(rect,image)=>{adjustCrop({rect,image});prepare(undefined);art('')}}/>:null
  const [ready, setReady] = useState(false)
  const [imageFile, art] = useState(''),
    [patterns, setPatterns] = useState<{ term: string }[]>([]),
    [grammar, limit] = useState(!!cap.grammar)
  useEffect(() => {
    let mounted = true
    call<{ term: string }[]>('patterns')
      .then((rows) => {
        if (mounted) setPatterns(rows)
      })
      .catch((e) => error(notifyError(e)))
    return () => {
      mounted = false
    }
  }, [])
  const browser = useEntry(
    useMemo(() => (grammar ? results.filter((e) => e.kind === 'grammar') : results), [results, grammar]),
  )
  const editor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (quick) return
    const frame = requestAnimationFrame(() => {
      const el = editor.current
      const row = el?.querySelector<HTMLElement>('.picked .popdef')
      if (el && row)
        el.scrollTop =
          row.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 3
    })
    return () => cancelAnimationFrame(frame)
  }, [quick])
  const foundPatterns = grammarIndex(patterns)(sentence).slice(0, 6)
  function chooseEntry(e: Entry) {
    select(
      e.voice || chosen?.term !== e.term || chosen.reading !== e.reading
        ? e
        : { ...e, voice: chosen.voice },
    )
    setTerm(e.term)
    setRead(e.reading || e.term)
    define(e.definition)
    type(e.kind === 'grammar' ? 'grammar' : 'term')
    link('')
    if (e.surface && !grammar && !cap.lookup && sentence.includes(e.surface)) {
      highlight(e.surface)
      if (!sentence.startsWith(e.surface, offset)) setOffset(sentence.indexOf(e.surface))
    }
  }
  useEffect(() => {
    let alive = true
    setReady(false)
    const t = setTimeout(
      () => {
        if (!q) {
          found([])
          setReady(true)
          return
        }
        const prefix =
          !cap.lookup &&
          !grammar &&
          Array.from(q).length === 1 &&
          q === cap.target &&
          sentence.startsWith(q, offset)
        const s = prefix ? Array.from(sentence.slice(offset)).slice(0, 22).join('') : q
        call<Entry[]>('lookup', { query: s, prefix })
          .then(async (list) => {
            if (!alive) return
            if (api.db.readerSession) {
              const terms = [...new Set([q, term, ...list.map(row=>row.term)].filter(Boolean))]
              const result = await call<{cards:Data['cards'];examples:Data['examples'];decks:{deck:string}[]}>(
                'readerTerms', {work:cap.work.id,terms})
              if (!alive) return
              setMatching({cards:result.cards,examples:result.examples,deckNames:result.decks.map(d=>d.deck)})
            }
            if (alive) {
              found(senses(list))
              setReady(true)
              if (!chosen && list.length && list[0].surface && prefix) highlight(list[0].surface)
            }
          })
          .catch((e) => {
            if (alive) {
              error(notifyError(e))
              setReady(true)
            }
          })
      },
      quick ? 0 : 145,
    )
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q, sentence, grammar, api.db.readerSession ? api.db : undefined, api.db.readerSession ? term : ''])
  const matches = db.cards.filter(
    (c) => c.deck === deck && c.term === term && c.reading === reading && c.kind === kind,
  )
  const at = sentence.startsWith(target, offset) ? offset : sentence.indexOf(target)
  const manual: Entry = {
    term: target,
    reading: '',
    definition: '',
    kind: 'term',
    source: 'Pessoal',
    ref: '',
  }
  async function save(entry?: Entry) {
    if (savingRef.current) return
    const selection = entry || chosen
    if (
      !selection ||
      (!entry &&
        (!sentence.trim() || !target || at < 0 || !term.trim() || !reading.trim() || !def.trim()))
    ) {
      error('Confira termo, leitura, significado e o trecho destacado na frase.')
      return
    }
    error('')
    busy(true)
    savingRef.current = true
    try {
      const result = await call<{ created: boolean; missing: boolean; duplicate: boolean; replayed?: boolean }>('capture', {
        ...cap,
        ...adjusted(cap,adjustments),
        enhanceVoice, isolateDialogue:enhanceVoice&&adjustments?.isolate,
        image: imageFile?'':adjustments?.image??crop?.image??cap.image,
        work: cap.work.id,
        target,
        offset16: at,
        term,
        reading,
        sentence,
        deck,
        kind,
        definition: def,
        source: selection.source,
        ref: selection.ref,
        voice:
          entry || (term === selection.term && reading === selection.reading)
            ? selection.voice
            : undefined,
        card: entry
          ? destination(db.cards, db.examples, cap, entryContext(cap, entry, target, at, grammar), deck)
              .card?.id || ''
          : matches.some((c) => c.id === selected)
            ? selected
            : '',
        labels,
        wordFile,
        phraseFile,
        imageFile,
        ...(entry ? entryContext(cap, entry, target, at, grammar) : {}),
      })
      await refresh()
      msg(
        result.replayed ? 'Captura confirmada. O exemplo já foi salvo.' : result.duplicate
          ? 'Este exemplo já está no cartão.'
          : (result.created ? 'Cartão criado' : 'Exemplo adicionado') +
              (result.missing ? ' · Áudio pendente' : ''),
      )
      close()
    } catch (e) {
      error(notifyError(e))
    } finally {
      savingRef.current = false
      busy(false)
    }
  }
  if (quick)
    return (
      <MiningPopup
        initialRef={initialRef}
        mediaControl={mediaControl}
        refresh={refresh}
        cap={cap}
        anchor={anchor}
        reviewRange={reviewRange}
        db={db}
        ready={ready}
        rows={results}
        target={target}
        at={Math.max(0, at)}
        patterns={foundPatterns}
        grammar={grammar}
        deck={deck}
        setDeck={setDeck}
        busy={saving}
        error={err}
        report={error}
        close={() => {
          if (!savingRef.current) close()
        }}
        save={save}
        switchTerm={(pattern) => {
          const next = pattern?.term || cap.lookup || cap.target
          const restricted = !!pattern || !!cap.grammar
          if (next !== q || restricted !== grammar) {
            setReady(false)
            found([])
          }
          query(next)
          limit(restricted)
          highlight(pattern?.surface || cap.target)
          setOffset(pattern?.at ?? cap.offset16)
        }}
        edit={(entry) => {
          if (entry) {
            chooseEntry(entry)
          }
          showQuick(false)
        }}
      />
    )
  return (
    <Modal
      wide
      title="Criar cartão"
      close={() => {
        if (!saving) close()
      }}
    >
      <div className="context">
        <High ex={{ sentence, target: at < 0 ? '' : target, offset16: Math.max(0, at) }} />
      </div>
      {mediaControl}
      <ClipAdjust cap={cap} image={crop?.image??cap.image} kind={db.works.find(w=>w.id===cap.work.id)?.kind??''}
        enhance={enhanceVoice} commit={v=>{
          prepare(v??undefined)
          if(v?.image)art('')
          if(v&&v.end>v.start)phrase('')
          enhance(v?.enhance??(localStorage.getItem('nagi.voice.clips')==='on'))
        }}/>
      <div className="formgrid">
        <div className="stack">
          <label>
            Consultar no dicionário
            <input
              value={q}
              onChange={(e) => {
                query(e.target.value)
                browser.reset()
                limit(false)
                found([])
                select(null)
                link('')
              }}
              placeholder="Termo em japonês"
            />
          </label>
          {foundPatterns.length > 0 && (
            <div className="patterns">
              <small>Possível gramática</small>
              {foundPatterns.map(({ term, surface, at: pos }) => (
                <button
                  className="tag"
                  key={term + pos}
                  onClick={() => {
                    limit(true)
                    select(null)
                    query(term)
                    browser.reset()
                    highlight(surface)
                    setOffset(pos)
                  }}
                >
                  {term}
                </button>
              ))}
              {grammar && (
                <button className="textbtn" onClick={() => limit(false)}>
                  Todos
                </button>
              )}
            </div>
          )}
          <div ref={editor} className="lookup fullentry" key={q}>
            <DictionaryFlow
              forms={browser.forms}
              firstHeading
              selected={chosen || undefined}
              disabled={saving}
              choose={chooseEntry}
            />
            {!browser.items.length && (
              <p className="faint">
                {!ready ? 'Consultando…' : 'Sem resultados. Digite o termo ou cadastre a definição.'}
              </p>
            )}
          </div>
          <button className="secondary" onClick={() => chooseEntry(manual)}>
            <Plus />
            Definição pessoal
          </button>
        </div>
        {!chosen ? (
          <div className="placeholder">
            <BookOpen />
            <h3>Escolha o significado</h3>
            <p>
              Selecione a definição que corresponde à frase. Você poderá conferir o destaque e os áudios
              antes de salvar.
            </p>
          </div>
        ) : (
          <div className="stack">
            <div className="two">
              <label>
                Termo
                <input
                  value={term}
                  onChange={(e) => {
                    setTerm(e.target.value)
                    link('')
                  }}
                />
              </label>
              <label>
                Leitura
                <input
                  value={reading}
                  onChange={(e) => {
                    setRead(e.target.value)
                    link('')
                  }}
                />
              </label>
            </div>
            <label>
              Significado · {shortName(matches.find((c) => c.id === selected)?.source || chosen.source)}
              <textarea
                value={def}
                onChange={(e) => {
                  define(e.target.value)
                  link('')
                }}
              />
            </label>
            {matches.length > 0 && (
              <label>
                Significados já salvos
                <select
                  value={selected}
                  onChange={(e) => {
                    link(e.target.value)
                    const m = matches.find((c) => c.id === e.target.value)
                    define(m?.definition ?? chosen.definition)
                  }}
                >
                  <option value="">Associar pela definição escolhida</option>
                  {matches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {shortName(c.source)} · {c.definition.replace(/\s+/gu, ' ').slice(0, 74)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="two">
              <label>
                Na frase
                <input value={target} onChange={(e) => highlight(e.target.value)} />
              </label>
              <label>
                Tipo
                <select
                  value={kind}
                  onChange={(e) => {
                    type(e.target.value)
                    link('')
                  }}
                >
                  <option value="term">Vocabulário</option>
                  <option value="grammar">Gramática</option>
                </select>
              </label>
            </div>
            <Frequency term={term} reading={reading} />
            <label>
              Baralho
              <input
                list="decknames"
                value={deck}
                onChange={(e) => {
                  link('')
                  setDeck(e.target.value)
                }}
              />
            </label>
            <details>
              <summary>Frase, etiquetas, imagem e gravações</summary>
              <label>
                Etiquetas, separadas por vírgula
                <input value={labels} onChange={(e) => addLabels(e.target.value)} />
              </label>
              <label>
                Frase
                <textarea
                  value={sentence}
                  onChange={(e) => {
                    setSentence(e.target.value)
                    setOffset(0)
                  }}
                />
              </label>
              <button
                className="textbtn"
                onClick={async () => art((await choose(['png', 'jpg', 'jpeg', 'webp'])) || '')}
              >
                Imagem · {imageFile ? base(imageFile) : 'Escolher imagem da obra'}
              </button>
              <button className="textbtn" onClick={async () => word((await choose(voices)) || '')}>
                Palavra · {wordFile ? base(wordFile) : 'Adicionar gravação'}
              </button>
              <button className="textbtn" onClick={async () => phrase((await choose(voices)) || '')}>
                Frase · {phraseFile ? base(phraseFile) : 'Adicionar gravação'}
              </button>
              {cap.end != null && !phraseFile && !adjustments && <label className="line">
                <input type="checkbox" checked={enhanceVoice} onChange={e=>enhance(e.target.checked)}/>
                Realçar voz no cartão
              </label>}
            </details>
          </div>
        )}
      </div>
      {err && <p className="error">{err}</p>}
      <footer>
        <button className="secondary" disabled={saving} onClick={close}>
          Cancelar
        </button>
        <button className="primary" disabled={!chosen || saving} onClick={() => save()}>
          <Plus />
          {saving ? 'Preparando mídias…' : selected ? 'Adicionar exemplo' : 'Salvar cartão'}
        </button>
      </footer>
    </Modal>
  )
}
