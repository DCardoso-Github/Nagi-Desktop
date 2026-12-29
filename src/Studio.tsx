import {install} from './Operations'
import './design/workshop.css'
import { DownloadManager } from './DownloadManager'
import { Online } from './Online'
import { useEffect, useState, useRef } from 'react'
import { open, save } from '@tauri-apps/plugin-dialog'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { isTauri } from '@tauri-apps/api/core'
import {
  AudioLines,
  BookOpen,
  ChevronRight,
  Cpu,
  Download,
  Files,
  FolderOpen,
  FolderPlus,
  Layers3,
  ListChecks,
  LoaderCircle,
  Pause,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
  Subtitles,
  X,
  ScanText,
  Check,
  ArrowUp,
  FolderInput,
} from 'lucide-react'
import { library, wake, type Job } from './processing'
import {
  base,
  call,
  choose,
  ext,
  mediaKind,
  notifyError,
  parseSubs,
  subs,
  voices,
  type Work,
} from './core'
import { ChapterOrder, type AudioChapter } from './Sessions'
import { Modal, type Services } from './ui'
import { LibraryQueue, type QueueStatus } from './LibraryQueue'
import { jobLabels as labels } from './queueModel'
import { IdentitySettings } from './Identification'
import { Artwork } from './Artwork'
import { type Volume, groupInputs, range, exportVolumes, natural, vtt, timestamp } from './studioFiles'

import { Pages, usePanelState } from './StageControls'

const panels = [
  ['fila', 'Fila', ListChecks],
  ['downloads', 'Downloads', Download],
  ['mangas', 'Volumes e OCR', ScanText],
  ['audio', 'Livros e áudio', AudioLines],
  ['legendas', 'Legendas', Subtitles],
  ['online', 'Fontes externas', FolderInput],
] as const
const names: Record<string, string> = {
  book: 'Sincronizar com o livro',
  gen: 'Gerar legenda',
  words: 'Uma palavra por intervalo',
  retime: 'Ressincronizar legenda',
}
const mangaExt = ['cbz', 'zip', 'rar', 'cbr', 'pdf', 'epub', 'jpg', 'jpeg', 'png', 'webp']
const audioExt = [...voices, 'mp4', 'mkv', 'webm']
type Output = {
  content: string
  mode: string
  path: string
  stamp: number
  engine?: string
  fallback?: boolean
}
type Machine = {
  name: string
  total: number
  free: number
  local:boolean
  alignment:boolean
  manga: boolean
  kitsune: boolean
  kanaria: boolean
  device: 'cpu' | 'auto'
  model: 'auto' | 'kanaria' | 'kitsune'
}
type Props = {
  route?: object
  origin?:string
  api: Services
  initialWork?: Work
  section: string
  go: (s: string) => void
  detail: (w: Work) => void
  openWork: (w: Work) => void
}

export function Studio({ route, origin, api, section, go, detail, openWork, initialWork }: Props) {
  const [status, setStatus] = useState<QueueStatus>(),
    [engine, setEngine] = useState<boolean>()
  const loaded=!!status
  useEffect(()=>{
    if(!loaded || !origin || !/^(queue|studio)-/.test(origin))return
    const el=document.querySelector<HTMLElement>('[data-origin="'+CSS.escape(origin)+'"]')
    if(!el || (document.activeElement!==document.body && document.activeElement!==el))return
    el.focus({preventScroll:true})
    el.scrollIntoView({block:'nearest'})
  },[loaded,origin])
  const [machine, machineInfo] = useState<Machine>()
  const [device, chooseDevice] = useState('auto')
  const [model, chooseModel] = useState('auto')
  const [chosen, select] = usePanelState<string[]>(route,'selection',initialWork ? [initialWork.id] : []),
    anchor = useRef('')
  const [modal, show] = useState(''),
    [busy, lock] = useState(''),
    [error, fail] = useState('')
  const [q, search] = usePanelState(route,'title',initialWork?.title || ''),
    [filter, narrow] = usePanelState(route,'state','')
  const [page,turn] = usePanelState(route,'studioPage',0)
  const [volumes, plan] = useState<Volume[]>([]),
    [name, rename] = useState(''),
    [first, start] = useState(1)
  const [book, setBook] = useState(initialWork?.kind === 'Novel' ? initialWork.id : ''),
    [tracks, arrange] = useState<AudioChapter[]>([]),
    [media, files] = useState<string[]>([])
  const [mode, setMode] = useState('book'),
    [vad, detector] = useState('firered'),
    [reference, link] = useState('')
  const [output, preview] = useState<Output>(),
    [drag, hover] = useState(false)
  const manga = section === 'mangas'
  const subtitles = section === 'legendas'
  const acceleration =
    machine?.device === 'auto' && (manga ? machine.manga : machine.kitsune || machine.kanaria)
  const all = status?.jobs || []
  const works = new Map(api.db.works.map((w) => [w.id, w]))
  const jobs = all
    .filter((j) => (manga ? j.kind === 'Mangá' : subtitles
      ? ['Escuta','Vídeo'].includes(j.kind) : ['Novel', 'Escuta'].includes(j.kind)))
    .sort((a, b) => natural(a.title, b.title))
  const list = jobs.filter(
    (j) =>
      (!filter || (filter==='active'? !!j.online&&['queued','running'].includes(j.state) : filter==='attention' ? !j.online||!['running','queued','done'].includes(j.state) : filter === j.state && (filter!=='done'||!!j.online))) &&
      [j.title, works.get(j.work)?.series, works.get(j.work)?.shelves]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  )
  const pageStart=Math.min(page,Math.max(0,Math.ceil(list.length/6)-1))*6
  const visible = list.slice(pageStart,pageStart+6)
  const ids = visible.map(j=>j.work)
  const selected = jobs.filter((j) => chosen.includes(j.work))
  const picked = selected.map((j) => j.work)
  const item = selected.length === 1 ? works.get(picked[0]) : undefined
  const available = selected.filter((j) => j.online)
  const actionable = available.filter(j=>!['queued','running'].includes(j.state))
  const inProgress = available.length - actionable.length
  const disconnected = selected.length - available.length
  const active = jobs.filter((j) => ['running', 'queued'].includes(j.state))
  const done = jobs.filter((j) => j.online && j.state === 'done').length
  // A single reader serves all tabs. Coalesce notifications during an IPC call
  // and read the latest snapshot once more if a change arrived meanwhile.
  const pendingStatus=useRef<Promise<void>|null>(null)
  const dirty=useRef(false)
  function reload():Promise<void>{
    dirty.current=true
    if(!pendingStatus.current){
      pendingStatus.current=(async()=>{
        while(dirty.current){
          dirty.current=false
          try{setStatus(await library<QueueStatus>('status'))}
          catch(e){fail(notifyError(e))}
        }
      })().finally(()=>{pendingStatus.current=null})
    }
    return pendingStatus.current
  }
  function configure(){
    return run('Consultando o dispositivo',async()=>{
      const info=await call<Machine>('accelerator')
      machineInfo(info)
      chooseDevice(info.device)
      chooseModel(info.model)
      show('hardware')
    },false)
  }
  useEffect(() => {
    void reload()
    call<Machine>('accelerator')
      .then(machineInfo)
      .catch((e) => fail(notifyError(e)))
    library<boolean>('studioEngine')
      .then(setEngine)
      .catch(() => setEngine(false))
    const timer = setInterval(reload, 2200)
    window.addEventListener('nagi-jobs', reload)
    return () => {
      clearInterval(timer)
      window.removeEventListener('nagi-jobs', reload)
    }
  }, [])
  function close() {
    if (!busy) {
      show('')
      fail('')
    }
  }
  async function run(label: string, fn: () => Promise<string | void>, refresh = true) {
    if (busy) return
    fail('')
    lock(label)
    try {
      const info = await fn()
      if (refresh) {
        wake()
        await reload()
        await api.refresh()
        select([])
        show('')
      }
      if (info) api.msg(info)
    } catch (e) {
      fail(notifyError(e))
    } finally {
      lock('')
    }
  }
  function batch(action: string, keys = picked, extra = {}) {
    return run('Atualizando seleção', async () => {
      const count = await library<number>('batch', { action, ids: keys, ...extra })
      return count === 1 ? 'Uma obra atualizada.' : count + ' obras atualizadas.'
    })
  }
  async function intake(paths: string[]) {
    if (!paths.length) return
    if (manga) {
      const arr: Volume[] = []
      for (const volume of groupInputs(paths)) {
        if (
          ext(volume.path) === 'epub' &&
          (await library('epubKind', { path: volume.path })) !== 'Mangá'
        )
          throw Error('Este EPUB contém texto corrido. Use Livros e áudio.')
        if (/\.(cbz|zip)$/i.test(volume.path))
          arr.push(...(await library<Volume[]>('volumePlan', { path: volume.path })))
        else arr.push(volume)
      }
      for (const path of paths.filter((x) => !mangaExt.includes(ext(x) || '')))
        arr.push(...(await library<Volume[]>('volumePlan', { path })))
      if (!arr.length) throw Error('Selecione imagens ou volumes.')
      plan(arr.sort((a, b) => natural(a.path, b.path)))
      rename('')
      start(1)
      show('volumes')
      return
    }
    const books = paths.filter((x) => /\.(txt|epub)$/i.test(x))
    if (subtitles && books.length) throw Error('Para sincronizar um livro, abra Livros e áudio.')
    for (const path of books)
      if (ext(path) === 'epub' && (await library('epubKind', { path })) === 'Mangá')
        throw Error('Este EPUB tem páginas de mangá. Abra Mangás para processá-lo.')
    const recordings = paths.filter((x) => audioExt.includes(ext(x) || ''))
    if (!books.length && !recordings.length) {
      if (paths.length === 1 && !subs.includes(ext(paths[0]) || '')) {
        rename(paths[0])
        show('watch')
        return
      }
      throw Error('Selecione um livro, áudio ou vídeo.')
    }
    if (books.length > 1 || recordings.some((x) => mediaKind(x) === 'Vídeo') || !books.length) {
      files([...books, ...recordings])
      show('files')
      return
    }
    setBook(books[0])
    detector('firered')
    files(recordings)
    arrange(
      recordings.length > 1 ? await library<AudioChapter[]>('chapterOrder', { paths: recordings }) : [],
    )
    setMode(engine ? 'book' : 'auto')
    show('pair')
  }
  useEffect(() => {
    if (!isTauri() || section === 'online' || section === 'fila' || section === 'downloads' || modal || busy) return
    const dispose = getCurrentWebview().onDragDropEvent((e) => {
      hover(e.payload.type === 'over' || e.payload.type === 'enter')
      if (e.payload.type === 'drop') {
        const paths = e.payload.paths
        void run('Lendo arquivos', () => intake(paths), false)
      }
    })
    return () => {
      void dispose.then((f) => f())
    }
  }, [section, modal, busy, engine])
  function pick(dir = false) {
    return run(
      'Lendo arquivos',
      async () => {
        const input = dir
          ? await open({ directory: true })
          : await open({
              multiple: true,
              filters: [
                {
                  name: manga ? 'Mangás' : subtitles ? 'Áudio e vídeo' : 'Livros e áudio',
                  extensions: manga ? mangaExt : subtitles ? audioExt : ['epub', 'txt', ...voices],
                },
              ],
            })
        if (input) await intake(Array.isArray(input) ? input : [input])
      },
      false,
    )
  }
  const add = (path: string) =>
    call<string>('addWork', { path, title: base(path).replace(/\.[^.]+$/, ''), kind: mediaKind(path) })
  function saveInput() {
    return run('Adicionando à biblioteca', async () => {
      if (modal === 'pair') {
        const work = await add(book)
        if (tracks.length > 1) await library('setChapters', { work, paths: tracks.map((x) => x.path) })
        else if (media[0]) await call('attach', { work, path: media[0] })
        if (mode === 'book' && media.length)
          await library('batch', { action: 'subthx', ids: [work], mode, vad })
        else await library('retry', { work })
        return 'Livro adicionado à fila.'
      }
      if (modal === 'watch') {
        await library('watch', { path: name })
        return 'Monitoramento ativado.'
      }
      const items = modal === 'files' ? media : volumes
      const added: string[] = [],
        errors: string[] = []
      for (const [i, x] of items.entries()) {
        lock('Importando ' + (i + 1) + ' de ' + items.length)
        try {
          added.push(
            typeof x === 'string'
              ? await add(x)
              : await library<string>('importVolume', { ...x, shelf: name.trim() }),
          )
        } catch (e) {
          errors.push((typeof x === 'string' ? base(x) : x.title) + ' · ' + notifyError(e))
        }
      }
      if (!errors.length && modal === 'volumes' && name.trim() && added.length) {
        await library('batch', {
          action: 'series',
          ids: [...new Set(added)],
          name: name.trim(),
          start: first,
        })
      }
      if (errors.length) {
        await api.refresh()
        wake()
        throw Error(added.length + ' importados. ' + errors.join(' · '))
      }
      return new Set(added).size + ' obra(s) na biblioteca.'
    })
  }
  const handle = (id: string, shift = false) => {
    select(range(list.map(j=>j.work), anchor.current, id, chosen, shift))
    if (!shift) anchor.current = id
  }
  const actions = (job: Job) => (
    <>
      {!!job.output && (
        <button
          className="secondary"
          title="Prévia e exportação da legenda"
          onClick={() =>
            run(
              'Abrindo legenda',
              async () => {
                preview(await library<Output>('studioOutput', { work: job.work }))
                select([job.work])
                show('output')
              },
              false,
            )
          }
        >
          <Subtitles />
          Legenda
        </button>
      )}
      {job.state === 'queued' && (
        <button
          title="Priorizar"
          className="icon"
          onClick={() =>
            run('Priorizando', async () => {
              await library('priority', { work: job.work })
            })
          }
        >
          <ArrowUp />
        </button>
      )}
      {['running', 'queued'].includes(job.state) ? (
        <button className="icon" title="Interromper" onClick={() => batch('cancel', [job.work])}>
          <Square />
        </button>
      ) : (
        <button
          disabled={!job.online}
          title={job.state === 'cancelled' ? 'Retomar' : 'Reprocessar'}
          className="icon"
          onClick={() => batch('retry', [job.work])}
        >
          {job.state === 'cancelled' ? <Play /> : <RefreshCw />}
        </button>
      )}
      <button
        className="icon"
        title="Detalhes da obra"
        disabled={!works.has(job.work)}
        onClick={() => detail(works.get(job.work)!)}
      >
        <ChevronRight />
      </button>
    </>
  )
  const booksOnly = selected.every((j) => j.kind === 'Novel')
  const recordingsOnly = selected.every((j) => j.kind !== 'Novel')
  const blocked=jobs.filter(j=>!j.online||!['running','queued','done'].includes(j.state))
  const Icon=manga?ScanText:subtitles?Subtitles:AudioLines
  const canRun = available.length === selected.length && !selected.some((j) => j.state === 'running')
  const canExport =
    canRun &&
    selected.every(
      (j) => j.state === 'done' && works.has(j.work) && ext(works.get(j.work)!.path) !== 'pdf',
    )
  const problem = error && (
    <div className="error studio-error" role="alert">
      {error}
      <button className="icon" aria-label="Dispensar" onClick={() => fail('')}>
        <X />
      </button>
    </div>
  )
  const wait = busy && (
    <div className="line">
      <LoaderCircle className="spin" />
      {busy}
    </div>
  )
  const title: Record<string, string> = {
    hardware: 'Processamento local',
    volumes: 'Importar volumes',
    files: 'Adicionar arquivos',
    pair: 'Livro e narração',
    watch: 'Monitorar pasta',
    sub: 'Legendas com SubThx',
    output: 'Prévia da legenda',
    series: 'Organizar série',
    clear: 'Refazer reconhecimento',
    rename: 'Renomear obra',
  }
  return (
    <div className="studio workshop" data-tool={section}>
      <nav className="subtabs" aria-label="Ferramentas de processamento">
        {panels.map(([id, label, Icon]) => (
          <button key={id} aria-pressed={section === id} onClick={() => {
            if(id!==section){ if(!route){select([]);search('');narrow('');turn(0)} anchor.current='';go(id) }
          }}>
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      {section === 'downloads' ? (
        <DownloadManager api={api} detail={detail}/>
      ) : section === 'online' ? (
        <Online api={api} go={go} />
      ) : section === 'fila' ? (
        <>
          {!modal&&problem}
          <LibraryQueue route={route} api={api} state={status} reload={reload} hardware={configure} busy={!!busy}
            open={id=>{const item=works.get(id);if(item)detail(item);else api.msg('A obra não está mais na biblioteca.')}}
            device={machine?.name}
            acceleration={!machine?'Configurar processamento':machine.device==='cpu'?'CPU · Configurar':
              machine.manga||machine.kitsune||machine.kanaria||machine.alignment?
                'CUDA automático · Configurar':machine.name?'Configurar GPU':'CPU · Configurar'}/>
          <details className="task-settings"><summary>Identificação das obras</summary><IdentitySettings api={api} /></details>
        </>
      ) : (
        <>
          <section className={'wk-intake wk-prepare'+(drag?' dropping':'')}>
            <div className="wk-primary">
            <span className="wk-icon"><Icon/></span>
            <div>
            <h2>
              {drag
                ? 'Solte para conferir os arquivos'
                : manga
                  ? 'Preparar mangás'
                    : subtitles ? 'Gerar e revisar legendas' : 'Sincronizar texto e voz'}
            </h2>
            <p>
              {manga
                ? 'Importe volumes ou arraste uma pasta de imagens para reconhecer os balões.'
                  : subtitles ? 'Escolha áudio ou vídeo para gerar legendas. Confira os trechos antes de exportar.'
                  : 'Arraste o EPUB ou TXT com os capítulos de áudio. Para vídeos, abra Legendas.'}
            </p>
            <div className="line wrap">
              <button className="primary" disabled={!!busy} onClick={() => pick()}>
                <Files />
                {manga ? 'Adicionar volumes' : 'Escolher arquivos'}
              </button>
              <button disabled={!!busy} className="secondary" onClick={() => pick(true)}>
                <FolderOpen />
                {manga ? 'Importar pasta' : 'Monitorar pasta'}
              </button>
              {!manga && !subtitles && (
                <button
                  className="textbtn"
                  onClick={() => {
                    setBook('')
                    detector('firered')
                    files([])
                    arrange([])
                    setMode(engine ? 'book' : 'auto')
                    show('pair')
                  }}
                >
                  Combinar arquivos <ChevronRight />
                </button>
              )}
            </div>
            </div></div>
            <div className="wk-status">
              <header><b>Processamento local</b>
                <button type="button" className="textbtn" aria-label="Processamento local" title="Configurar aceleração e modelos" disabled={!!busy} onClick={configure}>
                  <Cpu/>{!machine?'Configurar':acceleration?'CUDA auto':'CPU'}<SlidersHorizontal/>
                </button>
              </header>
              <div className="wk-stats">
                {([['Prontos',done,'done'],['Em curso',active.filter(j=>j.online).length,'active'],['A conferir',blocked.length,'attention']] as const).map(([label,n,state])=>(
                  <button key={label} aria-pressed={filter===state} onClick={()=>{turn(0);narrow(filter===state?'':state);search('');select([])}}>
                   <span>{label}</span><b>{n}</b>
                  </button>))}
              </div>
            </div>
          </section>
          {!modal && (
            <>
              {problem}
              {wait}
            </>
          )}
          <div className="line spread wrap studio-head">
            <h3>
              {manga ? 'Volumes' : subtitles?'Gravações':'Livros e áudios'}{' '}
              {status && (
                <small>
                  {list.length===jobs.length?jobs.length:list.length+' de '+jobs.length}
                </small>
              )}
            </h3>
            <div className="line wrap">
              {manga && (
                <button
                  className="textbtn"
                  disabled={
                    !list.some((j) => j.online && !['queued', 'running', 'done'].includes(j.state))
                  }
                  onClick={() =>
                    batch(
                      'missing',
                      list
                        .filter((j) => j.online && !['queued', 'running', 'done'].includes(j.state))
                        .map((j) => j.work),
                    )
                  }
                >
                  <ScanText />
                  Gerar OCR pendente
                </button>
              )}
              <button
                disabled={!status}
                className="secondary"
                onClick={() =>
                  run('Atualizando a fila', async () => {
                    await library('pause', { value: !status?.paused })
                  })
                }
              >
                {status?.paused ? <Play /> : <Pause />}
                {status?.paused ? 'Retomar fila' : 'Pausar fila'}
              </button>
            </div>
          </div>
          {status?.paused && (
            <p className="studio-warning">{all.some(j=>j.state==='running')
              ? 'Pausando após a etapa atual.' : 'Fila pausada. Retome para continuar o processamento.'}</p>
          )}
          {!status ? (
            <div role="status" className="studio-empty">
              Carregando a fila…
            </div>
          ) : jobs.length > 0 ? (
            <section className="panel studio-list">
              <div className="line tools wrap">
                <input
                  type="checkbox"
                  aria-label="Selecionar todos os visíveis"
                  checked={!!ids.length && ids.every((id) => chosen.includes(id))}
                  onChange={(e) => select(e.target.checked ? [...new Set([...chosen,...ids])] : chosen.filter(id=>!ids.includes(id)))}
                />
                <div className="search">
                  <Search />
                  <input
                    value={q}
                    onChange={(e) => {
                      turn(0);search(e.target.value)
                      select([])
                    }}
                    placeholder="Filtrar pelo título"
                  />
                </div>
                <select
                  aria-label="Estado da tarefa"
                  value={filter}
                  onChange={(e) => {
                    turn(0);narrow(e.target.value)
                    select([])
                  }}
                >
                  <option value="">Todos os estados</option><option value="active">Em curso</option><option value="attention">A conferir</option>
                  {Object.entries(labels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <Pages total={list.length} page={page} size={6} set={turn}/>
                <small><button className="textbtn" onClick={()=>go('fila')}><ListChecks/>Ver fila <ChevronRight/></button></small>
              </div>
              {!!picked.length && (
                <div className="line wrap tools selected-tools">
                  <b>
                    {picked.length} {picked.length === 1 ? 'selecionado' : 'selecionados'}
                  </b>
                  <small role="status">
                    {actionable.length} disponíveis para reprocessar
                    {inProgress>0 && ' · '+inProgress+' já em fila ou em execução'}
                    {disconnected>0 && ' · '+disconnected+' sem acesso ao arquivo'}
                  </small>
                  {manga ? (
                    <>
                      <button
                        onClick={() => {
                          rename(item?.series || '')
                          start(1)
                          show('series')
                        }}
                      >
                        <Layers3 />
                        Organizar série
                      </button>
                      <button
                        disabled={!canExport}
                        title="Volumes de imagens, CBZ ou ZIP já processados"
                        onClick={() =>
                          run('Exportando volumes', async () => {
                            const set = picked.map((key) => works.get(key)!)
                            const title = (item?.title || set[0].series || 'Mangás')
                              .replace(/[<>:"/\\|?*]/g, '_')
                              .slice(0, 85)
                            const path = await save({
                              defaultPath: title + '.zip',
                              filters: [{ name: 'ZIP Mokuro', extensions: ['zip'] }],
                            })
                            if (!path) return
                            await exportVolumes(set, path, (n) =>
                              lock('Preparando volume ' + n + ' de ' + set.length),
                            )
                            return set.length === 1
                              ? 'Volume exportado com texto Mokuro.'
                              : set.length + ' volumes exportados em um ZIP.'
                          })
                        }
                      >
                        <Download />
                        ZIP Mokuro
                      </button>
                      <button disabled={!canRun} onClick={() => show('clear')}>
                        <ScanText />
                        Refazer OCR
                      </button>
                    </>
                  ) : (
                    <button
                      disabled={!engine || !canRun || !(booksOnly || recordingsOnly)}
                      onClick={() => {
                        setMode(booksOnly ? 'book' : 'gen')
                        detector(booksOnly ? 'firered' : 'pyannote')
                        link('')
                        show('sub')
                      }}
                    >
                      <AudioLines />
                      {subtitles ? 'Gerar legendas' : 'SubThx'}
                    </button>
                  )}
                  {item && (
                    <button
                      onClick={() => {
                        rename(item.title)
                        show('rename')
                      }}
                    >
                      Renomear
                    </button>
                  )}
                  {selected.some((j) => ['running', 'queued'].includes(j.state)) && (
                    <button onClick={() => batch('cancel')}>
                      <Square />
                      Interromper
                    </button>
                  )}
                  {actionable.length>0 && (
                    <button onClick={() => batch('retry',actionable.map(j=>j.work))}>
                      <RefreshCw />
                      Reprocessar ({actionable.length})
                    </button>
                  )}
                  <button aria-label="Limpar seleção" onClick={() => select([])}>
                    <X />
                  </button>
                </div>
              )}
              {!manga && !!picked.length && !booksOnly && !recordingsOnly && (
                <p>Selecione livros ou mídias de áudio e vídeo separadamente.</p>
              )}
              {visible.map((j) => {
                const w = works.get(j.work)
                return (
                  <div
                    className={'studio-row ' + (chosen.includes(j.work) ? 'marked' : '')}
                    key={j.work}
                  >
                    <input
                      type="checkbox"
                      aria-label={'Selecionar ' + j.title}
                      checked={chosen.includes(j.work)}
                      onChange={() => {}}
                      onClick={(e) => handle(j.work, e.shiftKey)}
                    />
                    <button
                      className="studio-entry" data-origin={'studio-'+j.work}
                      disabled={!w}
                      onClick={(e) =>
                        e.shiftKey || e.ctrlKey ? handle(j.work, e.shiftKey) : openWork(w!)
                      }
                    >
                      {w && <Artwork work={w} />}
                      <span>
                        <b>{j.title}</b>
                        <small>
                          {[
                            manga && w?.part != null
                              ? 'Vol. ' + w.part
                              : j.kind === 'Novel'
                                ? 'Livro'
                                : j.kind,
                            j.audio ? 'Com narração' : '',
                            j.detail
                              .replace(
                                /(\d+) (trecho|página)\(s\)/g,
                                (_, n, unit) => n + ' ' + unit + (n === '1' ? '' : 's'),
                              )
                              .replace('1 balões reconhecidos', '1 balão reconhecido') ||
                              base(w?.path || ''),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                        {j.state === 'running' && (
                          <progress aria-label={'Avanço de '+j.title} max={j.total || 1} value={j.total ? j.done : undefined} />
                        )}
                      </span>
                    </button>
                    <span className={'state-tag ' + j.state}>
                      {j.online ? labels[j.state] : 'Desconectado'}
                    </span>
                    <div className="line">{actions(j)}</div>
                  </div>
                )
              })}
              {!list.length && <p>Nenhuma obra com esses filtros. <button className="textbtn" onClick={()=>{search('');narrow('')}}>Limpar filtros</button></p>}
            </section>
          ) : (
            <div className="studio-empty">
              <FolderInput />
              <b>{manga ? 'Adicione um volume para começar' : subtitles?'Escolha áudio ou vídeo para legendar':'Adicione um livro ou uma gravação'}</b>
              <small>
                Você também pode acompanhar uma pasta e preparar as novas obras automaticamente.
              </small>
              <button onClick={() => go('fila')} className="textbtn">
                <FolderPlus />
                Fila e pastas
              </button>
            </div>
          )}
          {!manga && engine === false && (
            <p>
              SubThx indisponível. Confira Motores/SubThx. A sincronização local do leitor continua
              disponível.
            </p>
          )}
        </>
      )}

      {modal && (
        <Modal title={title[modal]} close={close} wide={modal === 'output'}>
          <div className="stack studio-form">
            {modal === 'hardware' && machine && (
              <>
                <div className="machine-info">
                  <Cpu />
                  <div>
                    <b>{machine.name || 'GPU NVIDIA indisponível'}</b>
                    <small>
                      {machine.total
                        ? (machine.free / 1024).toFixed(1).replace('.', ',') +
                          ' de ' +
                          Math.round(machine.total / 1024) +
                          ' GB de VRAM livres'
                        : 'O Nagi pode processar os arquivos na CPU.'}
                    </small>
                  </div>
                </div>
                {problem}
                {machine.name && <div className="accelerator-setup">
                  <b>{machine.local?'CUDA instalado':'Aceleração de OCR e alinhamento'}</b>
                  {!machine.local && <small>Baixa 1,29 GB de bibliotecas privadas do Nagi. O teste usa uma imagem local e verifica os dois modelos de OCR.</small>}
                  <button type="button" className="secondary" disabled={!!busy} onClick={()=>
                    run('Preparando CUDA e testando os modelos…',async()=>{
                      await install('cuda13','Aceleração CUDA')
                      machineInfo(await call<Machine>('accelerator',{device:'auto',model}))
                      chooseDevice('auto')
                      return 'Teste de OCR aprovado na GPU. CUDA automático ativado.'
                    },false)
                  }><Cpu/>{busy ? 'Preparando GPU…' : machine.local?'Testar e ativar GPU':'Configurar GPU automaticamente'}</button>
                  {busy && <progress aria-label="Configurando GPU"/>}
                </div>}
                <label>
                  Dispositivo
                  <select value={device} onChange={(e) => chooseDevice(e.target.value)}>
                    <option value="auto">Automático · Priorizar CUDA</option>
                    <option value="cpu">Somente CPU</option>
                  </select>
                </label>
                <label>
                  Reconhecimento de voz no SubThx
                  <select
                    value={model}
                    disabled={device === 'cpu'}
                    onChange={(e) => chooseModel(e.target.value)}
                  >
                    <option value="auto">Automático por tarefa</option>
                    <option value="kitsune" disabled={!machine.kitsune}>
                      Kitsune 0.05B · Rápido
                    </option>
                    <option value="kanaria" disabled={!machine.kanaria}>
                      Kanaria 1.0 · Transcrição
                    </option>
                  </select>
                </label>
                <div className="compute-models">
                  <div>
                    <b>Mangá</b>
                    <span>CharSpot Small · {device === 'auto' && machine.manga ? 'CUDA' : 'CPU'}</span>
                  </div>
                  <div><b>Alinhamento Qwen3</b><span>{device==='auto' && machine.alignment?'CUDA':'CPU local'}</span></div>
                  {['Livro com áudio', 'Transcrição'].map((label, i) => {
                    const useKanaria =
                      machine.kanaria && (model === 'kanaria' || (i === 1 && model === 'auto'))
                    const name =
                      device === 'cpu'
                        ? 'CPU local'
                        : useKanaria
                          ? 'Kanaria · CUDA'
                          : machine.kitsune
                            ? 'Kitsune · CUDA'
                            : 'CPU local'
                    return (
                      <div key={label}>
                        <b>{label}</b>
                        <span>{name}</span>
                      </div>
                    )
                  })}
                </div>
                <small>
                  O Nagi ajusta o lote à memória livre e usa a CPU se a GPU estiver indisponível. A
                  mudança vale para as próximas tarefas. Seus arquivos permanecem no computador.
                </small>
                <button
                  disabled={!!busy}
                  className="primary"
                  onClick={() =>
                    run('Salvando', async () => {
                      machineInfo(await call<Machine>('accelerator', { device, model }))
                      return 'Processamento atualizado.'
                    })
                  }
                >
                  <Check />
                  Salvar
                </button>
              </>
            )}
            {['volumes', 'files', 'pair', 'watch'].includes(modal) && (
              <>
                {modal === 'watch' && (
                  <>
                    <b>{name}</b>
                    <p>
                      O Nagi vai verificar essa pasta e subpastas enquanto estiver aberto e preparar
                      novas obras automaticamente.
                    </p>
                  </>
                )}
                {modal === 'volumes' && (
                  <>
                    <small>
                      O Nagi reconhece o texto de todos os volumes na fila, mesmo com o leitor fechado.
                      Os trechos Mokuro e as correções manuais têm prioridade.
                    </small>
                    <label>
                      Série e pasta da coleção · opcional
                      <input
                        value={name}
                        onChange={(e) => rename(e.target.value)}
                        placeholder="Nome da série"
                      />
                    </label>
                    {name.trim() && (
                      <label>
                        Volume inicial na ordem acima
                        <input
                          type="number"
                          min={0}
                          max={99999}
                          step={1}
                          value={first}
                          onChange={(e) =>
                            start(Math.min(99999, Math.max(0, Math.trunc(Number(e.target.value)))))
                          }
                        />
                      </label>
                    )}
                    <div className="scroll-items">
                      {volumes.map((x, i) => (
                        <div key={x.path + (x.member || '')} className="line">
                          <div className="grow">
                            <input
                              aria-label={'Título do volume ' + (i + 1)}
                              value={x.title}
                              onChange={(e) =>
                                plan(
                                  volumes.map((v, j) => (j === i ? { ...v, title: e.target.value } : v)),
                                )
                              }
                            />
                            <small>
                              {x.member
                                ? x.member + ' · '
                                : x.pages
                                  ? x.pages + (x.pages === 1 ? ' página · ' : ' páginas · ')
                                  : ''}
                              {x.path}
                            </small>
                          </div>
                          <button
                            className="icon"
                            title="Retirar da importação"
                            disabled={!!busy}
                            onClick={() => plan(volumes.filter((v) => v !== x))}
                          >
                            <X />
                          </button>
                        </div>
                      ))}
                    </div>
                    <small>
                      O Nagi guarda uma cópia de cada volume. Imagens soltas e arquivos RAR são
                      importados em CBZ.
                    </small>
                  </>
                )}
                {modal === 'files' && (
                  <div className="scroll-items">
                    {media.map((f) => (
                      <div className="row" key={f}>
                        <b>{base(f)}</b>
                        <small>{mediaKind(f)}</small>
                      </div>
                    ))}
                  </div>
                )}
                {modal === 'pair' && (
                  <>
                    <label>Livro</label>
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          'Selecionando',
                          async () => {
                            const f = await choose(['txt', 'epub'])
                            if (
                              f &&
                              ext(f) === 'epub' &&
                              (await library('epubKind', { path: f })) === 'Mangá'
                            )
                              throw Error(
                                'Este EPUB tem páginas de mangá. Abra Mangás para processá-lo.',
                              )
                            if (f) setBook(f)
                          },
                          false,
                        )
                      }
                    >
                      <BookOpen />
                      {book ? base(book) : 'Selecionar EPUB ou TXT'}
                    </button>
                    <label>Narração</label>
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          'Ordenando os capítulos',
                          async () => {
                            const data = await open({
                              multiple: true,
                              filters: [{ name: 'Áudio', extensions: voices }],
                            })
                            if (!data?.length) return
                            const order =
                              data.length > 1
                                ? await library<AudioChapter[]>('chapterOrder', { paths: data })
                                : []
                            arrange(order)
                            files(data)
                          },
                          false,
                        )
                      }
                    >
                      <AudioLines />
                      {media.length === 1 ? base(media[0]) : 'Selecionar um ou mais áudios'}
                    </button>
                    {!!tracks.length && <ChapterOrder order={tracks} arrange={arrange} busy={!!busy} />}
                    {!!media.length && (
                      <label>
                        Sincronização
                        <select value={mode} onChange={(e) => setMode(e.target.value)}>
                          <option value="auto">Automática · legenda ou voz local</option>
                          {!!engine && (
                            <option value="book">
                              SubThx · {acceleration ? 'CUDA automático' : 'CPU'}
                            </option>
                          )}
                        </select>
                      </label>
                    )}
                    <small>
                      A ordem acima define a narração. Os tempos ajustados no leitor ficam protegidos.
                    </small>
                  </>
                )}
                <button
                  className="primary"
                  disabled={
                    !!busy ||
                    (modal === 'volumes' && (!volumes.length || volumes.some((x) => !x.title.trim()))) ||
                    (modal === 'pair' && !book)
                  }
                  onClick={saveInput}
                >
                  <Check />
                  {modal === 'watch'
                    ? 'Ativar monitoramento'
                    : modal === 'pair' && media.length
                      ? 'Adicionar e sincronizar'
                      : modal === 'volumes'
                        ? 'Importar e gerar OCR'
                        : 'Adicionar à fila'}
                </button>
              </>
            )}
            {['rename', 'series'].includes(modal) && (
              <>
                <label>
                  {modal === 'series' ? 'Nome da série' : 'Título na biblioteca'}
                  <input
                    autoFocus
                    maxLength={100}
                    value={name}
                    onChange={(e) => rename(e.target.value)}
                  />
                </label>
                {modal === 'series' && (
                  <>
                    <label>
                      Primeiro volume
                      <input
                        type="number"
                        min={0}
                        max={99999}
                        value={first}
                        onChange={(e) => start(Number(e.target.value))}
                      />
                    </label>
                    <div className="scroll-items">
                      {selected.map((x, i) => (
                        <small key={x.work}>
                          {i + first} · {x.title}
                        </small>
                      ))}
                    </div>
                  </>
                )}
                <button
                  className="primary"
                  disabled={!name.trim() || !!busy}
                  onClick={() => batch(modal, picked, { name, start: first })}
                >
                  Salvar
                </button>
              </>
            )}
            {modal === 'clear' && (
              <>
                <p>
                  O Nagi vai refazer o OCR de {picked.length} volume(s). Páginas corrigidas manualmente e
                  textos Mokuro serão mantidos.
                </p>
                <button className="primary" disabled={!!busy} onClick={() => batch('clear')}>
                  Refazer OCR automático
                </button>
              </>
            )}
            {modal === 'sub' && (
              <>
                <b>{item?.title || picked.length + ' obras'}</b>
                <label>
                  Tarefa
                  <select value={mode} onChange={(e) => setMode(e.target.value)}>
                    {(booksOnly ? ['book'] : item ? ['gen', 'words', 'retime'] : ['gen', 'words']).map(
                      (k) => (
                        <option key={k} value={k}>
                          {names[k]}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                {mode === 'retime' && (
                  <button
                    className="secondary"
                    onClick={() =>
                      run(
                        'Selecionando',
                        async () => {
                          const f = await choose(subs)
                          if (f) link(f)
                        },
                        false,
                      )
                    }
                  >
                    <Subtitles />
                    {reference ? base(reference) : 'Escolher SRT, VTT ou ASS'}
                  </button>
                )}
                <label>
                  Detecção de voz
                  <select value={vad} onChange={(e) => detector(e.target.value)}>
                    <option value="pyannote">Pyannote</option>
                    <option value="firered">FireRed</option>
                  </select>
                </label>
                {booksOnly && selected.some((j) => !j.audio) && (
                  <p>Use “Combinar arquivos” para vincular uma narração aos livros sem áudio.</p>
                )}
                <small>
                  Reconhecimento local com {acceleration ? 'CUDA automático' : 'CPU'}. A legenda fica
                  disponível para conferir e exportar. Tempos manuais são preservados.
                </small>
                <button
                  className="primary"
                  disabled={
                    !!busy ||
                    (mode === 'retime' && !reference) ||
                    (booksOnly && selected.some((j) => !j.audio))
                  }
                  onClick={() => batch('subthx', picked, { mode, vad, reference })}
                >
                  <Play />
                  Iniciar processamento
                </button>
              </>
            )}
            {modal === 'output' && output && item && (
              <>
                <div>
                  <b>{item.title}</b>
                  <small>
                    {names[output.mode]} · {output.engine && output.engine + ' · '}
                    {new Date(output.stamp).toLocaleString('pt-BR')}
                  </small>
                </div>
                <div className="scroll-items cues-preview">
                  {parseSubs(output.content).map((x, i) => (
                    <div key={i}>
                      <time>{timestamp(x.s)}</time>
                      <span lang="ja">{x.body}</span>
                    </div>
                  ))}
                </div>
                <div className="line wrap">
                  {['srt', 'vtt'].map((format) => (
                    <button
                      className="secondary"
                      key={format}
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          'Exportando',
                          async () => {
                            const path = await save({
                              defaultPath: item.title.replace(/[<>:"/\\|?*]/g, '_') + '.ja.' + format,
                              filters: [{ name: format.toUpperCase(), extensions: [format] }],
                            })
                            if (path) {
                              await call('writeSrt', {
                                path,
                                content: format === 'vtt' ? vtt(output.content) : output.content,
                              })
                              return 'Legenda exportada.'
                            }
                          },
                          false,
                        )
                      }
                    >
                      <Download />
                      {format.toUpperCase()}
                    </button>
                  ))}
                  {item.kind !== 'Novel' && item.subtitle !== output.path && (
                    <button
                      className="primary"
                      disabled={!!busy}
                      onClick={() =>
                        run('Vinculando', async () => {
                          await call('subtitle', { id: item.id, path: output.path })
                          return 'Legenda vinculada ao player.'
                        })
                      }
                    >
                      Usar no player
                    </button>
                  )}
                  <button className="textbtn" onClick={() => openWork(item)}>
                    Abrir obra
                    <ChevronRight />
                  </button>
                </div>
              </>
            )}
            {wait}
            {modal !== 'hardware' && problem}
          </div>
        </Modal>
      )}
    </div>
  )
}
