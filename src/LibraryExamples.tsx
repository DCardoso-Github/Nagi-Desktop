import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpenText, ChevronLeft, ChevronRight, Plus, Volume2 } from 'lucide-react'
import { call, time, notifyError, type Entry, type Capture, type Cue, type Card } from './core'
import { pauseMedia, playMedia } from './audioFocus'
import { alreadyAttached, reinforcement } from './practice'
import { wordKnowledge } from './jlpt'
import { rankSentences, readingAlias, searchStem, type Ranked, type Sentence } from './sentenceIndex'
import { initialTracks, loadTracks, type Stream } from './Tracks'
import { clipOrigin, clipWindow, joinedCues, speechMargins, validClip } from './subtitleRange'
import { activeRows, listeningCues, type ChapterSub, type SyncMeta } from './narration'
import { CaptureDialog, High, Modal, iconOf, type Services } from './ui'
import './libraryExamples.css'

type Passage = Sentence & {
  n?: number
  work: string
  title: string
  kind: string
  position: number
  fileRevision: string | null
  processingRevision: number
}

async function prepare(row: Ranked<Passage>, entry: Entry) {
  const cap: Capture = {
    captureId: crypto.randomUUID(), work: { id: row.work },
    sentence: row.body, target: row.surface, offset16: row.at,
    lookup: entry.term, pos: row.position, fileRevision: row.fileRevision,
    processingRevision: row.processingRevision,
  }
  if (row.kind === 'Mangá') return cap
  const notes = await call<{ items: {field:string; value:string}[] }>('annotations',{work:row.work})
  const info: {sync?: Cue[]; syncMeta?: SyncMeta} = Object.fromEntries(
    notes.items.filter(x => x.field === 'sync' || x.field === 'syncMeta')
      .map(x => [x.field, JSON.parse(x.value)]),
  )
  if (row.kind === 'Novel') {
    const cue = activeRows(info.sync, info.syncMeta)?.[row.line]
    return cue ? {...cap, audioStart:cue.s, end:cue.e} : cap
  }
  const source = await call<{
    sub?: string; streams?: Stream[]; external?: string; linked?: Cue[]; chapterSubs?: ChapterSub[]
  }>('openWork', {id:row.work})
  const cues = info.sync?.length ? info.sync : listeningCues(source)
  const span = joinedCues(cues,{anchor:row.line,edge:row.line})
  if (!span || span.cue.body !== row.body || Math.abs(span.cue.s-row.position) > .001)
    throw Error('A transcrição mudou. Processe a obra novamente para atualizar os exemplos.')
  // Use the indexed subtitle, even if another track is currently selected.
  const { audio, delay, sub } = initialTracks(source.streams || [],
    {...loadTracks(row.work),sub:undefined}, source.external)
  const clip = clipWindow(span.cue, delay, 0, 0)
  const origin = clipOrigin(cues,span,{track:audio, subtitle:sub, delay, ...speechMargins})
  if (!validClip(clip) || !validClip({...clip,s:origin.clip.start,e:origin.clip.end}))
    throw Error('Confira os tempos deste trecho no leitor antes de recortar.')
  return {...cap, ...origin, pos:clip.s, end:clip.e, audio}
}

export function SentenceChoices<T extends Sentence>({rows, choose, source, busy}: {
  rows: Ranked<T>[]
  choose: (row: Ranked<T>) => void
  source: (row: Ranked<T>) => React.ReactNode
  busy?: boolean
}) {
  const [only, filter] = useState(false)
  const [limit, more] = useState(12)
  const list = only ? rows.filter(r => r.plusOne) : rows
  return <section className="sentence-choices">
    <div className="line">
      <strong>{list.length} {list.length === 1 ? 'exemplo' : 'exemplos'}</strong>
      <button className={only ? 'active' : ''} aria-pressed={only} onClick={() => filter(!only)}>
        Só i+1 · {rows.filter(r => r.plusOne).length}
      </button>
    </div>
    <small>i+1 indica que só a palavra pesquisada parece nova. A estimativa considera suas leituras e palavras dominadas.</small>
    {list.slice(0,limit).map((row,i) => (
      <button className="example-choice" key={i} disabled={busy} onClick={() => choose(row)}>
        <small>{source(row)}</small>
        <High ex={{sentence:row.body, target:row.surface, offset16:row.at}} />
        <small>{row.byReading ? 'Somente pela leitura · confira o sentido' : row.plusOne ? <b>i+1 estimado</b> : row.unknown.length ?
          'A conferir · ' + row.unknown.slice(0,5).join('、') + (row.unknown.length > 5 ? '…' : '')
          : row.known ? 'Contexto conhecido' : 'Pouco contexto'}</small>
        <ChevronRight aria-hidden />
      </button>
    ))}
    {list.length > limit && <button onClick={() => more(limit+12)}>Mais exemplos</button>}
    {!list.length && <p>{only ? 'Nenhum exemplo i+1 neste conjunto. Desative o filtro para ver os demais.' :
      'Nenhum exemplo neste intervalo. Confira o progresso e o processamento das obras.'}</p>}
  </section>
}

function ConfirmExample({api,card,cap,back,close}:{
  api:Services; card:Card; cap:Capture; back:()=>void; close:()=>void
}) {
  const [busy,wait] = useState(false)
  const [error,fail] = useState('')
  const [enhanceVoice,enhance] = useState(()=>localStorage.getItem('nagi.voice.clips')==='on')
  const [loading,load] = useState(false)
  const [preview,set] = useState('')
  const player = useRef<HTMLAudioElement>(null)
  const saving = useRef(false)
  const work = api.db.works.find(w=>w.id===cap.work.id)
  const timed = !!cap.clip || cap.audioStart !== undefined
  const payload = {...cap,work:cap.work.id,enhanceVoice}
  useEffect(()=>{
    const audio=player.current
    return ()=>pauseMedia(audio)
  },[])
  async function audition(){
    load(true)
    fail('')
    try {
      const src=await call<string>('exampleAudio',payload)
      const audio=player.current
      if (!audio) return
      audio.src=src
      set(src)
      await playMedia(audio,true)
    } catch (e) {fail(notifyError(e))}
    finally {load(false)}
  }
  async function save(){
    if (saving.current) return
    saving.current=true
    wait(true)
    fail('')
    pauseMedia(player.current)
    try {
      const result=await call<{duplicate:boolean;missing:boolean}>('capture',{
        ...payload,card:card.id,term:card.term,reading:card.reading,definition:card.definition,
        kind:card.kind,deck:card.deck,source:card.source,
      })
      await api.refresh()
      api.msg(result.duplicate?'Este exemplo já está no cartão.':
        result.missing?'Exemplo adicionado · Áudio pendente':'Exemplo adicionado ao cartão.')
      close()
    } catch(e){fail(notifyError(e))}
    finally {saving.current=false;wait(false)}
  }
  return <Modal title="Adicionar exemplo" close={()=>{if(!saving.current)close()}}>
    <div className="new-context">
      <button className="textbtn" disabled={busy} onClick={back}><ChevronLeft/> Outras frases</button>
      <div className="example-heading"><b lang="ja">{card.term}</b> {card.reading} · {card.deck}</div>
      <div className="context-sentence">
        <High ex={cap}/>
        <small>{work?.title}{cap.clip && ' · '+time(cap.pos)}</small>
      </div>
      {timed && <>
        <label className="line"><input type="checkbox" checked={enhanceVoice} disabled={busy||loading}
          onChange={e=>{pauseMedia(player.current);enhance(e.target.checked);set('')}}/> Realçar voz na frase</label>
        {!preview && <button className="secondary" onClick={audition} disabled={busy||loading}>
          <Volume2/> {loading?'Preparando áudio…':'Ouvir recorte'}</button>}
        <audio ref={player} controls hidden={!preview}/>
      </>}
      <small>A nova frase será salva junto com os exemplos atuais. A definição e as revisões serão mantidas.</small>
      {error && <p role="alert">{error}</p>}
      <button className="primary" onClick={save} disabled={busy||loading}><Plus/>{busy?'Salvando…':'Adicionar ao cartão'}</button>
    </div>
  </Modal>
}

function Search({entry,api,close,card}: {entry:Entry; api:Services; close:()=>void; card?:Card}) {
  const [future, include] = useState(false)
  const [kana, toggleKana] = useState(false)
  const alternative = readingAlias(entry)
  const alias = kana ? alternative : ''
  const [results, set] = useState<Passage[]>()
  const [error, fail] = useState('')
  const [cap, edit] = useState<Capture>()
  const [busy, wait] = useState(false)
  const index = useMemo(() => wordKnowledge(api.db), [api.db.cards,api.db.settings])
  useEffect(() => {
    let live = true
    set(undefined)
    fail('')
    call<Passage[]>('library', {op:'findExamples', term:entry.term, stem:searchStem(entry.term),
      readingStem:searchStem(alias), includeFuture:future})
      .then(rows => { if (live) set(rows) })
      .catch(e => { if (live) fail(notifyError(e)) })
    return () => { live = false }
  }, [future,entry.term,alias])
  const rows = useMemo(() => {
    const entries = results?.slice(0,400) || []
    const saved = card ? api.db.examples.filter(e=>e.card===card.id) : []
    const candidates = card ? entries.filter(r=>!alreadyAttached(saved,card.id,r.work,r.body,
      ['Vídeo','Escuta'].includes(r.kind)?Math.max(0,r.position+(loadTracks(r.work).delay||0)):r.position)) : entries
    return rankSentences(candidates,entry,index,alias)
  },[results,entry,index,alias,card,api.db.examples])
  async function choose(row: Ranked<Passage>) {
    wait(true)
    fail('')
    try { edit(await prepare(row,entry)) }
    catch (e) { fail(notifyError(e)) }
    finally { wait(false) }
  }
  if (cap && card) return <ConfirmExample api={api} card={card} cap={cap} back={()=>edit(undefined)} close={close}/>
  if (cap) return <CaptureDialog cap={cap} initialRef={entry.ref} api={api} close={close}/>
  return <Modal title="Na minha biblioteca" close={close}>
    <div className="example-heading">
      <b lang="ja">{entry.term}</b> <span lang="ja">{entry.reading}</span>
      {alternative && <label><input type="checkbox" checked={kana} disabled={busy}
        onChange={e => { set(undefined); toggleKana(e.target.checked) }}/> Incluir escrita em hiragana</label>}
      <label><input type="checkbox" checked={future} disabled={busy}
        onChange={e => { set(undefined); include(e.target.checked) }}/> Incluir trechos além do meu progresso</label>
    </div>
    {card && <small>Escolha uma frase para acrescentar ao cartão de {card.deck}.</small>}
    {error && <p role="alert">{error}</p>}
    {!results && !error && <p role="status">Procurando nas obras processadas…</p>}
    {busy && <p role="status">Preparando o trecho…</p>}
    {results && <>
      {(results[0]?.n||0)>400 && <small>400 candidatos distribuídos pelos {results[0].n} trechos encontrados.</small>}
      <SentenceChoices key={String(future)} rows={rows} busy={busy} choose={choose} source={row => {
        const Icon = iconOf(row.kind)
        return <><Icon/> {row.title} · {['Vídeo','Escuta'].includes(row.kind) ? time(row.position)
          : (row.kind === 'Mangá' ? 'Página ' : 'Trecho ') + (row.line+1)}</>
      }}/>
    </>}
  </Modal>
}

export function LibraryExamples({entry,api}: {entry:Entry; api:Services}) {
  const [open, show] = useState(false)
  return <>
    <button className="library-examples" onClick={() => show(true)}>
      <BookOpenText/> Na minha biblioteca <ChevronRight/>
    </button>
    {open && <Search entry={entry} api={api} close={() => show(false)}/>}
  </>
}

export function AttachExample({card,api}:{card:Card;api:Services}) {
  const [open,show]=useState(false)
  if (card.kind!=='term' || !card.reading) return null
  return <>
    <button className="library-examples" onClick={()=>show(true)}><Plus/> Adicionar exemplo da biblioteca</button>
    {open && <Search card={card} entry={{...card,ref:''}} api={api} close={()=>show(false)}/>}
  </>
}

export function Reinforce({api,close}:{api:Services;close:()=>void}) {
  const [deck,choose]=useState('')
  const [hard,include]=useState(false)
  const [limit,more]=useState(24)
  const [selected,select]=useState<Card>()
  const {cards,reviews,examples}=api.db
  const items=useMemo(()=>reinforcement(cards,reviews,deck,hard),[cards,reviews,deck,hard])
  const decks=useMemo(()=>[...new Set(cards.map(c=>c.deck))].sort(),[cards])
  const counts=useMemo(()=>{
    const map=new Map<string,number>()
    for(const ex of examples)map.set(ex.card,(map.get(ex.card)||0)+1)
    return map
  },[examples])
  if (selected) return <Search card={selected} entry={{...selected,ref:''}} api={api} close={()=>select(undefined)}/>
  return <Modal title="Reforçar vocabulário" close={close}>
    <section className="sentence-choices">
      <div className="line">
        <select aria-label="Baralho para reforçar" value={deck} onChange={e=>choose(e.target.value)}>
          <option value="">Todos os baralhos</option>
          {decks.map(d=><option key={d}>{d}</option>)}
        </select>
        <button aria-pressed={hard} onClick={()=>include(!hard)}>Incluir difíceis</button>
      </div>
      <small>Selecione um cartão para adicionar outra frase da biblioteca. A lista considera a última resposta de cada cartão.</small>
      {!items.length && <p>Nenhum cartão de vocabulário para reforçar nesta seleção.</p>}
      {items.slice(0,limit).map(({card,grade,stamp})=>{
        const count=counts.get(card.id)||0
        return <button key={card.id} className="example-choice" onClick={()=>select(card)}>
          <strong lang="ja">{card.term}　{card.reading}</strong>
          <small>{card.deck} · {count} {count===1?'exemplo':'exemplos'}</small>
          <small><b>{grade===1?'Errei':'Difícil'}</b> {new Date(stamp).toLocaleDateString('pt-BR')}</small>
          <ChevronRight/>
        </button>
      })}
      {items.length>limit && <button onClick={()=>more(limit+24)}>Mostrar mais</button>}
    </section>
  </Modal>
}
