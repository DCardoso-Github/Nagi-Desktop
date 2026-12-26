import { useEffect, useMemo, useState } from 'react'
import { BookOpenText, ChevronRight } from 'lucide-react'
import { call, time, notifyError, type Entry, type Capture, type Cue } from './core'
import { wordKnowledge } from './jlpt'
import { rankSentences, readingAlias, searchStem, type Ranked, type Sentence } from './sentenceIndex'
import { initialTracks, loadTracks, type Stream } from './Tracks'
import { clipOrigin, clipWindow, joinedCues, speechMargins, validClip } from './subtitleRange'
import { activeRows, listeningCues, type ChapterSub, type SyncMeta } from './narration'
import { CaptureDialog, High, Modal, iconOf, type Services } from './ui'
import './libraryExamples.css'

type Passage = Sentence & {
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

function Search({entry,api,close}: {entry:Entry; api:Services; close:()=>void}) {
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
  const rows = useMemo(() => rankSentences(results?.slice(0,400) || [],entry,index,alias), [results,entry,index,alias])
  async function choose(row: Ranked<Passage>) {
    wait(true)
    fail('')
    try { edit(await prepare(row,entry)) }
    catch (e) { fail(notifyError(e)) }
    finally { wait(false) }
  }
  if (cap) return <CaptureDialog cap={cap} initialRef={entry.ref} api={api} close={close}/>
  return <Modal title="Na minha biblioteca" close={close}>
    <div className="example-heading">
      <b lang="ja">{entry.term}</b> <span lang="ja">{entry.reading}</span>
      {alternative && <label><input type="checkbox" checked={kana} disabled={busy}
        onChange={e => { set(undefined); toggleKana(e.target.checked) }}/> Incluir escrita em hiragana</label>}
      <label><input type="checkbox" checked={future} disabled={busy}
        onChange={e => { set(undefined); include(e.target.checked) }}/> Incluir trechos além do meu progresso</label>
    </div>
    {error && <p role="alert">{error}</p>}
    {!results && !error && <p role="status">Procurando nas obras processadas…</p>}
    {busy && <p role="status">Preparando o trecho…</p>}
    {results && <>
      {results.length > 400 && <small>Foram analisados os primeiros 400 trechos candidatos das obras mais recentes.</small>}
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
