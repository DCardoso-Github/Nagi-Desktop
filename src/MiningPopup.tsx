import {mountRecall} from './recallPanel'
import {preferences,profileRows} from './recallTools'
import './languageLab.css'
import { deckGroups } from './deckGroups'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Plus,
  Layers,
  PenLine,
  X,
  LoaderCircle,
  Maximize2,
  Copy,
  ChevronDown,
  ArrowLeft,
  BookOpen,
  Languages,
  TextQuote,
  Minimize2,
  CornerDownLeft,
} from 'lucide-react'
import { call, notifyError, type Capture, type Data, type Entry } from './core'
import type { Phrase } from './language'
import { destination, entryContext, senses, wholeArticle } from './mining'
import { formLabel, positionPane } from './glossary'
import { Headword, DictionaryFlow, WordStats } from './GlossaryView'
import { High, Listen } from './ui'
import { cycle } from './senseNavigation'
import { ReadingPicker, VoicePicker, useEntry } from './DictionaryEntry'
import { usePronunciation } from './usePronunciation'
import './mining.css'
import { Type } from 'lucide-react'
import { LookPanel, styleLook, useLook } from './Appearance'

type Props = {
  initialRef?: string
  mediaControl?: import('react').ReactNode
  refresh: () => Promise<void>
  cap: Capture
  anchor?: HTMLElement
  reviewRange?: Range
  db: Data
  rows: Entry[]
  ready: boolean
  error: string
  report: (s: string) => void
  grammar: boolean
  patterns: Phrase[]
  switchTerm: (item?: Phrase) => void
  target: string
  at: number
  deck: string
  setDeck: (s: string) => void
  busy: boolean
  save: (e: Entry) => void
  edit: (e?: Entry) => void
  close: () => void
}
type SideLookup = { id: number; query: string; entries: Entry[]; busy: boolean; error?: string }
export function MiningPopup(props: Props) {
  const [look, patch] = useLook('dictionary')
  const [styling, customize] = useState(false)
  const { anchor, reviewRange, busy, close, at, target } = props
  const box = useRef<HTMLDivElement>(null)
  const [side, stack] = useState<SideLookup[]>([]),
    serial = useRef(0)
  const [wide, toggle] = useState(() => localStorage.getItem('nagi.largeEntry') === 'yes')
  const [length, highlight] = useState(target.length)
  const goBack = () => {
    if (!busy) side.length ? stack((prev) => prev.slice(0, -1)) : close()
  }
  function resize() {
    localStorage.setItem('nagi.largeEntry', wide ? 'no' : 'yes')
    toggle(!wide)
  }
  async function lookup(query: string) {
    if (!query || busy || side.length >= 5) return
    const id = ++serial.current
    stack((prev) => [...prev, { id, query, entries: [], busy: true }])
    try {
      const entries = senses(await call<Entry[]>('lookup', { query, prefix: true }))
      stack((prev) => prev.map((item) => (item.id === id ? { ...item, entries, busy: false } : item)))
    } catch (e) {
      stack((prev) =>
        prev.map((item) => (item.id === id ? { ...item, error: notifyError(e), busy: false } : item)),
      )
    }
  }
  useLayoutEffect(() => {
    const el = box.current!
    const nodes = Array.from(
      (anchor?.closest('.jtext') ?? anchor?.parentElement)?.querySelectorAll<HTMLElement>('[data-character]') || [],
    ).filter((s) => Number(s.dataset.character) >= at && Number(s.dataset.character) < at + length)
    const novel = anchor?.closest('.readingtext')
    const vertical = !!novel?.classList.contains('vertical')
    nodes.forEach((s) => s.classList.add('found-word'))
    function place() {
      const rects = nodes.map((s) => s.getBoundingClientRect())
      if (novel) {
        // Logical edges keep a single rounded wash across adjacent glyphs,
        // including ruby. Start a new fragment only on a new line or column.
        const breaks = rects.map((b, i) => {
          const prev = rects[i - 1]
          return !prev || (vertical ? b.top < prev.top : b.left < prev.left)
        })
        nodes.forEach((s, i) => {
          s.classList.toggle('found-start', breaks[i])
          s.classList.toggle('found-end', i === nodes.length - 1 || breaks[i + 1])
        })
      }
      const from =
        reviewRange?.getBoundingClientRect() ??
        (anchor?.isConnected ? anchor.getBoundingClientRect() : undefined)
      const bounds = from
        ? rects.reduce(
            (r, b) => {
              if (!novel && (Math.abs(from!.top - b.top) > 90 || Math.abs(from!.left - b.left) > 360)) return r
              return {
                left: Math.min(b.left, r.left),
                right: Math.max(b.right, r.right),
                top: Math.min(b.top, r.top),
                bottom: Math.max(b.bottom, r.bottom),
              }
            },
            { left: from.left, right: from.right, top: from.top, bottom: from.bottom },
          )
        : undefined
      const pos = positionPane(innerWidth, innerHeight, wide, bounds, vertical)
      Object.assign(el.style, {
        left: pos.left + 'px',
        top: pos.top + 'px',
        width: pos.width + 'px',
        height: pos.height + 'px',
      })
    }
    const onScroll = (e: Event) => {
      if (!el.contains(e.target as Node)) place()
    }
    place()
    window.addEventListener('resize', place)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      nodes.forEach((s) => s.classList.remove('found-word', 'found-start', 'found-end'))
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [anchor, reviewRange, at, length, wide])
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (document.querySelector('.panel-adjust')) return
      if (!box.current?.contains(e.target as Node)) {
        if (busy) {
          e.preventDefault()
          e.stopPropagation()
          return
        }
        close()
      }
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [busy, close])
  const history = [undefined, ...side]
  return createPortal(
    <div
      role="dialog"
      aria-label="Dicionário rápido"
      aria-busy={busy}
      className={reviewRange ? 'minipop review-dictionary' : 'minipop'}
      data-palette={look.theme}
      style={styleLook(look)}
      ref={box}
      tabIndex={-1}
    >
      {history.map((node, i) => (
        <Pane
          key={node?.id || 'source'}
          {...props}
          nested={node}
          active={i === side.length}
          wide={wide}
          resize={resize}
          back={goBack}
          lookup={side.length < 5 ? lookup : undefined}
          highlight={highlight}
          appearance={() => customize(true)}
          styling={styling}
        />
      ))}
      {styling && (
        <section
          className="lex-look"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              customize(false)
            }
          }}
        >
          <div className="look-title">
            <b>Aparência do dicionário</b>
            <button
              autoFocus
              className="lexiconbutton"
              aria-label="Voltar às definições"
              onClick={() => customize(false)}
            >
              <X />
            </button>
          </div>
          <LookPanel target="dictionary" look={look} patch={patch} />
        </section>
      )}
    </div>,
    document.body,
  )
}

function Pane({
  initialRef,
  mediaControl,
  reviewRange,
  cap,
  db,
  rows,
  ready,
  error,
  report,
  grammar,
  patterns,
  switchTerm,
  target,
  at,
  deck,
  setDeck,
  busy,
  save,
  edit,
  close,
  nested,
  active,
  wide,
  resize,
  back,
  lookup,
  highlight,
  appearance,
  styling,
}: Props & {
  appearance: () => void
  styling: boolean
  nested?: SideLookup
  active: boolean
  wide: boolean
  resize: () => void
  back: () => void
  lookup?: (q: string) => void
  highlight: (n: number) => void
}) {
  const panel = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const [profile,changeProfile]=useState(()=>preferences(localStorage).profile)
  const recall=useRef<HTMLDivElement>(null)
  const baseRows=useMemo(()=>nested?nested.entries:rows.filter(e=>!grammar||e.kind==='grammar'),[nested,rows,grammar])
  const filtered=useMemo(()=>profileRows(baseRows,profile),[baseRows,profile])
  const entries=filtered.length?filtered:baseRows
  const view = useEntry(entries, nested ? '' : initialRef)
  const { forms, form, groups, groupIndex, items, current, pick } = view
  const spans = useMemo(() => {
    const matches = new Map<string, Entry>()
    for (const f of forms) {
      if (f.surface && !matches.has(f.surface)) matches.set(f.surface, f.sources[0].items[0])
    }
    return Array.from(matches)
  }, [forms])
  const [single, setSingle] = useState(nested ? '' : initialRef || '')
  const specific = !!current && current.ref === single
  const chosen = useMemo(
    () => (!current || specific ? current : wholeArticle(groups[groupIndex].source.items)),
    [current, specific, groups, groupIndex],
  )
  const choose = useCallback(
    (entry: Entry, jump?: 'sense' | 'source' | 'form') => {
      setSingle(jump === 'source' || jump === 'form' ? '' : entry.ref)
      pick(entry)
      report('')
      if (!jump) return
      requestAnimationFrame(() => {
        const row = list.current?.querySelectorAll<HTMLElement>('.popdef')[items.indexOf(entry)]
        if (!row) return
        row.focus({ preventScroll: true })
        const target = jump === 'sense' ? row : row.closest(jump === 'form' ? '.lexform' : '.lexsource')
        target?.scrollIntoView({ block: jump === 'sense' ? 'nearest' : 'start' })
      })
    },
    [pick, report, items],
  )
  function moveSource(step: number) {
    const next = cycle(groups, groupIndex, step)
    if (next) choose(next.source.items[0], 'source')
  }
  function moveSense(step: number) {
    const next = cycle(items, items.indexOf(current), step)
    if (next) choose(next, 'sense')
  }
  const context = (entry: Entry) => entryContext(cap, entry, target, at, grammar)
  const localCards = useMemo(() => {
    const byTerm = new Map<string, Data['cards']>()
    for (const card of db.cards) {
      if (!byTerm.has(card.term)) byTerm.set(card.term, [])
      byTerm.get(card.term)!.push(card)
    }
    return byTerm
  }, [db.cards])
  const getDest = (e: Entry) =>
    destination(localCards.get(e.term) || [], db.examples, cap, context(e), deck)
  const readOnly = !!reviewRange || !!nested
  const match = !readOnly && chosen ? getDest(chosen) : null
  const text = nested ? current?.surface || nested.query : current ? context(current).target : target
  const word = current?.term || text,
    read = current?.kind === 'kanji' ? word : form?.reading || word
  useEffect(()=>{
    if(!active||!current||!recall.current||!panel.current)return
    const host=panel.current
    const dispose=mountRecall(recall.current,{term:word,surface:text,reading:current.reading,kind:current.kind,work:nested?'':cap.work.id,
      cards:db.cards,examples:db.examples,change:changeProfile,mask:v=>host.classList.toggle('recall-blind',v)})
    return ()=>{dispose();host.classList.remove('recall-blind')}
  },[word,text,cap.work.id,profile,active,!!current,db.cards,db.examples,nested])
  const savedVoice = match?.card && !match.card.word_synth && match.card.word_audio
  const audio = usePronunciation(
    word,
    read,
    !!(active && current && current.kind !== 'kanji'),
    !!savedVoice,
  )
  const label = formLabel(text, word)
  const contextLine = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const line = contextLine.current,
      mark = line?.querySelector('mark')
    if (line && mark) {
      const left =
        mark.getBoundingClientRect().left - line.getBoundingClientRect().left + line.scrollLeft
      line.scrollLeft = Math.max(0, left - line.clientWidth / 2 + mark.clientWidth / 2)
    }
  }, [text, active, wide])
  const loading = nested ? nested.busy : !ready
  const decks = [...new Set(['Imersão', deck, ...(db.deckNames ?? deckGroups(db).names)])]
  const locked = busy || !active
  const message = nested?.error || error
  useLayoutEffect(() => {
    if (!nested) highlight(text.length)
  }, [text, highlight, nested])
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(t)
  }, [copied])
  useEffect(() => {
    setCopied(false)
  }, [word])
  useEffect(() => {
    if (!active) return
    function key(e: KeyboardEvent) {
      if (e.isComposing || document.querySelector('.panel-adjust')) return
      if (panel.current?.closest('.minipop')?.querySelector('.lex-look')) {
        if (e.key === 'Escape' && !document.querySelector('select:open')) {
          e.preventDefault()
          e.stopPropagation()
          panel.current
            .closest('.minipop')
            ?.querySelector<HTMLButtonElement>('.look-title button')
            ?.click()
        }
        return
      }
      // In a customizable select WebView2 dispatches keys to the option itself.
      // Keep Escape, arrows and Enter inside the native picker until it closes.
      if (panel.current?.querySelector('select:open')) {
        e.stopPropagation()
        return
      }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        back()
        return
      }
      if (
        locked ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.matches('input,textarea'))
      )
        return
      if (e.target instanceof Element&&e.target.closest('.recall'))return
      if (e.code==='KeyR'&&current){
        e.preventDefault()
        recall.current?.querySelector<HTMLButtonElement>('.recall-row button')?.click()
        return
      }
      if (items.length && ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') moveSource(e.key === 'ArrowLeft' ? -1 : 1)
        else moveSense(e.key === 'ArrowUp' ? -1 : 1)
      } else if (e.code === 'KeyP' && current) {
        e.preventDefault()
        panel.current?.querySelector<HTMLButtonElement>('.lextop .listen')?.click()
      } else if (
        e.key === 'Enter' &&
        current &&
        !readOnly &&
        !match?.saved &&
        !(
          e.target instanceof HTMLElement &&
          panel.current?.contains(e.target) &&
          e.target.closest('button,summary')
        )
      ) {
        e.preventDefault()
        e.stopPropagation()
        save(audio.apply(chosen))
      }
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  })
  const reset = () => {
    setSingle('')
    view.reset()
    list.current?.scrollTo(0, 0)
    report('')
  }
  const article = (
    <DictionaryFlow
      forms={forms}
      selected={specific ? current : undefined}
      full={
        readOnly
          ? undefined
          : (rows) => {
              const whole = wholeArticle(rows)
              const dest = getDest(whole)
              return (
                <button
                  type="button"
                  disabled={locked || dest.saved}
                  className="article-add"
                  title={dest.label + ' com todas as acepções de ' + whole.source}
                  aria-label={'Adicionar verbete completo · ' + whole.source + ' · ' + whole.term}
                  onClick={() => {
                    pick(rows[0])
                    setSingle('')
                    save(audio.apply(whole))
                  }}
                >
                  {dest.saved ? <Check /> : <Plus />} Verbete inteiro
                </button>
              )
            }
      }
      disabled={locked}
      choose={choose}
      lookup={lookup}
      audio={(f) => (
        <Listen
          file=""
          term={f.term}
          phrase={f.reading || f.term}
          voice={audio.choiceFor(f.term, f.reading || f.term)}
          preview={false}
          label={f.term + ' ' + f.reading}
          iconOnly
          msg={report}
        />
      )}
      action={
        readOnly
          ? undefined
          : (e, n) => {
              const dest = getDest(e)
              return (
                <button
                  className="popadd"
                  aria-label={dest.label + ' · ' + e.term + ' · ' + e.source + ' · ' + n}
                  disabled={locked || dest.saved}
                  title={
                    dest.label + ' · ' + e.term + ' · ' + n + (dest.card ? ' · ' + dest.card.deck : '')
                  }
                  onClick={() => {
                    choose(e)
                    save(audio.apply(e))
                  }}
                >
                  {dest.saved ? <Check /> : <Plus />}
                </button>
              )
            }
      }
    />
  )
  return (
    <div className="lexpane" ref={panel} hidden={!active} inert={styling}>
      <div className="lextop">
        <header>
          {nested && (
            <button
              className="lexiconbutton"
              aria-label="Voltar ao verbete"
              title="Voltar · Esc"
              onClick={back}
            >
              <ArrowLeft />
            </button>
          )}
          <div className="popword">
            <Headword term={word} reading={read} />
            {form && (
              <ReadingPicker
                forms={forms}
                disabled={locked}
                change={(key) => {
                  const next = forms.find((f) => f.key === key)
                  if (next) choose(next.sources[0].items[0], 'form')
                }}
              />
            )}
            {current?.level && <span className="lexlevel">{current.level}</span>}
            {current?.kind === 'grammar' && <span className="lexlevel">Gramática</span>}
          </div>
          <div className="lexactions">
            <button
              className="lexiconbutton"
              aria-label="Aparência do dicionário"
              title="Aparência do dicionário"
              onClick={appearance}
            >
              <Type />
            </button>
            {current && current.kind !== 'kanji' && active && (
              <div className="proncontrol">
                <Listen
                  file={audio.id ? '' : match?.card?.word_audio || ''}
                  voice={audio.id}
                  label="Pronúncia"
                  iconOnly
                  phrase={read}
                  term={word}
                  generated={match?.card?.word_synth}
                  msg={report}
                />
                <VoicePicker audio={audio} disabled={locked} />
              </div>
            )}
            <button
              title={copied ? 'Copiado' : 'Copiar termo'}
              aria-label="Copiar termo"
              className="lexiconbutton copyword"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(word)
                  setCopied(true)
                } catch (e) {
                  report(notifyError(e))
                }
              }}
            >
              {copied ? <Check /> : <Copy />}
            </button>
            <button
              className="lexiconbutton"
              title={wide ? 'Tamanho normal' : 'Ampliar verbete'}
              aria-label="Ampliar verbete"
              aria-pressed={wide}
              onClick={resize}
            >
              {wide ? <Minimize2 /> : <Maximize2 />}
            </button>
            <button
              className="lexiconbutton"
              aria-label="Fechar dicionário"
              disabled={busy}
              onClick={close}
              title="Fechar dicionário"
            >
              <X />
            </button>
          </div>
        </header>
        {spans.length > 1 && (
          <div role="group" aria-label="Trecho da consulta" className="lookup-spans">
            {spans.map(([surface, entry]) => (
              <button key={surface} type="button" lang="ja" disabled={locked}
                aria-pressed={surface === form?.surface} onClick={() => choose(entry, 'form')}>
                {surface}
              </button>
            ))}
          </div>
        )}
        {current && (
          <WordStats accent={audio.accent} key={word + ':' + read} term={word} reading={read} />
        )}
        {!nested && (
          <div className="popcontext">
            <TextQuote />
            <div ref={contextLine} title={cap.sentence}>
              <High ex={{ sentence: cap.sentence, offset16: at, target: text }} />
            </div>
            {!cap.cue && cap.end==null && <Listen iconOnly label="Frase" file="" phrase={cap.sentence} msg={report}/>}
            {label && <small title={text + ' → ' + word}>{label}</small>}
          </div>
        )}
        {!nested&&mediaControl}
      </div>
      <div className="poplist" ref={list}>
        {current&&<div ref={recall}/>}
        {!!baseRows.length&&!filtered.length&&<small>Sem resultado neste perfil. Exibindo as fontes ativas.</small>}
        {article}
        {!forms.length && (
          <div className="lexempty" role="status">
            {loading ? <LoaderCircle className="popspin" /> : <BookOpen />}
            <b>{loading ? 'Consultando…' : 'Nenhuma definição encontrada'}</b>
            {!loading && (
              <span>
                {readOnly
                  ? 'Volte ao verbete anterior ou tente outro termo.'
                  : 'Use Editar para pesquisar outra forma ou criar uma definição.'}
              </span>
            )}
          </div>
        )}
      </div>
      {!nested && (patterns.length > 0 || grammar) && (
        <div className="poppatterns">
          <Languages />
          {grammar ? (
            <button
              className="pattern"
              disabled={busy}
              onClick={() => {
                reset()
                switchTerm()
              }}
            >
              Voltar à palavra
            </button>
          ) : (
            <small>Gramática</small>
          )}
          {patterns.map((p) => (
            <button
              disabled={busy}
              className="pattern"
              key={p.term + p.at}
              onClick={() => {
                reset()
                switchTerm(p)
              }}
            >
              {p.surface}
            </button>
          ))}
        </div>
      )}
      {message && (
        <small className="error" role="alert">
          {message}
        </small>
      )}
      {!readOnly && current && (
        <div className="mine-choice">
          <span>
            {current.source} ·{' '}
            {specific
              ? 'Acepção ' + (groups[groupIndex].source.items.indexOf(current) + 1)
              : 'Verbete inteiro'}
          </span>
          {specific && <button onClick={() => setSingle('')}>Usar todas</button>}
          {groupIndex > 0 && <button onClick={reset}>Primeiro dicionário</button>}
        </div>
      )}
      {(!reviewRange || nested) && (
        <footer>
          {nested ? (
            <button className="editword" onClick={back}>
              <ArrowLeft /> Voltar ao verbete anterior
            </button>
          ) : (
            <>
              <label
                className="deckchoice"
                title={match?.card ? 'Baralho deste cartão' : 'Baralho de destino'}
              >
                <Layers />
                <select
                  aria-label="Baralho de destino"
                  disabled={busy}
                  value={match?.card?.deck || deck}
                  onChange={(e) => {
                    setDeck(e.target.value)
                    localStorage.setItem('nagi.deck', e.target.value)
                  }}
                >
                  {decks.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
                <ChevronDown />
              </label>
              <button
                className="editword"
                disabled={busy}
                onClick={() => edit(current ? audio.apply(chosen) : undefined)}
                title="Ajustar frase, baralho e mídias"
              >
                <PenLine />
                <span>Editar</span>
              </button>
              <button
                className="primary"
                disabled={!current || busy || match?.saved}
                onClick={() => save(audio.apply(chosen))}
                title={
                  current ? 'Salvar ' + current.term + ' · ' + current.source + ' · Enter' : undefined
                }
              >
                {busy ? <LoaderCircle className="popspin" /> : match?.saved ? <Check /> : <Plus />}
                {busy ? 'Preparando mídias…' : match?.label || 'Adicionar cartão'}
                {!busy && !match?.saved && <CornerDownLeft className="keyhint" />}
              </button>
            </>
          )}
        </footer>
      )}
    </div>
  )
}
