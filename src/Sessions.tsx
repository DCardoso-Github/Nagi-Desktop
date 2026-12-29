import { normalized as readerKey } from './readerContext'
import './sessionTools.css'
import './syncEditor.css'
import {spread} from './studyQueue'
import { matchBook } from './textTiming'
import { measureBook, voiceTiming, refineBook, chapterCues, type SyncMeta } from './narration'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  Captions,
  FolderOpen,
  ChevronLeft,
  Search, Clock3, ChartNoAxesCombined,
  Check,
  ListMusic,
  Bookmark,
  ChevronRight,
  Download,
  Headphones,
  Pause,
  Play,
  Repeat,
  ScanText,
  Trash2,
  FileText,
} from 'lucide-react'
import { open, save } from '@tauri-apps/plugin-dialog'
import {
  choose,
  subs,
  voices,
  notifyError,
  plainText,
  parseSubs,
  call,
  time,
  url,
  num,
  pic,
  type Work,
  type Cue,
} from './core'
import { inspect, align, srt, type Hit } from './language'
import { wordKnowledge } from './jlpt'
import { rankSentences, type Ranked, type Knowledge } from './sentenceIndex'
import { SentenceChoices } from './LibraryExamples'
import { High, Modal, type Services } from './ui'
import { suggestions } from './studyQueue'
export type Mark = { pos: number; label: string }
export type AudioChapter = {
  path: string
  title: string
  file: string
  start: number
  end: number
  duration: number
  order: string
  disc: number
  track?: number
}
export type Info = {
  chapters?: AudioChapter[]
  audio?: string
  sync?: Cue[]
  syncMeta?: SyncMeta
  marks?: Mark[]
  ocr?: Record<string, string>
  reading?: { font: number; vertical: boolean }
}
export function storeNote(w: Work, field: string, value: unknown, inferred?: number[]) {
  return call('note', { work: w.id, field, value, inferred })
}
export function MarkList({
  items,
  pos,
  label,
  save,
  move,
  close,
}: {
  items: Mark[]
  pos: number
  label: string
  save: (s: Mark[]) => Promise<void>
  move: (n: number) => void
  close: () => void
}) {
  const [name, rename] = useState(items.find(x=>x.pos===pos)?.label||label)
  const [query,filter]=useState('')
  const matches=items.filter(x=>x.label.normalize('NFKC').toLowerCase().includes(query.trim().normalize('NFKC').toLowerCase()))
  return (
    <Modal title="Marcadores" heading={<span className="dialog-name"><Bookmark/>Marcadores · {items.length}</span>} close={close}>
      <div className="scene-bookmark">
        <label>
          <span><Clock3/>Posição atual</span>
          <input aria-label="Nome do marcador" value={name} onChange={(e) => rename(e.target.value)} />
        </label>
        <button
          disabled={!name.trim()}
          className="primary"
          onClick={() =>
            save(
              [...items.filter((x) => x.pos !== pos), { label: name, pos }].sort(
                (a, b) => a.pos - b.pos,
              ),
            )
          }
        >
          <Bookmark />
          {items.some(x=>x.pos===pos)?"Atualizar marcador":"Marcar posição"}
        </button>
      </div>
      {!!items.length&&<label className="scene-find"><Search/><input aria-label="Buscar marcador" type="search" placeholder="Buscar marcador" value={query} onChange={e=>filter(e.target.value)}/></label>}
      {!matches.length&&<small>{items.length?'Nenhum marcador encontrado.':'Dê um nome à cena para voltar a ela depois.'}</small>}
      {matches.map((x) => (
        <div className="row scene-mark" key={x.pos}>
          <button
            className="textbtn grow"
            onClick={() => {
              move(x.pos)
              close()
            }}
          >
            <Bookmark/>{x.label}
            <ChevronRight />
          </button>
          <button
            aria-label="Remover marcador"
            className="icon"
            onClick={() => save(items.filter((m) => m !== x))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </Modal>
  )
}
export function Inspector({
  part,
  sentences,
  through = Infinity,
  positions,
  api,
  close,
  open,
}: {
  part: string
  sentences: string[]
  through?: number
  positions?: number[]
  api: Services
  close: () => void
  open: (h: Hit) => void
}) {
  const knowledge = useRef<Knowledge | undefined>(undefined)
  const [future, includeFuture] = useState(false)
  const [goal, setGoal] = useState('')
  const [examples, focus] = useState<{hit:Hit; rows:Ranked[]}>()
  const [data, set] = useState<Hit[] | null>(null),
    [origin, kind] = useState('term'),
    [status, filter] = useState(''),
    [level, chooseLevel] = useState(''),
    [error, fail] = useState('')
  useEffect(() => {
    let live = true
    Promise.all([
      call<{ term: string; level: string; reading: string }[]>('levels'),
      call<{ term: string }[]>('patterns'),
      api.db.readerSession ? call<Pick<typeof api.db,'cards'|'settings'>>('readerStudyIndex',{withSettings:true}) : api.db,
    ])
      .then(([levels, patterns, db]) => {
        if (!live) return
        knowledge.current = wordKnowledge(db)
        setGoal(db.settings.find(x=>x.key==='jlpt.target')?.value || 'N1')
        set(inspect(sentences, levels, patterns, db.cards, knowledge.current))
      })
      .catch((e) => fail(notifyError(e)))
    return () => {
      live = false
    }
  }, [])
  const subset = (data || []).filter((h) => h.kind === origin && (!level || h.level.includes(level)))
  const picks = useMemo(()=>data && knowledge.current && origin==='picks'
    ? suggestions(data,sentences,future ? Infinity : through,goal,knowledge.current) : [],
    [data,origin,future,through,goal])
  const [termQuery,findTerm]=useState('')
  const termKey=readerKey(termQuery)
  const showing = subset.filter((h) => (!status || h.state === status) && (!termKey ||
    readerKey(h.term).includes(termKey)||readerKey(h.sentence || '').includes(termKey)))
  const [page, changePage] = useState(0)
  const pageSize = 6
  const pages = Math.ceil(showing.length / pageSize)
  const start = Math.min(page, Math.max(0,pages-1)) * pageSize
  const total = subset.reduce((n, x) => n + x.count, 0),
    known = subset.filter((x) => x.state === 'Dominado').length
  function select(hit: Hit) {
    if (!knowledge.current || !hit.places || hit.count < 2) return open(hit)
    const sampled=spread(hit.places,400)
    const best=hit.places.find(p=>p.line===hit.line && p.at===hit.at)
    if(best && !sampled.includes(best))sampled[sampled.length-1]=best
    const rows = rankSentences(sampled.map(p => ({body:sentences[p.line], line:p.line, hit:p})),hit,knowledge.current)
    if (!rows.length) return open(hit)
    focus({hit,rows})
  }
  if (examples) return (
    <Modal title={examples.hit.term + ' · Escolher exemplo'} wide close={close}>
      <button className="textbtn" onClick={() => focus(undefined)}><ChevronLeft/> Voltar à lista</button>
      {examples.hit.count > 400 && <small>400 ocorrências distribuídas pelo texto</small>}
      <SentenceChoices rows={examples.rows}
        source={row => positions ? time(positions[row.line]) : 'Trecho ' + (row.line+1)}
        choose={row => open({...examples.hit, sentence:row.body, at:row.at, surface:row.surface, line:row.line})}/>
    </Modal>
  )
  return (
    <Modal title="Japonês da obra" heading={<span className="dialog-name"><ChartNoAxesCombined/>Japonês da obra</span>} wide close={close}>
      <div className="jp-part" title={part}>{part}</div>
      <div className="switch scene-sections">
        {['term', 'grammar', 'picks'].map((k) => (
          <button
            key={k}
            aria-pressed={origin===k}
            className={origin === k ? 'active' : ''}
            onClick={() => {
              kind(k)
              findTerm('')
              changePage(0)
              chooseLevel('')
            }}
          >
            {k === 'term' ? 'Vocabulário JLPT' : k === 'picks' ? 'Sugestões de estudo' : 'Possíveis construções'}
          </button>
        ))}
      </div>
      {origin==='picks' ? <section className="sentence-choices">
        <div className="example-heading">
          <strong>Até cinco palavras novas</strong>
          {through < sentences.length-1 && <label><input type="checkbox" checked={future}
            onChange={e=>includeFuture(e.target.checked)}/> Incluir trechos além do meu progresso</label>}
        </div>
        <small>Escolha uma palavra para conferir o exemplo e criar um cartão. O indicador i+1 estima que só essa palavra é nova.</small>
        {!data ? <p>{error || 'Analisando o texto…'}</p> : !picks.length &&
          <p>Nenhuma palavra nova com leitura identificada neste intervalo.</p>}
        {picks.map(({hit,places,best,count,onTarget})=>
          <button key={hit.term} className="example-choice" onClick={()=>select({...hit,places,
              count:places.length,sentence:best.body,line:best.line,at:best.at,surface:best.surface})}>
            <strong lang="ja">{hit.term}　{hit.reading}</strong>
            <High ex={{sentence:best.body,target:best.surface,offset16:best.at}}/>
            <small>{hit.level}{onTarget?' · Sua meta':''} · {count} {count===1?'trecho':'trechos'}
              {best.plusOne && <b>i+1</b>} · {best.reason}</small>
            <ChevronRight aria-hidden/>
          </button>)}
      </section> : <>
      <div className="line filters">
        <input type="search" className="jp-query" aria-label="Filtrar termos e exemplos" placeholder="Filtrar termos e exemplos" value={termQuery} onChange={e=>{findTerm(e.target.value);changePage(0)}}/>
        <select aria-label="Cartões do trecho" value={status} onChange={(e) => { filter(e.target.value); changePage(0) }}>
          <option value="">Todos os estágios</option>
          {['Sem cartão', 'Com cartão', 'Dominado', 'Leitura incerta'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {origin === 'term' && (
          <select value={level} aria-label="Nível JLPT" onChange={(e) => { chooseLevel(e.target.value); changePage(0) }}>
            <option value="">Todos os níveis</option>
            {['N1', 'N2', 'N3', 'N4', 'N5'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      {!data ? (
        <p>{error || 'Analisando o texto neste dispositivo…'}</p>
      ) : (
        <>
          <div className="scene-stats">
            <span><strong>{num(subset.length)}</strong>Itens distintos</span>
            <span><strong>{num(total)}</strong>Ocorrências</span>
            <span><strong>{num(known)}</strong>Dominados</span>
            <span><strong>{total ? Math.round(100*subset.filter(x=>x.state==='Dominado').reduce((n,x)=>n+x.count,0)/total)+'%' : '—'}</strong>Cobertura</span>
          </div>
          <div className="jp-pager">
            <small>Cobertura estimada pelas leituras identificadas</small>
            {pages>1&&<nav className="passage-pages" aria-label="Páginas de vocabulário">
              <button className="icon" aria-label="Termos anteriores" disabled={!start} onClick={()=>changePage(page-1)}><ChevronLeft/></button>
              <select aria-label="Ir para a página de termos" value={start/pageSize} onChange={e=>changePage(+e.target.value)}>
                {Array.from({length:pages},(_,i)=><option key={i} value={i}>{i+1} / {pages}</option>)}
              </select>
              <button className="icon" aria-label="Próximos termos" disabled={page+1>=pages} onClick={()=>changePage(page+1)}><ChevronRight/></button>
            </nav>}
          </div>
          <div className="jp-hits">
          {showing.slice(start, start+pageSize).map((h) => (
            <button key={h.term} className="row widebtn hit scene-hit" onClick={() => select(h)}>
              <b lang="ja">{h.term}</b>
              <div className="grow">
                {h.sentence}
                <small>
                  {h.level} · {h.state}
                </small>
              </div>
              <span className="tag">{h.count}×</span>
              <ChevronRight />
            </button>
          ))}
          </div>
          {!showing.length && <p>Nenhum item nesta seleção.</p>}
        </>
      )}
      </>}
    </Modal>
  )
}
export function ChapterOrder({
  order,
  arrange,
  busy,
}: {
  order: AudioChapter[]
  arrange: (list: AudioChapter[]) => void
  busy: boolean
}) {
  function moveChapter(index: number, direction: number) {
    if (!order) return
    const next = [...order]
    const [item] = next.splice(index, 1)
    next.splice(index + direction, 0, item)
    arrange(next.map((item) => ({ ...item, order: 'Manual' })))
  }
  return (
    <>
      {' '}
      <b>
        {order.length} arquivos · {order[0].order}
      </b>
      <div style={{ maxHeight: '32vh', overflow: 'auto' }}>
        {order.map((chapter, n) => (
          <div className="line" key={chapter.path}>
            <span>{n + 1}.</span>
            <span className="grow" style={{ overflowWrap: 'anywhere' }} title={chapter.path}>
              {chapter.file}
              {chapter.title !== chapter.file && ' · ' + chapter.title}
            </span>
            <small>{time(chapter.duration)}</small>
            <button
              className="icon"
              aria-label={'Subir arquivo ' + (n + 1)}
              disabled={busy || !n}
              onClick={() => moveChapter(n, -1)}
            >
              ↑
            </button>
            <button
              className="icon"
              aria-label={'Descer arquivo ' + (n + 1)}
              disabled={busy || n === order.length - 1}
              onClick={() => moveChapter(n, 1)}
            >
              ↓
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
type AlignmentProps = {
  chapters?: AudioChapter[]
  meta?: SyncMeta
  w: Work
  audio: string
  duration: number
  rows: Cue[]
  lines: string[]
  at: number
  bind: (s: string) => void
  apply: (rows: Cue[], inferred?: number[]) => Promise<void>
  close: () => void
  listen: (s: number, e: number) => void
}
export function SyncEditor({
  chapters,
  meta,
  w,
  audio,
  duration,
  rows,
  lines,
  at,
  bind,
  apply,
  close,
  listen,
}: AlignmentProps) {
  const book = w.kind === 'Novel'
  const [text, source] = useState(lines),
    [parts, update] = useState(rows),
    [idx, which] = useState(Math.max(0, Math.min(at, rows.length - 1)))
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [notice, report] = useState(''),
    [from, begin] = useState(0),
    [to, end] = useState(0)
  const [check, verify] = useState<number[]>(meta?.check || [])
  const [progress, updateProgress] = useState('')
  const cancel = useRef(false)
  const [hasBook, setHasBook] = useState(book)
  const [estimates, markEstimates] = useState<number[]>(meta?.inferred || [])
  const [engine, setEngine] = useState(meta?.engine || '')
  const [order, arrange] = useState<AudioChapter[]>()
  const [replace, allowReplace] = useState(false)
  const manualTimes = book && !!rows.length && (!meta || meta.manual)
  const row = parts[idx]
  const [inspectTiming, setInspectTiming] = useState(rows.length > 0)
  const reviewing = inspectTiming && !!row && !order
  useEffect(() => {
    if (!book || busy || parts.length || !meta || !rows.length) return
    update(rows)
    markEstimates(meta.inferred || [])
    verify(meta.check)
    setEngine(meta.engine)
    which(meta.check[0] ?? 0)
    report('Sincronização automática disponível para conferência.')
  }, [book, busy, meta, rows, parts.length])
  async function run(fn: () => Promise<void>) {
    fail('')
    wait(true)
    try {
      await fn()
    } catch (e) {
      fail(notifyError(e))
    } finally {
      updateProgress('')
      wait(false)
    }
  }
  const selectChapters = () =>
    run(async () => {
      const paths = await open({
        multiple: true,
        title: 'Selecione os capítulos da narração',
        filters: [{ name: 'Áudio', extensions: voices }],
      })
      if (!paths) return
      const sorted = await call<AudioChapter[]>('library', { op: 'chapterOrder', paths })
      arrange(sorted)
      allowReplace(false)
    })
  const saveChapters = () =>
    run(async () => {
      if (!order) return
      await call('library', { op: 'setChapters', work: w.id, paths: order.map((c) => c.path), replace })
      window.dispatchEvent(new Event('nagi-scan'))
      close()
    })
  const pick = () =>
    run(async () => {
      const path = await choose(voices)
      if (!path) return
      const src = await call<string>('attach', { work: w.id, path })
      if (audio === url(src)) return
      if (meta || engine) {
        update([])
        markEstimates([])
        verify([])
        setEngine('')
        which(0)
      }
      bind(src)
      report(
        !meta && !engine && parts.length
          ? 'Narração vinculada. Confira os intervalos antes de salvar.'
          : 'Narração vinculada. A biblioteca vai processar o áudio em segundo plano.',
      )
    })
  const file = (sub: boolean) =>
    run(async () => {
      const path = await choose(sub ? subs : ['epub', 'txt'])
      if (!path) return
      const data = await call<{ path?: string; content?: string }>('extractText', { path })
      if (sub) {
        const items = parseSubs(data.content || '')
        if (!items.length) throw Error('Nenhuma legenda válida.')
        if (hasBook) {
          const result = matchBook(text, items)
          if (!result.anchored)
            throw Error(
              'Não encontrei correspondências seguras com o livro. Os tempos anteriores foram mantidos.',
            )
          update(result.rows)
          setEngine('Legenda')
          markEstimates([])
          verify(result.check)
          which(result.check[0] ?? 0)
          report(
            result.anchored +
              ' de ' +
              text.length +
              ' frases identificadas. ' +
              result.check.length +
              ' para conferir antes de salvar.',
          )
        } else {
          update(items)
          which(0)
          markEstimates([])
          verify([])
          report('Tempos importados. Confira e salve.')
        }
        setInspectTiming(true)
      } else {
        const bookLines = data.path
          ? (await import('./book')).epub(
              new Uint8Array(await (await fetch(url(data.path))).arrayBuffer()),
            ).lines
          : plainText(data.content || '')
        source(bookLines)
        setHasBook(true)
        markEstimates([])
        verify([])
        setEngine('')
        update([])
        which(0)
        report(num(bookLines.length) + ' frases carregadas.')
      }
    })
  const speech = () =>
    run(async () => {
      cancel.current = false
      updateProgress('Reconhecendo a narração neste computador…')
      const result = await voiceTiming(
        w.id,
        text,
        duration,
        async (done, total) => {
          updateProgress('Voz reconhecida até ' + time(done) + ' de ' + time(total))
          return !cancel.current
        },
        from,
        to || duration,
      )
      if (!result) {
        report('Interrompido. Os blocos processados ficaram salvos.')
        return
      }
      if (!result.anchored)
        throw Error(
          'Não há correspondências seguras. Confira se o texto é da mesma edição do audiobook.',
        )
      update(result.rows)
      setEngine(result.engine)
      markEstimates([])
      verify(result.check)
      which(result.check[0] ?? 0)
      setInspectTiming(true)
      report('Ouça os trechos antes de salvar. Os tempos atuais só serão substituídos ao salvar.')
    })
  const refine = () =>
    run(async () => {
      report(
        'O Fushi está analisando o áudio no computador. A primeira passagem pode demorar vários minutos.',
      )
      const src = await call<{
        sub?: string
        chapterSubs?: { start: number; end: number; sub: string }[]
      }>('library', { op: 'load', work: w.id })
      const result = await refineBook(
        w.id,
        {
          rows: parts,
          check,
          engine,
          inferred: estimates,
          anchored: parts.filter((r) => !r.skip).length - check.length,
        },
        src.sub ? parseSubs(src.sub) : chapterCues(src.chapterSubs),
        true,
      )
      update(result.rows)
      setEngine(result.engine)
      markEstimates(result.inferred || [])
      verify(result.check)
      which(result.check[0] ?? 0)
      report(
        result.anchored +
          ' com tempo · ' +
          result.rows.filter((r) => r.skip).length +
          ' sem narração · ' +
          result.check.length +
          ' para conferir. Confira os trechos antes de salvar.',
      )
    })
  const measure = () =>
    run(async () => {
      report('Medindo os limites da narração neste computador…')
      const r = await measureBook(w.id, {
        rows: parts,
        engine,
        check,
        inferred: estimates,
        anchored: parts.length - check.length,
      })
      update(r.rows)
      markEstimates(r.inferred || [])
      setEngine(r.engine)
      which(r.inferred?.[0] ?? estimates[0] ?? idx)
      report(
        estimates.length - (r.inferred?.length || 0) + ' tempos medidos. Confira e salve para aplicar.',
      )
    })
  const sync = () =>
    run(async () => {
      const gaps = await call<number[][]>('pauses', { work: w.id })
      const result = align(text, duration, gaps, from, to || duration)
      setEngine('Estimativa pelas pausas')
      update(result)
      markEstimates([])
      verify([])
      which(0)
      setInspectTiming(true)
      report(gaps.length + ' pausas detectadas. Confira os tempos antes de salvar.')
    })
  const output = () =>
    run(async () => {
      const path = await save({
        defaultPath: 'legenda.srt',
        filters: [{ name: 'SRT', extensions: ['srt'] }],
      })
      if (path) {
        await call('writeSrt', { path, content: srt(parts.filter((r) => !r.skip)) })
        report('Legenda exportada.')
      }
    })
  const spoken = parts.filter((r) => !r.skip)
  const invalid =
    !!parts.length &&
    (!spoken.length ||
      spoken.some(
        (r, i) =>
          !r.body.trim() ||
          r.s < 0 ||
          r.e <= r.s ||
          (i > 0 && r.s < spoken[i - 1].s) ||
          r.e > duration + 0.3,
      ))
  const change = (p: Partial<Cue>) => {
    const copy = parts.slice()
    copy[idx] = { ...row, ...p }
    if (p.s !== undefined || p.e !== undefined || p.skip !== undefined)
      markEstimates((prev) => prev.filter((n) => n !== idx))
    update(copy)
  }
  return (
    <Modal
      wide
      title={book ? 'Narração do livro' : 'Texto e áudio'}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="sync-editor">
        <div className="sync-summary">
          <div>
            <Headphones />
            <b>{w.title}</b>
          </div>
          <small>
            {num(text.length)} frases · {time(duration || 0)}
          </small>
        </div>
        <div className="sync-switch" role="group" aria-label="Narração">
          <button aria-pressed={!reviewing} onClick={() => setInspectTiming(false)}>
            <FolderOpen />
            Arquivos e sincronização
          </button>
          <button
            disabled={!row || !!order || busy}
            aria-pressed={reviewing}
            onClick={() => setInspectTiming(true)}
          >
            <Captions />
            Conferir falas{check.length > 0 && <b>{check.length}</b>}
          </button>
        </div>
        {!reviewing && (
          <>
            <section className="sync-files">
              <h4>Arquivos</h4>
              <div className="line filters">
                {book ? (
                  <button className="secondary" disabled={busy} onClick={pick}>
                    <Headphones />
                    {audio ? 'Trocar áudio' : 'Vincular áudio'}
                  </button>
                ) : (
                  <button className="secondary" onClick={() => file(false)} disabled={busy}>
                    <FileText />
                    Abrir EPUB ou TXT
                  </button>
                )}
                {book && (
                  <button className="secondary" disabled={busy} onClick={selectChapters}>
                    <ListMusic /> Vários arquivos
                  </button>
                )}
                {book && !!chapters?.length && (
                  <button
                    className="textbtn"
                    disabled={busy}
                    onClick={() => {
                      arrange(chapters)
                      allowReplace(false)
                    }}
                  >
                    Ordem dos capítulos
                  </button>
                )}
                <button className="secondary" disabled={busy || !audio} onClick={() => file(true)}>
                  <Captions />
                  Importar legenda
                </button>
              </div>
            </section>
            {order && (
              <section className="stack">
                <ChapterOrder order={order} arrange={arrange} busy={busy} />
                {manualTimes && (
                  <label>
                    <input
                      type="checkbox"
                      checked={replace}
                      onChange={(e) => allowReplace(e.target.checked)}
                    />{' '}
                    Substituir os tempos manuais do livro ao preparar a nova sequência
                  </label>
                )}
                <div className="line">
                  <button
                    className="primary"
                    disabled={busy || (manualTimes && !replace)}
                    onClick={saveChapters}
                  >
                    Usar esta ordem e sincronizar
                  </button>
                  <button className="textbtn" disabled={busy} onClick={() => arrange(undefined)}>
                    Cancelar seleção
                  </button>
                </div>
              </section>
            )}
            {!order && (
              <section className="sync-times">
                <h4>
                  <AudioLines /> Intervalo da narração
                </h4>
                <p>
                  Defina o trecho para ignorar a introdução ou os créditos. A comparação entre voz e
                  texto é feita neste computador.
                </p>
                <div className="sync-fields">
                  <label>
                    Início em segundos
                    <input type="number" min="0" value={from} onChange={(e) => begin(+e.target.value)} />
                  </label>
                  <label>
                    Fim em segundos
                    <input
                      type="number"
                      min="0"
                      placeholder={duration.toFixed(2)}
                      value={to || ''}
                      onChange={(e) => end(+e.target.value)}
                    />
                  </label>
                </div>
                <div className="line filters">
                  <button
                    className="primary"
                    disabled={busy || !hasBook || !text.length || !duration || !audio}
                    onClick={speech}
                  >
                    Sincronizar por voz
                  </button>
                  {book && !!estimates.length && (
                    <button
                      className="secondary"
                      disabled={busy || !audio || !duration}
                      onClick={measure}
                    >
                      Medir tempos · {estimates.length}
                    </button>
                  )}
                  {book && check.length > 0 && (
                    <button
                      className="secondary"
                      disabled={busy || !audio || !duration}
                      onClick={refine}
                    >
                      Refinar com Fushi
                    </button>
                  )}
                  <button
                    className="secondary"
                    disabled={busy || !text.length || !duration || !audio}
                    onClick={sync}
                  >
                    Alinhar pelas pausas
                  </button>
                </div>
              </section>
            )}
          </>
        )}
        {notice && <small role="status">{notice}</small>}
        {!!engine && !!parts.length && (
          <small>
            {engine} · {spoken.length - check.length} de {parts.length} frases com tempo · {check.length}{' '}
            para conferir · {parts.length - spoken.length} sem narração
          </small>
        )}
        {!!estimates.length && (
          <button
            className="textbtn"
            disabled={!!order || busy}
            onClick={() => {
              which(estimates.find((i) => i > idx) ?? estimates[0])
              setInspectTiming(true)
            }}
          >
            Conferir estimativas · {estimates.length}
          </button>
        )}
        {progress && (
          <button
            className="textbtn"
            onClick={() => {
              cancel.current = true
              updateProgress('Parando ao terminar o bloco…')
            }}
          >
            Parar após este bloco
          </button>
        )}
        {reviewing && (
          <section className="sync-review">
            <div className="line spread">
              <button className="textbtn" disabled={!idx} onClick={() => which(idx - 1)}>
                <ChevronLeft />
                Anterior
              </button>
              <b>
                Fala {idx + 1} de {parts.length}
                {estimates.includes(idx) ? ' · Tempo estimado' : ''}
              </b>
              <button
                className="textbtn"
                disabled={idx + 1 === parts.length}
                onClick={() => which(idx + 1)}
              >
                Próxima
                <ChevronRight />
              </button>
            </div>
            <input
              aria-label="Navegar nas falas"
              type="range"
              min="0"
              max={parts.length - 1}
              value={idx}
              onChange={(e) => which(+e.target.value)}
            />
            {check.length > 0 && (
              <label>
                Conferir intervalos estimados
                <select
                  value={check.includes(idx) ? idx : ''}
                  onChange={(e) => {
                    if (e.target.value) which(+e.target.value)
                  }}
                >
                  <option value="">Ir para uma frase</option>
                  {check.map((i) => (
                    <option key={i} value={i}>
                      {i + 1} · {text[i].slice(0, 28)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {book ? (
              <p lang="ja">{row.body}</p>
            ) : (
              <input
                value={row.body}
                aria-label="Texto da fala"
                onChange={(e) => change({ body: e.target.value })}
              />
            )}
            <div className="sync-fields">
              <label>
                Início (s)
                <input
                  type="number"
                  min="0"
                  step=".05"
                  value={+row.s.toFixed(3)}
                  onChange={(e) => change({ s: +e.target.value })}
                />
              </label>
              <label>
                Fim (s)
                <input
                  type="number"
                  step=".05"
                  value={+row.e.toFixed(3)}
                  onChange={(e) => change({ e: +e.target.value })}
                />
              </label>
              <button
                className="secondary"
                disabled={!duration || row.e <= row.s || row.skip}
                onClick={() => listen(row.s, row.e)}
              >
                <Play />
                Ouvir
              </button>
            </div>
            {hasBook && (
              <div className="line filters">
                {check.includes(idx) && (
                  <button
                    className="secondary"
                    disabled={busy || row.s < 0 || row.e <= row.s || row.e > duration + 0.3}
                    onClick={() => {
                      const remaining = check.filter((n) => n !== idx)
                      verify(remaining)
                      which(remaining[0] ?? idx)
                    }}
                  >
                    Confirmar intervalo
                  </button>
                )}
                <button
                  className="textbtn"
                  disabled={busy}
                  onClick={() => {
                    change({ skip: !row.skip })
                    const remaining = check.filter((n) => n !== idx)
                    verify(row.skip ? [...remaining, idx] : remaining)
                    if (!row.skip) which(remaining[0] ?? idx)
                  }}
                >
                  {row.skip ? 'Incluir na narração' : 'Marcar sem narração'}
                </button>
              </div>
            )}
          </section>
        )}
        {(error || invalid || busy) && (
          <small className={busy ? '' : 'error'}>
            {busy
              ? progress || 'Processando localmente…'
              : error ||
                (check.length
                  ? 'Indique o intervalo ou marque a frase sem narração.'
                  : 'Confira a ordem, os textos e as durações das falas.')}
          </small>
        )}
      </div>
      <footer>
        <button
          className="secondary"
          onClick={output}
          disabled={!parts.length || invalid || busy || !!check.length || !!order}
        >
          <Download />
          Exportar SRT
        </button>
        <button
          className="primary"
          disabled={!parts.length || invalid || busy || !!check.length || !!order}
          onClick={() => run(() => apply(book ? parts : spoken, book ? estimates : undefined))}
        >
          <Check />
          Salvar sincronização
        </button>
      </footer>
    </Modal>
  )
}
type Bounds = { x: number; y: number; w: number; h: number }
export function Scan({
  image,
  close,
  apply,
}: {
  image: string
  close: () => void
  apply: (value: string, src: string) => void
}) {
  const [area, select] = useState<Bounds>({ x: 0, y: 0, w: 1, h: 1 }),
    [busy, wait] = useState(false),
    [text, write] = useState(''),
    [vertical, direction] = useState(true),
    [status, msg] = useState('')
  const node = useRef<HTMLImageElement>(null),
    start = useRef<number[]>([])
  function point(e: React.PointerEvent) {
    const r = node.current!.getBoundingClientRect()
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ]
  }
  function crop() {
    const img = node.current!,
      c = document.createElement('canvas'),
      a = area
    const w = img.naturalWidth * a.w,
      h = img.naturalHeight * a.h
    if (w < 8 || h < 8) throw Error('Selecione uma área maior.')
    const scale = Math.min(3, 2000 / Math.max(w, h))
    c.width = w * scale
    c.height = h * scale
    c.getContext('2d')!.drawImage(
      img,
      img.naturalWidth * a.x,
      img.naturalHeight * a.y,
      w,
      h,
      0,
      0,
      c.width,
      c.height,
    )
    return c
  }
  async function recognize() {
    wait(true)
    msg('Abrindo o modelo local…')
    let worker: import('tesseract.js').Worker | undefined
    try {
      const t = await import('tesseract.js')
      const base = location.origin + '/ocr'
      const canvas = crop()
      worker = await t.createWorker(vertical ? 'jpn_vert' : 'jpn', t.OEM.LSTM_ONLY, {
        langPath: base,
        workerPath: base + '/worker.js',
        corePath: base + '/core.js',
        workerBlobURL: false,
        cacheMethod: 'none',
        logger: (m) => {
          if (m.status === 'recognizing text')
            msg('Reconhecendo · ' + Math.round(m.progress * 100) + '%')
        },
      })
      await worker.setParameters({
        tessedit_pageseg_mode: vertical ? t.PSM.SINGLE_BLOCK_VERT_TEXT : t.PSM.SINGLE_BLOCK,
      })
      const result = await worker.recognize(canvas)
      write(result.data.text.replace(/\s/g, ''))
      msg('Confira o texto antes de usar.')
    } catch (e) {
      msg(notifyError(e))
    } finally {
      await worker?.terminate()
      wait(false)
    }
  }
  return (
    <Modal
      wide
      title="Reconhecer um balão"
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="formgrid">
        <div className="scanbox">
          <div
            onPointerDown={(e) => {
              if (busy) return
              e.currentTarget.setPointerCapture(e.pointerId)
              start.current = point(e)
            }}
            onPointerMove={(e) => {
              if (!start.current.length || busy) return
              const [x, y] = start.current,
                [u, v] = point(e)
              select({ x: Math.min(x, u), y: Math.min(y, v), w: Math.abs(x - u), h: Math.abs(y - v) })
            }}
            onLostPointerCapture={() => {
              start.current = []
            }}
          >
            <img src={image} alt="Área de leitura" ref={node} draggable={false} />
            <i
              style={{
                left: area.x * 100 + '%',
                top: area.y * 100 + '%',
                width: area.w * 100 + '%',
                height: area.h * 100 + '%',
              }}
            />
          </div>
        </div>
        <div className="stack">
          <p>
            Arraste um retângulo sobre o balão ou use a página inteira. O texto é processado neste
            computador.
          </p>
          <div className="switch">
            <button className={vertical ? 'active' : ''} onClick={() => direction(true)}>
              Vertical
            </button>
            <button className={vertical ? '' : 'active'} onClick={() => direction(false)}>
              Horizontal
            </button>
          </div>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => select({ x: 0, y: 0, w: 1, h: 1 })}
          >
            Página inteira
          </button>
          <button className="primary" disabled={busy} onClick={recognize}>
            <ScanText />
            Reconhecer texto
          </button>
          <small>{status}</small>
          <label>
            Texto reconhecido
            <textarea value={text} onChange={(e) => write(e.target.value)} />
          </label>
          <button
            className="secondary"
            disabled={busy || !text.trim()}
            onClick={() => {
              try {
                const c = crop()
                apply(text.trim(), pic(c, c.width, c.height))
              } catch (e) {
                msg(notifyError(e))
              }
            }}
          >
            Usar texto e recorte
          </button>
        </div>
      </div>
    </Modal>
  )
}
