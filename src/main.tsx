import {context as reviewContext} from './reviewAnalysis'
import { ReviewMenu, ReviewInsights, readScope, reviewRoute } from './ReviewExtras'
import './reviewExtras.css'
import {Playlists} from './Playlists'
import { observeVideos, recoverVideoEndings } from './ChapterControls'
import {CloudSync,useCloudSync} from './CloudSync'
import { cardCitation } from './partPlan'
import { AddChoices } from './AddChoices'
import { AudioLevels } from './AudioLevels'
import { installLeveling } from './leveling'
import {SessionCorrection} from './SessionCorrection'
import { DesktopUpdate, useDesktopUpdate } from './DesktopUpdate'
import { ComponentManager } from './ComponentManager'
import { readerOptions, ReaderWindow } from './ReaderWindow'
import { isTauri } from '@tauri-apps/api/core'
import { listen, emitTo } from '@tauri-apps/api/event'
import { CardFrame } from './CardAppearance'
import { CardExplorer, type Location as CardLocation } from './CardExplorer'
import { CardBrowser } from './CardBrowser'
import { ReviewLookup } from './ReviewLookup'
import { optionsFor, scheduled } from './deckOptions'
import { defaultTiming, timingSource } from './deckTiming'
import { collections, groupSummary } from './series'
import { GroupDialog, type GroupTarget } from './GroupDialog'
import { SlidersHorizontal, Search as SearchIcon } from 'lucide-react'
import { Anki } from './Anki'
import { PackShelf, WebCards } from './Packs'
import { PassageSearch } from './LibraryQueue'
import { askSkill } from './plannerPanels'
import './planner.css'
import { eligible, recordAnswer, type SavedGrade } from './reviewQueue'
import { library as manageLibrary, useProcessing, wake } from './processing'
import {
  useIdentifications,
  IdentitySettings,
  IdentityDialog,
  identityLabel,
  CatalogPreview,
  online,
  type Preview,
} from './Identification'
import { workSection, identifyName, libraryTitle } from './identity'
import { senses } from './mining'
import { DictionarySettings, Frequency } from './Dictionaries'
import { DictionaryFlow, WordStats } from './GlossaryView'
import { usePronunciation } from './usePronunciation'
import { useEntry, VoicePicker } from './DictionaryEntry'
import { Offline } from './Offline'
import { Explorer, meta, sourceInfo } from './Catalog'
import { SavedRules, Pronunciation, filtered, type Rules } from './StudyTools'
import { deckGroups } from './deckGroups'
import { useDownloads } from './downloads'
import { Studio } from './Studio'
import { Folders, FolderEdit, foldersOf } from './Folders'
import { Wrench, FolderOpenDot, FolderPlus, Keyboard, Ellipsis, ListChecks } from 'lucide-react'
import { url } from './core'
import React, { useState, useEffect, useRef, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { open } from '@tauri-apps/plugin-dialog'
import {
  ArrowRight,
  BookOpen,
  BookOpenText,
  CalendarDays,
  Check,
  ChevronRight,
  CirclePlus,
  Clock3,
  Database,
  FilePlus2,
  Files,
  FolderOpen,
  History,
  House,
  Layers3,
  LibraryBig,
  Monitor,
  NotebookPen,
  Plus,
  Search,
  RefreshCw,
  Settings2,
  Sparkles,
  Timer,
  TrendingUp,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/manrope/index.css'
import {
  call,
  initial,
  type Data,
  type Work,
  type Entry,
  type Card,
  type Session,
  type Next,
  seen,
  base,
  choose,
  subs,
  ext,
  exts,
  voices,
  mediaKind,
  mediaFiles,
  time,
  mastery,
  sameDay,
  lengthLabel,
  notifyError,
  num,
  dateLabel,
  statuses,
  kinds,
} from './core'
import { Reader } from './Reader'
import { ChapterOrder, type AudioChapter } from './Sessions'
import { Flash, High, Modal, iconOf, Listen, type Services } from './ui'
import { LibraryExamples } from './LibraryExamples'
import { MotionConfig, motion } from 'motion/react'
import { Provider } from '@radix-ui/react-tooltip'
import { WindowBar, Finder, Tip } from './Window'
import {
  ArrowLeft,
  BookMarked,
  RotateCcw,
  MoveRight,
  PanelLeftClose,
  Flame,
  ChevronLeft,
  Play,
  CheckCircle2,
  Settings as Gear,
  GalleryVerticalEnd,
} from 'lucide-react'
import './style.css'
import './extended.css'
import './studio.css'
import './workspace.css'
import './immersion.css'
import './focus.css'
import './cards.css'
import './cardWeb.css'
import { AppearanceSettings } from './Appearance'
import { LayoutGrid, List, PanelsTopLeft, DoorOpen, FolderSync } from 'lucide-react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { WorkPage, Decks, titleOf } from './Shelves'
import { StudyTrend } from './StudyDashboard'
import { JlptProgress, StudyStats } from './JlptProgress'
import { setting } from './jlpt'
import {CompareSubs} from './CompareSubs'
import { createPortal } from 'react-dom'
import { Home } from './Home'
import { collectionReader } from './collectionReader'
import { loadDashboard, loadQueueCounts } from './homeSummary'
import { Dock, Shortcuts, Captures } from './Workspace'
import { usePreference } from './preferences'
import { lateral, reviewTotals, type Pin } from './navigation'
import { PanelRight } from 'lucide-react'
import './layout.css'
import { ReviewHub, QueueSummary, counts as queueCounts } from './ReviewHub'
import './collection.css'
import './edition.css'
import './update.css'
import './desktop22.css'
import './desktop23.css'
import './collectionFlow.css'
import './design/system.css'
import { openHub } from './focusHub.js'
import { lastPractice, activities } from './practiceSession.js'
import './design/navigation.css'
import { Navigation, NavigationToggle, useNavigationSize } from './design/Navigation'
import './design/home.css'
import { libraryDefaults } from './libraryIndex'
import { RefreshDossiers } from './WorkDossier'
import { Collection, CollectionNav } from './Collection'
import type {PassageState} from './passageDesk.js'
import { HybridLibrary, type ShelfState } from './HybridLibrary'
import './design/library.css'
import './design/study.css'
import {WindowBehavior,WindowPreferences} from './WindowBehavior'
import {OperationDock} from './Operations'
import './design/settings.css'
import { Artwork } from './Artwork'
import { PartEditor } from './PartEditor'
import { partOf, type Series } from './series'
import { VoicePanel } from './ui'
import { BatchImport } from './ImportDialog'
import { GraduationCap, Languages, ChartColumn, History as HistoryIcon, BookOpenCheck, Boxes } from 'lucide-react'
import { Modes, usePanelState } from './StageControls'
import { entries as preferences, SettingsNav, initialPanel, SchedulePanel, StoragePanel } from './ControlCenter'
import { ContextMenu, openMenu } from './ContextMenu'
import { RecycleBin } from './CardTrash'
import { Trash2 } from 'lucide-react'
import { Compass, Headphones } from 'lucide-react'
import { Training } from './Training'
import './design/v1.css'
import './stream.css'
import './design/focusHub.css'
import './design/stage.css'
import './design/studyStage.css'
import './design/operationsStage.css'
import './design/collectionTheme.css'
import './design/workStage.css'
import './design/studyPolish.css'
import './design/playerMenus.css'
import './design/workspaces.css'
import { sessionDay } from './collectionV2.js'
import { recordResult, resumeQueue, queueTitle, type Totals } from './studySession'
// Stable route names keep existing pins and shortcuts working.
const primary = [
  ['Início', House, 'Ctrl 1'],
  ['Biblioteca', LibraryBig, 'Ctrl 2'],
  ['Imersão', ChartColumn, 'Ctrl Shift I'],
  ['Descobrir', Compass, 'Ctrl 8'],
  ['Revisão', BookMarked, 'Ctrl 6'],
  ['Treinar', Headphones, 'Ctrl 7'],
  ['Cartões', Layers3, 'Ctrl 5'],
  ['Progresso', TrendingUp, 'Ctrl 9'],
  ['Dicionários', BookOpenText, 'Ctrl 4'],
  ['Ferramentas', ListChecks, 'Ctrl 3'],
  ['Configurações', Gear, 'Ctrl ,'],
] as const
const nav = [
  ...primary,
  ['Pastas', FolderPlus, ''],
  ['Buscar frases', SearchIcon, ''],
] as const
type Nav = (typeof nav)[number][0]
const labelOf = (n: Nav) => n==='Buscar frases'?'Trechos':n === 'Revisão' ? 'Revisar' : n === 'Ferramentas' ? 'Tarefas' : n
const availablePin = (p: Pin) => nav.some(([tab]) => tab === p.tab)
const tools: Nav[] = ['Biblioteca', 'Pastas', 'Buscar frases']
const destinations:Record<string,Nav> = {
  home:'Início', library:'Biblioteca', discover:'Descobrir', immersion:'Imersão',
  review:'Revisão', train:'Treinar', cards:'Cartões', dict:'Dicionários',
  progress:'Progresso', tasks:'Ferramentas', settings:'Configurações',
}
const areaOf = (page: Nav) => (tools.includes(page) ? 'Biblioteca' : page)
function Add({
  view,
  api,
  close,
  read,
  volumes,
}: {
  api: Services
  close: () => void
  read: (w: Work) => void
  volumes: (section: string) => void
    view: (id:string, action?: 'ocr') => void
}) {
  const [preview, identify] = useState<Preview>()
  const [match, setMatch] = useState(() => online(api))
  const [chapters, arrange] = useState<AudioChapter[]>()
  const [file, setFile] = useState(''),
    [sub, setSub] = useState(''),
    [kind, setKind] = useState('Vídeo'),
    [title, setTitle] = useState(''),
    [manual, mode] = useState(false)
  const [progress, setProgress] = useState(''),
    [status, setStatus] = useState(statuses[0]),
    [err, error] = useState(''),
    [busy, loading] = useState(false)
  const [choices,setChoices] = useState<{path:string;signature:string}[]|null>()
  const [skipSide,setSkipSide] = useState(false)
  const [autoSub, suggestSubtitle] = useState('')
  useEffect(() => {
    let active = true
    suggestSubtitle('')
    setChoices(undefined)
    setSkipSide(false)
    if (file && !manual && !chapters && (kind === 'Vídeo' || kind === 'Escuta')) {
      void manageLibrary<{path:string;signature:string}[]|null>('subtitleChoices',{path:file})
        .then(list=>{if(active)setChoices(Array.isArray(list)?list:null)})
        .catch(()=>{if(active)setChoices(null)})
      void manageLibrary<string|null>('subtitleForImport', { path: file })
        .then(path => { if (active && path) suggestSubtitle(path) })
        .catch(() => {})
    }
    return () => { active = false }
  }, [file, kind, manual, chapters])
  const [batch, setBatch] = useState<string[]>()
  async function pick(files = mediaFiles) {
    const audio = files.length === voices.length && files.every((ext, i) => ext === voices[i])
    const selected = await open({
      multiple: true,
      title: audio ? 'Selecione um áudio ou vários capítulos' : 'Escolha um ou mais arquivos',
      filters: [{ extensions: files, name: audio ? 'Áudio' : 'Obras' }],
    }).catch(e => { error(notifyError(e)); return null })
    if (selected && selected.length > 1 && !audio) {
      setBatch(selected)
      return
    }
    const f = selected?.[0]
    if (!f) return
    error('')
    arrange(undefined)
    if (Array.isArray(selected) && selected.length > 1) {
      loading(true)
      try {
        const list = await manageLibrary<AudioChapter[]>('chapterOrder', { paths: selected })
        arrange(list)
        setFile(f)
        setTitle(f.split(/[/\\]/).at(-2) || 'Audiobook')
        setSub('')
        setKind('Escuta')
      } catch (e) {
        error(notifyError(e))
      } finally {
        loading(false)
      }
      return
    }
    loading(true)
    try {
      const detected = /\.epub$/i.test(f)
        ? await manageLibrary<string>('epubKind', { path: f })
        : mediaKind(f)
      identify(undefined)
      setKind(detected)
      setFile(f)
      setTitle(base(f).replace(/\.[^.]+$/, ''))
      setSub('')
    } catch (e) {
      error(notifyError(e))
    } finally {
      loading(false)
    }
  }
  const parsed = (match && preview?.local) || identifyName({ path: file, kind, title })
  const custom = title.trim() !== base(file).replace(/\.[^.]+$/, '') ? title : ''
  const copyTitle =
    !manual && file && !chapters ? libraryTitle(parsed, match ? preview?.result : undefined, custom) : ''
  async function save(launch = true) {
    if(!manual&&!chapters&&file&&['Vídeo','Escuta'].includes(kind)&&!sub&&!skipSide){
      if(choices===undefined)return error('Aguarde a busca por legendas.')
      if(choices?.length)return error('Escolha uma legenda ou continue sem legenda externa.')
    }
    loading(true)
    try {
      const data = {
        title: copyTitle || title,
        kind,
        path: manual ? '' : file,
        subtitle: manual ? '' : sub,
        skipSubtitle:!manual && !sub && skipSide,
        progress,
        status,
      }
      const key =
        chapters && !manual
          ? await manageLibrary<string>('addAudio', { title, paths: chapters.map((c) => c.path) })
          : await call<string>('addWork', data)
      if (!manual && !chapters) {
        const existing = api.db.works.find((w) => w.id === key)
        if (!existing?.identity || preview?.state === 'manual') {
          const local = identifyName({ path: file, kind, title })
          const value = match && preview ? preview : { local, state: 'ignored', suggestions: [] }
          if (value)
            await call('identify', { op: 'save', work: key, ...value, copyTitle }).catch((e) =>
              api.msg(notifyError(e)),
            )
        }
      }
      await api.refresh()
      close()
      if (!manual) wake()
      if (!manual && launch) {
        const result = (await call<Data>('snapshot')).works.find((w) => w.id === key)
        if (result) read(result)
      }
    } catch (e) {
      error(notifyError(e))
    } finally {
      loading(false)
    }
  }
  if (batch) return <BatchImport view={view} api={api} paths={batch} close={close} back={() => setBatch(undefined)} />
  if (!manual && !file) return (
    <Modal wide title="Adicionar obra" close={() => { if (!busy) close() }}>
      <AddChoices pick={pick} voices={[...voices]} tools={volumes} batch={() => setBatch([])}
        busy={busy} manual={() => { mode(true); error(''); setTitle('') }} />
      {err && <p role="alert">{err}</p>}
    </Modal>
  )
  return (
    <Modal wide={!manual && !!file && match && !chapters} title={manual ? 'Registro manual' : 'Adicionar obra'} close={() => { if (!busy) close() }}>
      <fieldset disabled={busy} style={{margin:0,padding:0,border:0,minWidth:0}}>
        <div className="stack">
          <button className="textbtn" style={{justifySelf:'start'}} onClick={() => {
            mode(false)
            arrange(undefined)
            setFile('')
            setTitle('')
            setSub('')
            setProgress('')
            setStatus(statuses[0])
            error('')
            identify(undefined)
          }}><ArrowRight style={{transform:'rotate(180deg)'}}/> Voltar às opções</button>
          {!manual && !chapters && <button className="secondary" onClick={() => pick()}>
            <FolderOpen />{base(file)}
          </button>}
          {manual && (
            <div className="two">
              <label>
                Tipo de obra
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  {statuses.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {!manual && file && (
            <small>
              <b>{kind === 'Mangá' ? 'Mangá · OCR na fila de processamento' : kind}</b>
              <br />O original será preservado.{' '}
              {copyTitle ? (
                <>
                  Na Biblioteca do Nagi, a cópia será{' '}
                  <b>
                    {copyTitle}
                    {base(file).match(/\.[^.]+$/)?.[0]}
                  </b>
                  .
                </>
              ) : (
                'A cópia ficará na Biblioteca do Nagi.'
              )}
            </small>
          )}
          {!manual && chapters && <ChapterOrder order={chapters} arrange={arrange} busy={busy} />}
          {!manual && !chapters && file && (kind === 'Vídeo' || kind === 'Escuta') && (
            <button
              className="secondary"
              onClick={async () => setSub((await choose(subs, 'Legendas')) || '')}
            >
              <FilePlus2 />
              {sub ? base(sub) : skipSide || choices?.length ? 'Escolher outro arquivo' : autoSub ? 'Legenda detectada · ' + base(autoSub) : 'Legenda opcional · SRT, ASS ou VTT'}
            </button>
          )}
          {!manual&&!chapters&&choices?.length?<CompareSubs src={file} choices={choices} value={sub|| (skipSide?'':undefined)} choose={s=>{setSub(s);setSkipSide(!s)}}/>:null}
          <label>
            Título
            <input placeholder="Nome da obra" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          {!manual && file && !chapters && (
            <>
              <label className="line">
                <input type="checkbox" checked={match} onChange={(e) => {identify(undefined);setMatch(e.target.checked)}} />
                Selecionar uma ficha de catálogo
              </label>
              {match && (
                <CatalogPreview key={file + '-' + kind} path={file} kind={kind} choose={identify} />
              )}
            </>
          )}
          {manual && (
            <label>
              Progresso
              <input
                value={progress}
                onChange={(e) => setProgress(e.target.value)}
                placeholder="Ex. 7 episódios ou 3 volumes"
              />
            </label>
          )}
          {err && <p className="error">{err}</p>}
        </div>
      </fieldset>
      <footer>
        <button className="secondary" disabled={busy} onClick={close}>
          Cancelar
        </button>
        {!manual && file && (
          <button className="secondary" disabled={busy || !title.trim() || (match && !chapters && !preview)} onClick={() => save(false)}>
            {kind === 'Mangá' ? 'Adicionar e gerar OCR' : 'Só adicionar'}
          </button>
        )}
        <button
          className="primary"
          disabled={!title.trim() || (!manual && (!file || (match && !chapters && !preview))) || busy}
          onClick={() => save()}
        >
          {busy ? 'Preparando…' : manual ? 'Registrar' : 'Adicionar e abrir'}
          <ArrowRight />
        </button>
      </footer>
    </Modal>
  )
}
function Log({ w, api, close }: { w: Work; api: Services; close: () => void }) {
  const [units, setUnits] = useState(w.units || 0),
    [total, setTotal] = useState(w.total || meta(w).total || 0),
    [rating, setRating] = useState(w.rating || 0),
    [notes, writeNotes] = useState(w.notes || ''),
    [shelves, setShelves] = useState((w.shelves || '').split('\n').join(', ')),
    [unit, setUnit] = useState(
      w.unit || (['Anime', 'Vídeo', 'Série'].includes(w.kind) ? 'episódios' : 'volumes'),
    )
  const [progress, update] = useState(w.progress),
    [status, set] = useState(w.status),
    [note, write] = useState(''),
    [mins, m] = useState('')
  const [date, day] = useState(''),
    [title, rename] = useState(w.title)
  async function save() {
    try {
      await manageLibrary('shelves', { work: w.id, names: shelves })
      await call('session', {
        work: w.id,
        generation: w.generation||'',
        units,
        total,
        rating,
        unit,
        notes,
        stamp: date ? new Date(date + 'T12:00:00').getTime() : undefined,
        progress,
        status,
        title,
        note,
        manual: true,
        seconds: mins ? Math.round(+mins * 60) : null,
      })
      await api.refresh()
      close()
      api.msg('Registro salvo.')
    } catch (e) {
      api.msg(notifyError(e))
    }
  }
  return (
    <Modal title="Registrar progresso" close={close}>
      <div className="stack">
        <label>
          Obra
          <input value={title} onChange={(e) => rename(e.target.value)} />
        </label>
        <label>
          Estantes pessoais
          <input
            value={shelves}
            onChange={(e) => setShelves(e.target.value)}
            placeholder="Favoritos, Para reler"
          />
        </label>
        <div className="two">
          <label>
            Progresso
            <input value={progress} onChange={(e) => update(e.target.value)} placeholder="Capítulo 5" />
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => set(e.target.value)}>
              {statuses.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="two">
          <label>
            Unidade
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {['episódios', 'volumes', 'capítulos', 'páginas', 'filmes', 'faixas', 'frases'].map(
                (x) => (
                  <option key={x}>{x}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Nota pessoal
            <select value={rating} onChange={(e) => setRating(+e.target.value)}>
              {Array.from({ length: 11 }, (_, n) => (
                <option value={n} key={n}>
                  {n ? n + ' / 10' : 'Sem nota'}
                </option>
              ))}
            </select>
          </label>
          <label>
            Concluídos
            <input type="number" min="0" value={units} onChange={(e) => setUnits(+e.target.value)} />
          </label>
          <label>
            Total (0 se desconhecido)
            <input type="number" min="0" value={total} onChange={(e) => setTotal(+e.target.value)} />
          </label>
        </div>
        <label>
          Minha resenha
          <textarea value={notes} onChange={(e) => writeNotes(e.target.value)} />
        </label>
        <div className="two">
          <label>
            Data
            <input type="date" value={date} onChange={(e) => day(e.target.value)} />
          </label>
          <label>
            Duração em minutos
            <input
              type="number"
              min="0"
              max="1440"
              placeholder="Opcional"
              value={mins}
              onChange={(e) => m(e.target.value)}
            />
          </label>
        </div>
        <label>
          Observação
          <textarea value={note} onChange={(e) => write(e.target.value)} />
        </label>
      </div>
      <footer>
        <button className="primary" disabled={!title.trim()} onClick={save}>
          Salvar registro
        </button>
      </footer>
    </Modal>
  )
}
function Sections({
  tabs,
  current,
  set,
}: {
  tabs: string[]
  current: number
  set: (n: number) => void
}) {
  return (
    <div className="zone-tools section-switch">
      {tabs.map((title, n) => {
        const Icon=(tabs[0]==='JLPT'?[GraduationCap,Languages]:[BookOpenCheck,Boxes])[n]
        return (
        <button key={title} aria-pressed={current === n} onClick={() => set(n)}>
          {Icon && <Icon/>}{title}
        </button>
      )})}
    </div>
  )
}
function Dictionary({ api, seed }: { api: Services; seed: string }) {
  const [panel, showPanel] = useState(0)
  const packageKey = JSON.stringify(api.db.packages)
  const [q, type] = useState(seed),
    [list, results] = useState<Entry[]>([]),
    [pending, report] = useState(''),
    [notes, show] = useState<string[]>([]),
    [loading, searching] = useState(false)
  const cancel = useRef(false)
  const view = useEntry(list)
  const currentEntry = view.current
  const voice = usePronunciation(
    view.form?.term || '',
    view.form?.reading || '',
    !!currentEntry && currentEntry.kind !== 'kanji',
    false,
  )
  useEffect(() => view.reset(), [q])
  useEffect(() => {
    let current = true
    searching(true)
    const t = setTimeout(
      () =>
        call<Entry[]>('lookup', { query: q.trim() })
          .then((rows) => {
            if (current) {
              results(senses(rows))
            }
          })
          .catch((e) => api.msg(notifyError(e)))
          .finally(() => {
            if (current) searching(false)
          }),
      180,
    )
    return () => {
      current = false
      clearTimeout(t)
    }
  }, [q, packageKey])
  async function upload() {
    const files = await open({
      filters: [{ name: 'Yomitan / Yomichan v3', extensions: ['zip'] }],
      multiple: true,
    })
    if (!files) return
    cancel.current = false
    show([])
    for (let i = 0; i < files.length && !cancel.current; i++) {
      report(i + 1 + ' de ' + files.length + ' · ' + base(files[i]))
      try {
        const info = await call<{ title: string; count: number; images: number; missingImages: number }>(
          'import',
          { path: files[i] },
        )
        show((a) => [
          ...a,
          info.title +
            ' · ' +
            num(info.count) +
            ' registros' +
            (info.images ? ' · ' + num(info.images) + ' imagens' : '') +
            (info.missingImages ? ' · ' + num(info.missingImages) + ' referências ausentes' : ''),
        ])
      } catch (e) {
        show((a) => [...a, base(files[i]) + ' · ' + notifyError(e)])
      }
    }
    report('')
    await api.refresh()
  }
  const suggestions = useMemo(()=>Array.from(new Set(api.db.cards.slice().sort((a,b)=>b.created-a.created)
    .map(c=>c.term).filter(Boolean))).slice(0,6),[api.db.cards])
  const enabledSources=api.db.packages.filter(p=>p.enabled)
  return (
    <div className="lex-space">
      <div className="section">
        <Sections
          tabs={['Consultar', 'Dicionários locais · ' + api.db.packages.length]}
          current={panel}
          set={showPanel}
        />
        {panel === 1 && (
          <button className="primary" disabled={!!pending} onClick={upload}>
            <Plus />
            Importar ZIP
          </button>
        )}
      </div>
      {pending && (
        <div className="line panel spread">
          <strong>Indexando {pending}</strong>
          <button
            className="secondary"
            onClick={() => {
              cancel.current = true
            }}
          >
            Parar após este arquivo
          </button>
        </div>
      )}
      {notes.length > 0 && (
        <div className="panel results">
          {notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
        </div>
      )}
      {panel === 0 && <section className={'lex-lookup'+(!q?' lex-start':'')}>
        {!q && <header><BookOpenText/><h2>Consultar em japonês</h2></header>}
        <SearchBox
          value={q}
          set={(v) => {
            results([])
            type(v)
          }}
          hint="Pesquisar grafia, leitura ou flexão"
        />
        {!q && <>
          <div className="lex-samples">
            <small>{suggestions.length?'Dos seus cartões':'Experimente'}</small>
            {(suggestions.length?suggestions:['彼女','弱点','取引','食べたい']).map(word=>
              <button key={word} lang="ja" className="secondary" onClick={()=>type(word)}>{word}</button>)}
          </div>
          <button className="textbtn" onClick={()=>showPanel(1)}>
            <Boxes/>{enabledSources.length?enabledSources.length+' fontes ativas':'Configurar dicionários'}<ChevronRight/>
          </button>
        </>}
        {!!q && loading && <small role="status">Consultando…</small>}
      </section>}
      {panel === 0 ? (
        q && (
          <div className="panel lex-results">
            {currentEntry && (
              <article className="entry fullentry">
                <div className="line">
                  <strong lang="ja">{currentEntry.term}</strong>
                  <span>{currentEntry.reading}</span>
                  {currentEntry.level && <span className="tag" title={currentEntry.levelEstimated?'Nível estimado':undefined}>{currentEntry.levelEstimated?'≈':''}{currentEntry.level}</span>}
                  <small>
                    {view.forms.length} {view.forms.length === 1 ? 'forma' : 'formas'}
                  </small>
                  {currentEntry.kind !== 'kanji' && (
                    <div className="proncontrol">
                      <Listen
                        iconOnly
                        label="Palavra"
                        phrase={view.form.reading || currentEntry.term}
                        term={currentEntry.term}
                        file=""
                        voice={voice.id}
                        msg={api.msg}
                      />
                      <VoicePicker audio={voice} />
                    </div>
                  )}
                </div>
                {currentEntry.kind === 'kanji' ? (
                  <Frequency term={currentEntry.term} reading={currentEntry.term} />
                ) : (
                  <WordStats
                    key={view.form.key}
                    term={currentEntry.term}
                    reading={currentEntry.reading}
                  />
                )}
                {currentEntry.kind === 'term' && (
                  <LibraryExamples key={currentEntry.ref} entry={currentEntry} api={api} />
                )}
                <DictionaryFlow
                  forms={view.forms}
                  selected={currentEntry}
                  choose={view.pick}
                  audio={(f) => (
                    <Listen
                      file=""
                      term={f.term}
                      phrase={f.reading || f.term}
                      voice={voice.choiceFor(f.term, f.reading || f.term)}
                      preview={false}
                      label={f.term + ' ' + f.reading}
                      iconOnly
                      msg={api.msg}
                    />
                  )}
                />
              </article>
            )}
            {!currentEntry && !loading && (
              <p>Nenhum resultado. Tente a forma de dicionário ou outra leitura.</p>
            )}
          </div>
        )
      ) : (
        <>
          <div className="lex-sources">
            {api.db.imports?.some((r) => !r.total || r.result.includes('omitidas')) && (
              <details className="alerts">
                <summary>Avisos de importação</summary>
                {api.db.imports
                  .filter((r) => !r.total || r.result.includes('omitidas'))
                  .map((r) => (
                    <p key={r.file}>
                      {r.file} · {r.result}
                    </p>
                  ))}
              </details>
            )}
            <DictionarySettings api={api} pending={!!pending} />
          </div>
        </>
      )}
    </div>
  )
}
function SearchBox({ value, set, hint }: { value: string; set: (s: string) => void; hint: string }) {
  return (
    <div className="search">
      <Search />
      <input value={value} onChange={(e) => set(e.target.value)} placeholder={hint} />
      {!!value && (
        <button className="icon" onClick={() => set('')}>
          <X />
        </button>
      )}
    </div>
  )
}
type StudyCheckpoint = {
  id:string; reps:number; deck:string; time:number; back:boolean
  seed:string; rules:Rules; done:number; totals:Totals; quick:boolean; session?:string; ids?:Set<string>
}

function Browse({
  api,
  applyGrade,
  review,
  seed:initialSeed,
  focus,
  enter,
  checkpoint,
  restore:initialRestore,
  quick,
  empty,
}: {
  checkpoint: React.MutableRefObject<StudyCheckpoint|undefined>
  restore?: StudyCheckpoint
  quick: boolean
  empty:()=>void
  api: Services
  applyGrade: (r: SavedGrade) => void
  review: boolean
  seed: string
  focus: boolean
  enter: (on: boolean) => void
}) {
  const { db, msg, refresh } = api
  // The live checkpoint changes as the user studies. Freeze only the entry
  // route and the checkpoint used to open this instance.
  const [seed]=useState(initialSeed)
  const [restore]=useState(initialRestore)
  const [drawer, showDrawer] = useState(false)
  const [fixed, pinDrawer] = usePreference(db, review ? 'review-pin' : 'deck-pin', false)
  const [lookup, showLookup] = useState(false)
  const [writing, writeKanji] = useState<boolean>()
  const scope=React.useMemo(()=>readScope(seed),[seed])
  const [session,newSession]=useState(()=>restore?.session||crypto.randomUUID())
  const [lockedIds,lockIds]=useState<Set<string>|undefined>(()=>restore?.ids||scope?.ids)
  const [reinforce,setReinforce]=useState<Set<string>>()
  const fromCard = seed.startsWith('card:') ? seed.slice(5) : ''
  const fromWork = seed.startsWith('work:') ? seed.slice(5) : ''
  const fromDeck = scope?.deck || (fromCard ? db.cards.find(c=>c.id===fromCard)?.deck : /^(deck|start):/.test(seed) ? seed.slice(seed.indexOf(':') + 1) : '') || ''
  const [q, type] = useState(
      restore?.rules.q ?? (scope || fromCard || fromWork || fromDeck || (review && seed === 'all') || seed === 'new-only' ? '' : seed),
    ),
    [deck, filter] = useState(restore?.rules.deck ?? fromDeck),
    [kind, category] = useState(restore?.rules.kind ?? ''),
    [state, stage] = useState(restore?.rules.state ?? (seed === 'new-only' ? 'Novo' : '')),
    [work, origin] = useState(restore?.rules.work ?? fromWork)
  const opts = optionsFor(db, deck)
  const [entry, pick] = useState<(CardLocation & { selection?: Card[] }) | null>(null)
  const [grouped] = usePreference(db, 'groupTerms', true)
  const [back, flip] = useState(false),
    [next, preview] = useState<Next[]>([]),
    [busy, lock] = useState(false)
  const [zoom, setZoom] = usePreference(db, 'card-zoom', 100)
  const sending = useRef(false)
  const [savedPosition, clearPosition] = useState(restore)
  const [done, count] = useState(restore?.done ?? 0)
  const [totals, setTotals] = useState<Totals>(() => restore?.totals ?? new Map())
  const [timeNow, tick] = useState(Date.now())
  const [tag, tagBy] = useState(restore?.rules.tag ?? ''),
    [mistakes, errors] = useState(restore?.rules.mistakes ?? false)
  const [practice, free] = useState(scope?.mode==='practice'),
    [hits, score] = useState(0)
  const rules = { deck, kind, state, work, tag, mistakes, q }
  const change = (s: Rules) => {
    filter(s.deck)
    category(s.kind)
    stage(s.state)
    origin(s.work)
    tagBy(s.tag)
    errors(s.mistakes)
    type(s.q)
  }
  const subset=focus ? (reinforce||lockedIds) : scope?.ids
  const list=React.useMemo(()=>{
    const items=subset ? db.cards.filter(c=>subset.has(c.id)) : filtered(db,{deck,kind,state,work,tag,mistakes,q},timeNow)
    return items.filter(c=>!c.suspended && (!fromCard||c.id===fromCard) && (!deck || c.deck===deck))
  },[db,deck,kind,state,work,tag,mistakes,q,timeNow,subset,fromCard])
  const validDeck=!!deck && deckGroups(db).groups.has(deck)
  const chooseDeck=!validDeck && !practice
  const scheduledCards = React.useMemo(
    () => validDeck ? scheduled(db, list, timeNow, opts) : [],
    [db, list, timeNow, deck, validDeck],
  )
  const resumed = React.useMemo(() => resumeQueue(scheduledCards,savedPosition,timeNow),[scheduledCards,savedPosition,timeNow])
  const available = focus && practice ? list.slice(done) : resumed ?? scheduledCards
  const queue =
    opts.limit && review && !practice ? available.slice(0, Math.max(0, opts.limit - (focus ? done : 0))) : available
  const item = queue[0]
  const groups = deckGroups(db)
  const examples = item ? groups.examples(item, deck, work) : []
  const ex = item && examples.length ? examples[item.exampleOrder?0:item.reps % examples.length] : undefined
  const byReading =
    writing ??
    (item && optionsFor(db, item.deck).writing) ??
    (item?.anki === 'writing' || item?.deck.startsWith('Escrita ·'))
  const start = useRef(Date.now()),
    op = useRef(crypto.randomUUID())
  const runHistory=React.useMemo(()=>db.reviews.filter(r=>r.reviewMeta?.includes(session)&&reviewContext(r)?.session===session),[db.reviews,session])
  const failed=React.useMemo(()=>new Set(runHistory.filter(r=>r.grade===1).map(r=>r.card)),[runHistory])
  const [more,showMore]=useState(false)
  const [hidden,setHidden]=useState(document.hidden)
  useEffect(()=>{
    const changed=()=>setHidden(document.hidden)
    document.addEventListener('visibilitychange',changed)
    return ()=>document.removeEventListener('visibilitychange',changed)
  },[])
  async function undoLast(){
    const prev=runHistory[0]
    if(!prev?.id||sending.current||practice) return
    sending.current=true;lock(true)
    try{
      await call('undoReview',{card:prev.card,id:prev.id,session,deck})
      await refresh()
      count(n=>Math.max(0,n-1))
      setTotals(runHistory.slice(1).reduce<Totals>((all,r)=>recordResult(all,deck,r.grade),new Map()))
      const old=db.cards.find(c=>c.id===prev.card)
      if(old)clearPosition({id:old.id,deck,reps:old.reps-1,time:Date.now(),back:true,seed,rules,done:Math.max(0,done-1),totals,quick,session,ids:lockedIds})
      tick(Date.now());flip(true)
    }catch(e){msg(notifyError(e))}finally{sending.current=false;lock(false)}
  }
  useEffect(() => {
    const t = setInterval(() => {
      if (!focus || !item || new Date(timeNow).toDateString()!==new Date().toDateString()) tick(Date.now())
    }, 5000)
    return () => clearInterval(t)
  }, [item?.id, focus, timeNow])
  React.useLayoutEffect(() => {
    if (focus) window.scrollTo(0, 0)
    showMore(false)
    flip(!!item && !!resumed && !!savedPosition?.back)
    preview([])
    start.current = Date.now()
    op.current = crypto.randomUUID()
    if (focus && item && practice) {
      preview([
        { grade: 1, delay: 0 },
        { grade: 3, delay: 0 },
      ])
      return
    }
    if (focus && item && review) {
      let alive = true
      call<Next[]>('preview', { card: item.id, timing: timingSource(item.deck)?.timing })
        .then((n) => {
          if (alive) preview(n)
        })
        .catch((e) => msg(notifyError(e)))
      return () => {
        alive = false
      }
    }
  }, [item?.id, item?.reps, review, focus, practice])
  useEffect(()=>{
    if (!focus || practice) return
    if (item) {
      checkpoint.current = { id:item.id, deck:item.deck, reps:item.reps, time:Date.now(),
        seed, rules, done, totals, back, quick, session, ids:lockedIds }
    } else {
      checkpoint.current = undefined
      if (quick && !done) empty()
    }
  },[focus,practice,item?.id,item?.reps,back,done,totals])
  useEffect(() => {
    if ((!entry && !lookup && !more && !hidden) || !focus || !review) return
    const opened = Date.now(),
      reviewId = op.current
    return () => {
      if (op.current === reviewId) start.current += Date.now() - opened
    }
  }, [entry, focus, review, lookup, more, hidden, item?.id, item?.reps])
  async function rate(grade: number) {
    if (sending.current || !focus || !back || more || lookup || !!entry || hidden) return
    sending.current = true
    lock(true)
    try {
      if (practice) {
        if (grade === 3) score((h) => h + 1)
        count((d) => d + 1)
        flip(false)
        return
      }
      const duration = Date.now() - start.current
      const skill = grade === 1 ? await askSkill(item.term) : ''
      const saved = await call<SavedGrade | { repeat: true }>('grade', {
        grade, skill, session, deck, last:item.last_review,
        timing: timingSource(item.deck)?.timing,
        card: item.id,
        id: op.current,
        example: ex?.id,
        reps: item.reps,
        duration,
      })
      clearPosition(undefined)
      if ('repeat' in saved) await refresh()
      else {
        applyGrade(saved)
        setTotals(t => recordResult(t,item.deck,grade))
        count((d) => d + 1)
      }
      flip(false)
      tick(Date.now())
    } catch (e) {
      msg(notifyError(e))
    } finally {
      sending.current = false
      lock(false)
    }
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        !review ||
        !focus ||
        (!item && e.key!=='Escape' && !((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z')) ||
        e.isComposing || e.defaultPrevented ||
        lookup ||
        document.querySelector('[role=dialog],[role=menu],.card-frame.customizing') ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.repeat
      )
        return
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!practice){e.preventDefault();void undoLast();return}
      if (e.key === 'Escape' && !busy && !e.defaultPrevented) {
        e.preventDefault()
        enter(false)
        return
      }
      if (e.code === 'Space' && !back) {
        e.preventDefault()
        flip(true)
      }
      if (back && /^[1-4]$/.test(e.key) && !e.ctrlKey && !e.altKey) {
        const choice=next[Number(e.key)-1]
        if (choice) rate(choice.grade)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  return (
    <>
      {!focus && (
        <>
          <button
            className="textbtn filter-trigger"
            aria-pressed={drawer || fixed}
            onClick={() => {
              if (fixed) pinDrawer(false)
              showDrawer(!(drawer || fixed))
            }}
          >
            <SlidersHorizontal />
            {[deck, kind, work ? db.works.find((w) => w.id === work)?.title : '', state]
              .filter(Boolean)
              .join(' · ') || (review ? 'Personalizar revisão' : 'Baralhos e filtros')}
            {mistakes || tag ? ' · filtros ativos' : ''}
          </button>
          {(drawer || fixed) &&
            createPortal(
              <Dock
                db={db}
                area={review ? 'review' : 'deck'}
                name={review ? 'Revisão' : 'Baralhos'}
                pinned={fixed}
                onPin={(v) => {
                  pinDrawer(v)
                  showDrawer(true)
                }}
                close={() => {
                  pinDrawer(false)
                  showDrawer(false)
                }}
              >
                <div className="deck-drawer">
                  {!focus && (
                    <div className="line filters">
                      <select
                        aria-label="Baralho"
                        value={deck}
                        onChange={(e) => {
                          filter(e.target.value)
                          writeKanji(undefined)
                        }}
                      >
                        <option value="" disabled>Escolha um baralho</option>
                        {groups.names.map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Nível ou tipo"
                        value={kind}
                        onChange={(e) => category(e.target.value)}
                      >
                        <option value="">Tipo e nível</option>
                        <option value="term">Vocabulário</option>
                        <option value="grammar">Gramática</option>
                        {['N5', 'N4', 'N3', 'N2', 'N1'].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Filtrar por obra"
                        value={work}
                        onChange={(e) => origin(e.target.value)}
                      >
                        <option value="">Todas as obras</option>
                        {groups.works.map((w) => (
                          <option key={w.id} value={w.id}>
                            {cardCitation(w)}
                          </option>
                        ))}
                      </select>
                      <select aria-label="Domínio" value={state} onChange={(e) => stage(e.target.value)}>
                        <option value="">Todos os estágios</option>
                        {['Novo', 'Aprendendo', 'Dominado'].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {!focus && (
                    <details className="advanced">
                      <summary>
                        Baralhos inteligentes e filtros avançados
                        {mistakes || tag || q ? ' · filtros ativos' : ''}
                      </summary>
                      <SavedRules api={api} rules={rules} change={change} />
                    </details>
                  )}
                  {review && !focus && (
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={
                          writing ??
                          opts.writing ??
                          (deck.startsWith('Escrita ·') ||
                            (!!deck && list.some((c) => c.anki === 'writing')))
                        }
                        onChange={(e) => writeKanji(e.target.checked)}
                      />
                      Treino de escrita · mostrar a leitura no lugar do termo em kanji{' '}
                      {writing == null && !deck ? '(automático nos baralhos de escrita)' : ''}
                    </label>
                  )}
                  <button
                    className="textbtn"
                    onClick={() =>
                      change({
                        q: '',
                        work: '',
                        state: '',
                        kind: '',
                        deck: '',
                        tag: '',
                        mistakes: false,
                      })
                    }
                  >
                    Limpar filtros
                  </button>
                  {!review && <Decks db={db} choose={filter} selected={deck} />}
                </div>
              </Dock>,
              document.getElementById('study-panel')!,
            )}
        </>
      )}
      {review && !focus && q && <p>Filtro de texto · {q}</p>}
      {review && !focus && (
        <div className="panel setup session-start">
          <div className="session-name"><BookMarked /> {deck.replaceAll('::', ' › ') || (practice?'Treino da seleção':'Escolha um baralho')}</div>
          {chooseDeck&&<div className="ng-deck-choice">{groups.names.map(name=>{
            const cards=list.filter(c=>c.deck===name)
            if(!cards.length)return null
            const n=scheduled(db,cards,timeNow,optionsFor(db,name)).length
            return <button className="secondary" key={name} onClick={()=>filter(name)}>{name.replaceAll('::',' › ')} · {n} disponíveis</button>
          })}</div>}
          {!chooseDeck&&<><h2>
            {queue.length
              ? num(queue.length) + (queue.length === 1 ? ' cartão disponível' : ' cartões disponíveis')
              : queueTitle(list.length,list.some(c=>eligible(c,db.instant,timeNow)),0)}
          </h2>
          {queue.length ? <div className="session-numbers"><QueueSummary total={queueCounts(queue,db,timeNow)}/></div> : <p>
            {db.instant && list.length
                ? 'A fila é recalculada conforme a probabilidade de lembrar cada cartão.'
                : list.some((c) => c.due > timeNow)
                  ? 'Próxima revisão em ' +
                    new Date(Math.min(...list.map((c) => c.due))).toLocaleString('pt-BR', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Nenhum cartão pendente nesta seleção.'}
          </p>}
          {queue.length > 0 && validDeck && (
            <button
              className="primary"
              onClick={() => {
                count(0)
                setTotals(new Map())
                clearPosition(undefined)
                newSession(crypto.randomUUID())
                lockIds(new Set(list.map(c=>c.id)))
                setReinforce(undefined)
                free(false)
                enter(true)
              }}
            >
              <Play fill="currentColor" />
              Iniciar revisão
            </button>
          )}
          {list.length > 0 && (
            <button
              className="textbtn practice"
              onClick={() => {
                count(0)
                setTotals(new Map())
                clearPosition(undefined)
                score(0)
                setReinforce(undefined)
                lockIds(new Set(list.map(c=>c.id)))
                free(true)
                enter(true)
              }}
            >
              Revisar sem alterar a agenda · {list.length}
            </button>
          )}
          {validDeck&&<Offline api={api} queue={queue} />} </>}
          <small>
            {db.instant ? 'RWKV-Instant + FSRS-7' : 'FSRS-7'}{deck && ' · Meta de retenção de ' + (timingSource(deck)?.timing.retention ?? defaultTiming(db).retention) + '%'}
          </small>
        </div>
      )}
      {review ? (
        <>
          {focus && (
            <div className="review-focus ng-study">
              <div className="review-scroll" key={item?.id}>
                {item ? (
                  <div key={item.id} className="review panel" style={{ zoom: zoom / 100 }}>
                    {ex && <ReviewLookup api={api} example={ex} onOpen={showLookup} />}
                    {back ? (
                      <>
                        <Flash
                          autoplay={optionsFor(db, item.deck).autoplay !== false}
                          key={item.id}
                          start={item.exampleOrder?0:item.reps}
                          card={item}
                          db={db}
                          subset={examples}
                          browse={(card, tab) => pick({ card, tab })}
                          msg={msg}
                        />
                        <div className={next.length===4?'grades four':'grades'}>
                          {next.map((n,i) => (
                            <button
                              disabled={busy}
                              key={n.grade}
                              data-ng-default={i===0?'':undefined}
                              onClick={() => rate(n.grade)}
                              title={['','Não lembrei','Lembrei com dificuldade','Lembrei corretamente','Lembrei sem esforço'][n.grade]}
                            >
                              {n.grade === 1 ? <RotateCcw /> : <Check />}
                              <b>{['','Errei','Difícil','Bom','Fácil'][n.grade]}</b>
                              <small>
                                {practice
                                  ? 'Treino'
                                  : db.instant && n.grade > 1
                                    ? 'Estimativa FSRS · ' + lengthLabel(n.delay)
                                    : lengthLabel(n.delay)}
                              </small>
                              <kbd>{i+1}</kbd>
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <CardFrame key={item.id} deck={item.deck}>
                        {() => (
                          <div className={'front' + (item.kind === 'grammar' ? ' grammar-front' : '')}>
                            <span className="over">{item.deck.replaceAll('::', ' · ')}</span>
                            <div className="question">
                              {!ex ? <span lang="ja">{byReading && item.reading ? item.reading : item.term}</span> : byReading && ex.prompt ? (
                                <High
                                  ex={{
                                    sentence: ex.prompt,
                                    target: ex.focus || '',
                                    offset16: ex.start || 0,
                                  }}
                                />
                              ) : (
                                <High
                                  ex={ex}
                                  hint={
                                    byReading &&
                                    ex.target &&
                                    item.kind === 'term' &&
                                    /\p{Script=Han}/u.test(item.term)
                                      ? item.reading
                                      : undefined
                                  }
                                />
                              )}
                            </div>
                            <button data-ng-default="" className="primary" onClick={() => flip(true)}>
                              Mostrar resposta <kbd>Espaço</kbd>
                            </button>
                          </div>
                        )}
                      </CardFrame>
                    )}
                  </div>
                ) : (
                  <div className="placeholder panel ng-finish">
                    <Check />
                    <h2>
                      {practice
                        ? 'Revisão livre concluída'
                        : done || available.length
                          ? 'Sessão concluída'
                          : 'Revisão em dia'}
                    </h2>
                    <p>
                      {practice
                        ? hits + ' acertos em ' + done + ' respostas. A agenda foi preservada.'
                        : done ? num(done) + (done===1?' resposta registrada':' respostas registradas')
                        : db.cards.length ? 'Nenhum cartão pendente para esta seleção.' : 'Abra uma obra para criar seu primeiro cartão.'}
                    </p>
                    {!practice&&!!runHistory.length&&<p>{deck} · Cartões distintos {new Set(runHistory.map(r=>r.card)).size} · Erros {runHistory.filter(r=>r.grade===1).length} · {Math.round(runHistory.reduce((t,r)=>t+(r.duration||0),0)/1000)} s</p>}
                    {!!totals.size && <details><summary>Por baralho</summary>
                      {[...totals].map(([name,r])=><div key={name}><b>{name}</b><span>{num(r.answers - r.again)} de {num(r.answers)} sem erro</span></div>)}
                    </details>}
                    {!practice&&failed.size>0&&<button className="secondary" onClick={()=>{setReinforce(failed);clearPosition(undefined);count(0);score(0);free(true)}}>Treinar erros · {failed.size}</button>}
                    <button data-ng-default="" className="primary" onClick={() => enter(false)}>
                      Concluir
                    </button>
                  </div>
                )}
              </div>
              <div className="focushead">
                <button disabled={busy} className="secondary" onClick={() => enter(false)}>
                  <ArrowLeft />
                  Sair da revisão
                </button>
                {!practice&&!!runHistory.length&&<button className="secondary" title="Ctrl + Z" disabled={busy} onClick={undoLast}>Desfazer</button>}
                {item&&<ReviewMenu key={item.id+':'+item.reps} api={api} card={item} busy={busy} active={more} toggle={showMore} paused={!!entry||lookup||hidden} started={start} />}
                <div className="review-zoom">
                  <button
                    aria-label="Diminuir cartão"
                    disabled={zoom <= 60}
                    onClick={() => setZoom(zoom - 10)}
                  >
                    −
                  </button>
                  <button title="Restaurar tamanho" onClick={() => setZoom(100)}>
                    {zoom}%
                  </button>
                  <button
                    aria-label="Ampliar cartão"
                    disabled={zoom >= 160}
                    onClick={() => setZoom(zoom + 10)}
                  >
                    +
                  </button>
                </div>
                <div className="meter" role="progressbar" aria-label="Andamento da revisão" aria-valuenow={done} aria-valuemin={0} aria-valuemax={Math.max(1,done+queue.length)}>
                  <i style={{ width: (100 * done) / Math.max(1, done + queue.length) + '%' }} />
                </div>
                <small>
                  {done} {done===1?'resposta':'respostas'} · {queue.length} {queue.length === 1 ? 'restante' : 'restantes'}
                </small>
              </div>
            </div>
          )}
        </>
      ) : null}
      {entry && (
        <CardExplorer
          entry={entry}
          selection={entry.selection}
          deck={deck}
          work={work}
          api={api}
          grouped={grouped}
          close={() => pick(null)}
        />
      )}
    </>
  )
}
let progressPanelIndex = 0
function Progress({ api, go }: { api: Services; go: (to:Nav,seed?:string)=>void }) {
  const [panel, to] = useState(progressPanelIndex)
  useEffect(()=>{progressPanelIndex=panel},[panel])
  return (
    <div className="progress-space">
      <nav className="progress-nav" aria-label="Progresso">
        {(['JLPT','Jōyō Kanji','Atividade','Revisões'] as const).map((name,i)=>{
          const Icon=[GraduationCap,Languages,ChartColumn,BookOpenCheck][i]
          return <button key={name} aria-pressed={panel===i} onClick={()=>to(i)}><Icon/>{name}</button>
        })}
        <button onClick={()=>go('Imersão','history')}><HistoryIcon/>Histórico de imersão</button>
      </nav>
      {panel<2 && <JlptProgress key={panel} api={api} joyo={panel===1} lookup={term=>go('Dicionários',term)}/>}
      {panel===2 && <div className="jlpt-dash"><StudyTrend db={api.db}/></div>}
      {panel===3 && <div className="jlpt-dash stack">
        <ReviewInsights api={api} openCards={ids=>go('Cartões','ids:'+JSON.stringify(ids))}/>
        <details><summary>Resumo clássico</summary><StudyStats db={api.db}/></details>
        <div className="line wrap">
          <button className="primary" onClick={()=>go('Revisão')}><BookOpenCheck/>Abrir baralhos</button>
          <button className="secondary" onClick={()=>go('Treinar','reinforce')}>Reforçar erros recentes</button>
        </div>
      </div>}
    </div>
  )
}
function Settings({ api, seed, update, route }: {
  route: object
  api: Services
  seed: string
  update: ReturnType<typeof useDesktopUpdate>
}) {
  const [saving, set] = useState(false)
  const [panel,to]=usePanelState<number>(route,'panel',initialPanel(seed))
  const [part,showPart]=usePanelState(route,'part',0)
  const [dest,lastBackup]=useState('')
  const [,Icon,label,caption]=preferences.find(row=>row[0]===panel) || preferences[0]
  const sections:Record<number,string[]>={1:['Volume','Voz japonesa','Gravações'],3:['Armazenamento','Backup'],5:['Versão','Créditos'],6:['Motores','Acervo pessoal']}
  function change(id:number,query:string){
    to(id)
    const sub=id===3 && /backup|copi|export/.test(query) || id===5 && /licen|credit/.test(query) || id===6 && /acervo|pessoal/.test(query)
    showPart(id===1 ? (/grava|dicion/.test(query)?2:/voz|tts|voicevox/.test(query)?1:0) : sub?1:0)
    window.scrollTo(0,0)
  }
  async function backup() {
    try {
      const folder = await open({ directory: true })
      if (!folder) return
      set(true)
      const dest = await call<string>('backup', { folder })
      lastBackup(dest)
      api.msg('Cópia salva em ' + dest)
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      set(false)
    }
  }
  return (
    <div className="n-settings ops-settings">
      <div className="n-heading"><h1>Configurações</h1></div>
      <SettingsNav panel={panel} choose={change} />
      <div className="settings-content stack" data-panel={panel} key={panel}>
      <div className="ops-hero ops-topic">
        <Icon aria-hidden/><div><small>{caption}</small><h2>{label}</h2></div>
        {sections[panel] && <Modes label={label} items={sections[panel]} value={part} choose={showPart}/>}
      </div>
      {panel === 0 && <AppearanceSettings />}
      {panel === 1 && <><div hidden={part!==0}><AudioLevels/></div><div hidden={part!==1}><VoicePanel api={api}/></div><div hidden={part!==2}><Pronunciation api={api} /></div></>}
      {panel === 2 && <IdentitySettings api={api} />}
      {panel === 8 && <CloudSync api={api} />}
      {panel === 3 && <div hidden={part!==0}><StoragePanel api={api} /></div>}
      {panel === 3 && (
        <section className="panel stack ops-backup" hidden={part!==1}>
          <h2><Database/> Backup de estudos</h2>
          <div className="ops-path"><b>Este computador</b><ChevronRight/><span>Pasta de sua escolha</span></div>
          <p>{api.db.cards.length.toLocaleString('pt-BR')} cartões · {api.db.reviews.length.toLocaleString('pt-BR')} revisões</p>
          <button className="primary" disabled={saving} onClick={backup}>
            <Database />
            {saving ? 'Copiando…' : 'Exportar cópia local'}
          </button>
          {dest && <div role="status" className="ops-receipt">Última cópia nesta sessão · {dest}</div>}
          <p className="hint">
            Inclui a coleção SQLite e os anexos. Os índices dos dicionários e as obras completas ficam de
            fora.
          </p>
        </section>
      )}
      {panel === 4 && <SchedulePanel api={api} />}
      {panel === 6 && <ComponentManager api={api} personal={part===1} />}
      {panel === 9 && <WindowPreferences/>}
      {panel === 5 && part === 0 && (
        <section className="panel stack about-nagi">
          <DesktopUpdate update={update} />
          </section>)}
      {panel === 5 && part === 1 && (<section className="panel stack credits-nagi">
          <h2>Componentes e atribuição</h2>
          <img width="96" src={new URL('./tmdb.svg', import.meta.url).href} alt="TMDB"/>
          <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
          <p>Dados de séries fornecidos por TVmaze (www.tvmaze.com), sob licença CC BY-SA. A apresentação dos campos foi adaptada para o Nagi.</p>
          <p>
            O Nagi é um projeto independente. O motor de revisão inclui uma adaptação baseada no Fushi,
            de hajisensai, W1ght e colaboradores, e no RWKV do Anki. Fushi é software livre e de código
            aberto. As versões oficiais são gratuitas. Consulte github.com/hajisensai/Fushi e fushi.moe.
          </p>
          <p>
            FSRS e Fushi · GPL v3. Núcleo RWKV · AGPL v3 ou posterior. Os avisos, origens e termos
            adicionais estão em Motores/Core/Avisos. Reprodução com mpv e FFmpeg. Leitura de arquivos com
            7-Zip.
          </p>
        </section>
      )}
      </div>
    </div>
  )
}
type DetachedOptions = { label: 'cards'|'dictionary'|'captures'; seed:string; title:string }
const detached = (window as Window & { __NAGI_TOOL__?: DetachedOptions }).__NAGI_TOOL__

// This surface shares the collection but never starts another queue, updater or scanner.
function Detached({options}:{options:DetachedOptions}) {
  const [db,set] = useState<Data>()
  const [seed,search] = useState(options.seed)
  const [message,say] = useState('')
  const [error,fail] = useState('')
  const msg=(value:string)=>say(value)
  const cards=options.label==='cards'
  const read=useMemo(()=>collectionReader(
    () => call<Data>(cards ? 'browserSnapshot' : 'snapshot'),
    next => {
      set(next)
      fail('')
      if (!next.queuePending) return
      const apply = (instant: Data['instant']) => set(current =>
        current === next ? { ...current, queuePending: false, instant } : current)
      void call<Data['instant']>('instant').then(apply).catch(e => {
        apply(null)
        say(notifyError(e))
      })
    }
  ),[cards])
  const refresh=async()=>{
    await read()
    await emitTo('main','nagi-captured',{window:options.label}).catch(()=>{})
  }
  useEffect(()=>{
    if(!message)return
    const id=window.setTimeout(()=>say(''),4600)
    return ()=>clearTimeout(id)
  },[message])
  useEffect(()=>{
    const sync=()=>void read().catch(e=>fail(notifyError(e)))
    const subs=[listen<string>('nagi-query',({payload})=>search(payload)),
      listen('nagi-captured',sync), listen<{window:string}>('nagi-learning',({payload})=>{
        // Card edits already await refresh() after the command. Only updates
        // from other windows can invalidate that read.
        if(!cards || payload.window !== options.label) sync()
      })]
    const focus=()=>void read(false).catch(e=>fail(notifyError(e)))
    window.addEventListener('focus',focus)
    sync()
    return ()=>{window.removeEventListener('focus',focus);subs.forEach(off=>void off.then(fn=>fn()))}
  },[read])
  const api=db && {db,msg,refresh}
  const run=(task:Promise<unknown>)=>void task.catch(e=>msg(notifyError(e)))
  const captures=options.label==='captures'
  const Icon=cards||captures?Layers3:BookOpenText
  return <>
    <WindowBar reading={false} video={false} msg={msg}
      navigation={<span className="detached-name" data-tauri-drag-region><Icon/>{captures ? <span>Capturas<span className="capture-qualifier"> da imersão</span></span> : options.title}</span>}
      palette={()=>document.querySelector<HTMLInputElement>('main input:not([type=checkbox])')?.focus()}/>
    <div className="shell top-shell detached-shell">
      <main className="page" data-space={cards?'Cartões':captures?'Capturas':'Dicionários'}>
        {!api ? error || 'Abrindo a coleção…' : cards ?
          <CardBrowser api={api} seed={seed}
            review={card=>run(call('toolWindow',{page:'Revisão',card}))}/>
          : captures ? <Captures api={api} filter={seed} select={search} />
          : <Dictionary key={seed} api={api} seed={seed}/>}
      </main>
    </div>
    <ContextMenu/>
    {(message || (db && error)) && <div className="toast" role="status">{message||error}</div>}
  </>
}

function App() {
  const [catalogId, showCatalog] = useState('')
  const [arranging, arrangeParts] = useState<Series>()
  const [detailEdition, selectDetailEdition] = useState('')
  const [groupEdit, editGroup] = useState<GroupTarget>()
  const [folderEdit, editFolder] = useState<{ one?: Work; folder?: string; ids?: string[] }>(),
    [preparation, prepare] = useState<{ section: string; work?: Work }>(),
    [removal, removeWork] = useState<{ work: Work; series: string[]; all: boolean }>(),
    [bin, showBin] = useState<'all'|'work'>(),
    [moving, setMoving] = useState(false),
    [help, shortcuts] = useState(false)
  const scroll = useRef<number[]>([])

  const [focus, enter] = useState(false)
  const [finder, showFinder] = useState(false),
    [seed, setSeed] = useState(''),
    [nonce, version] = useState(0)
  const [db, set] = useState<Data>(initial),
    [tab, navigate] = useState<Nav>('Início'),
    [add, adding] = useState<boolean|'batch'>(false),
    [w, read] = useState<Work | null>(null),
    [log, record] = useState<{ w: Work; old?: Session } | null>(null),
    [toast, say] = useState('')
  const [err, error] = useState(''),
    [ready, started] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const msg = (s: string) => {
    say(s)
    clearTimeout(timer.current!)
    timer.current = setTimeout(() => say(''), 5700)
  }
  const revision = useRef(0)
  const fullCollection = useRef(false)
  const requestNumber = useRef(0)
  const queueReady = useRef(false)
  const applyGrade = (answer: SavedGrade) => {
    revision.current++
    set((old) => recordAnswer(old, answer))
  }
  const refresh = async () => {
    // A background import may have started reading before the last answer.
    const request = ++requestNumber.current
    let data: Data, current: number
    do {
      current = revision.current
      data = fullCollection.current ? await call<Data>('snapshot') : await loadDashboard(!queueReady.current)
      if (request !== requestNumber.current) return
    } while (revision.current !== current)
    if (!data.homeTotals) fullCollection.current = true
    observeVideos(data)
    set(data)
    if (data.homeTotals?.pending) {
      // Keep the library usable while Instant builds the first queue. Never let
      // an old count overwrite a refresh, a grade or navigation to a full view.
      const active = () => request === requestNumber.current && !fullCollection.current &&
        revision.current === current
      void loadQueueCounts().then(counts => {
        if (!active()) return
        queueReady.current = true
        set(old => old.homeTotals === data.homeTotals
          ? { ...old, homeTotals: { ...data.homeTotals!, ...counts } } : old)
      }).catch(e => {
        if (!active()) return
        queueReady.current = true
        msg(notifyError(e))
        void refresh().catch(err => error(notifyError(err)))
      })
    } else if (data.homeTotals) queueReady.current = true
    void recoverVideoEndings(data).then(works=>{
      if(request===requestNumber.current && works!==data.works)
        set(old=>old.works===data.works?{...old,works}:old)
    }).catch(()=>{ /* A missing video must not block the library. */ })
    error('')
    started(true)
  }
  const api = { db, refresh, msg }
  const update = useDesktopUpdate(ready && isTauri())
  const selectedHome=useRef('')
  const checkpoint=useRef<StudyCheckpoint|undefined>(undefined)
  const deckSummary=tab==='Revisão' && seed.startsWith('summary:')
  const direct=tab==='Revisão' && (seed==='quick' || seed==='resume' || seed.startsWith('start:'))
  const paused=checkpoint.current
  const restore=direct && (seed==='resume' || (seed==='quick' && paused?.quick)) ? paused : undefined
  const [libraryQuery, setLibraryQuery] = usePreference(db, 'library-filters-v2', libraryDefaults)
  const [storedPins, storePins] = usePreference<Pin[]>(db, 'pins', [])
  const pins = storedPins.filter(availablePin)
  // Keep pins for inactive sections on disk without exposing invalid routes.
  const savePins = (items: Pin[]) => storePins([...items, ...storedPins.filter((p) => !availablePin(p))])
  const [shortcutsOpen, customize] = useState(false)
  const [pinned, pin] = usePreference(db, 'capture-pin', false)
  const [captureFilter, filterCaptures] = useState('')
  const [capture, toggleCapture] = usePreference(db, 'capture-visible', false)
  const origins = useRef<string[]>([])
  const originRows = useRef<number[]>([])
  const explore = tab === 'Descobrir'
  const area = areaOf(tab)
  const [compactNav, setCompactNav] = useNavigationSize(db)
  const PageIcon = nav.find(([name])=>name===tab)?.[1] ?? House


  const detail =
    tab === 'Biblioteca' && seed.startsWith('id:')
      ? db.works.find((w) => w.id === seed.slice(3))
      : undefined
  const folder = tab === 'Pastas' && seed.startsWith('pasta:') ? seed.slice(6) : ''
  const subsection = tab === 'Pastas' ? 'pastas' : tab === 'Buscar frases' ? 'frases' : ''
  const [history, move] = useState<{ tab: Nav; seed: string }[]>([{ tab: 'Início', seed: '' }])
  const [index, point] = useState(0)
  // Home and collection browsing use the same read-only projection. Detail
  // pages, editors and exports must receive the full collection.
  const scope=seed.startsWith('collection:')?seed.slice(11):'ready'
  const passageStates=useRef(new Map<string,PassageState>())
  if(tab==='Buscar frases'&&!passageStates.current.has(seed))passageStates.current.set(seed,{query:seed.startsWith('frases:')?seed.slice(7):''})
  const shelfStates=useRef(new Map<string,ShelfState>())
  const shelfKey=tab==='Biblioteca'&&!detail?seed:folder?'pasta:'+folder:''
  if(!shelfStates.current.has(shelfKey))shelfStates.current.set(shelfKey,{})
  const overview = tab === 'Início' || (tab === 'Biblioteca' && !detail)
  const [pendingPin,setPendingPin]=useState<Pin>()
  const waitingForCollection = !!db.homeTotals && !!(!overview || explore || w || add || bin || preparation ||
    capture || finder || shortcutsOpen || log || moving || arranging || removal || pendingPin)
  useEffect(() => {
    if (!waitingForCollection) return
    fullCollection.current = true
    refresh().catch((e) => error(notifyError(e)))
  }, [waitingForCollection])
  useCloudSync(api,ready && isTauri() && overview && !focus && !w && !explore)
  useProcessing(api, focus)
  useDownloads(api,ready,()=>go('Ferramentas','downloads'))
  useIdentifications(api)
  useEffect(() => {
    refresh().catch((e) => error(notifyError(e)))
  }, [])
  const go = (n: Nav, query = '', at?: number) => {
    if (!nav.some(([name]) => name === n)) return
    if (n === 'Revisão' && ['listening-practice', 'reinforce', 'shadow', 'write'].includes(query)) {
      n = 'Treinar'
      if (query === 'listening-practice') query = 'listen'
    }
    if (isTauri() && (n==='Dicionários' || (n==='Cartões' && !['packs','anki','web'].includes(query)))) {
      showFinder(false)
      void call('toolWindow',{page:n,seed:query}).catch(e=>msg(notifyError(e)))
      return
    }
    if(n === 'Biblioteca' && query === 'collection:history')n='Imersão'
    if(n === 'Progresso' && ['activity','calendar','history'].includes(query))n='Imersão'
    if (n === 'Biblioteca') {
      if (query === 'pastas' || query.startsWith('pasta:')) n = 'Pastas'
      if (query === 'frases' || query.startsWith('frases:')) n = 'Buscar frases'
    }
    if (n === 'Biblioteca' && query === 'tarefas') {
      prepare({ section: 'fila' })
      return
    }
    const replace = lateral({ tab, seed }, { tab: n, seed: query })
    if (at == null && n === 'Biblioteca' && query.startsWith('tipo:')) {
      setLibraryQuery({ ...libraryDefaults, section: query.slice(5) })
    }
    scroll.current[index] = window.scrollY
    origins.current[index] = (document.activeElement as HTMLElement)?.dataset?.origin ?? ''
    const currentRow = document.activeElement?.closest('.hy-item')
    originRows.current[index] = currentRow ? Array.from(document.querySelectorAll('.hy-item')).indexOf(currentRow) : -1
    if (at == null && (tab !== n || query !== seed)) {
      const next = replace ? index : index + 1
      move([...history.slice(0, next), { tab: n, seed: query }])
      scroll.current.length = next
      origins.current.length = next
      originRows.current.length = next
      point(next)
    } else if (at != null) point(at)
    if (!pinned && capture) toggleCapture(false)
    say('')
    enter(n==='Revisão' && ((query==='resume' && !!checkpoint.current) || query.startsWith('start:') || query.startsWith('practice-set:') || query.startsWith('review-set:')))
    setSeed(query)
    // A change of volume remounts the detail page. Keep its edition until
    // the user leaves the detail route or starts a different search.
    if (n !== 'Biblioteca' || !query.startsWith('id:') || !seed.startsWith('id:')) selectDetailEdition('')
    version((v) => v + 1)
    navigate(n)
    showFinder(false)
  }
  useEffect(() => {
    const origin = origins.current[index]
    if (origin && !focus && !w && !waitingForCollection) {
      let target = document.querySelector<HTMLElement>('[data-origin="' + CSS.escape(origin) + '"]')
      if (!target && originRows.current[index] >= 0) {
        const rows = document.querySelectorAll<HTMLElement>('.hy-main')
        target = rows[Math.min(rows.length - 1, originRows.current[index])] ?? document.querySelector('.hy-search input')
      }
      target?.focus({ preventScroll: true })
    }
    window.scrollTo(0, w || focus ? 0 : scroll.current[index] || 0)
  }, [w?.id, tab, nonce, focus, waitingForCollection])
  const jump = (i: number) => {
    if (history[i]) go(history[i].tab, history[i].seed, i)
  }
  useEffect(()=>{
    if (!isTauri()) return
    const off=listen<string>('nagi-review-card',({payload})=>go('Revisão',reviewRoute(payload)))
    return ()=>{void off.then(fn=>fn())}
  },[tab,seed,index,history])
  const visit = (name: string) => {
    setLibraryQuery(libraryDefaults)
    go('Biblioteca', 'pasta:' + name)
  }
  const launch = (p: Pin) => {
    if (db.homeTotals && /^(start|deck):/.test(p.seed)) {
      setPendingPin(p)
      return
    }
    const name = p.seed.slice(p.seed.indexOf(':') + 1)
    const deck = deckGroups(db).groups.get(name)
    if (/^(start|deck):/.test(p.seed) && !deck) {
      msg('Baralho indisponível. Escolha outro atalho.')
      customize(true)
      return
    }
    go(p.tab as Nav, p.seed)
    if (
      p.seed.startsWith('start:') &&
      deck &&
      [...deck].some((c) => eligible(c, db.instant, Date.now()))
    )
      enter(true)
  }
  useEffect(()=>{
    if(pendingPin && !db.homeTotals){
      setPendingPin(undefined)
      launch(pendingPin)
    }
  },[pendingPin,db.homeTotals])
  const exitStudy=()=>{
    if(direct && index)jump(index-1)
    else enter(false)
  }
  function destination(key:string) {
    if(key==='search')return showFinder(true)
    if(key==='bin')return showBin('all')
    if(key==='help')return shortcuts(true)
    if(key==='pins')return customize(true)
    if(key==='quick'){
      if(!focus)go('Revisão',canResume()?'resume':'')
      return
    }
    if(key==='resume')return go('Treinar',lastPractice()?.mode)
    if(key.startsWith('pin-')){
      const p=pins[Number(key.slice(4))]
      if(p)launch(p)
      return
    }
    const target=destinations[key]
    if(target && (target!==tab || seed || focus))go(target)
  }
  const dispatchRef=useRef(destination)
  dispatchRef.current=destination
  useEffect(()=>{
    if(!isTauri())return
    const off=listen<string>('nagi-destination',({payload})=>dispatchRef.current(payload))
    return ()=>{void off.then(fn=>fn())}
  },[])
  function canResume(){
    const saved=checkpoint.current
    if(!saved || saved.time<new Date().setHours(0,0,0,0))return false
    const now=Date.now()
    const opts=optionsFor(db,saved.rules.deck)
    if(opts.limit && saved.done>=opts.limit)return false
    const rows=(saved.ids?db.cards.filter(c=>saved.ids!.has(c.id)&&c.deck===saved.deck):filtered(db,saved.rules,now)).filter(c=>!saved.seed.startsWith('card:')||c.id===saved.seed.slice(5))
    return !!resumeQueue(scheduled(db,rows,now,opts),saved,now)
  }
  function central() {
    if(!ready || waitingForCollection || document.querySelector('.grades button:disabled'))return
    const last=lastPractice()
    const due=db.homeTotals ? db.homeTotals.due+db.homeTotals.fresh : db.cards.some(c=>eligible(c,db.instant,Date.now()))
    openHub({
      area:Object.keys(destinations).find(k=>destinations[k]===area)||'',
      dispatch:key=>dispatchRef.current(key),
      resume:last?'Retomar '+activities[last.mode][0].toLowerCase():'',
      review:!focus && due ? canResume()?'Retomar revisão':'Revisar agora' : '',
      extras:[['bin','Lixeira'],['help','Teclado'],['pins','Atalhos'],...pins.map((p,i)=>['pin-'+i,p.label])]
    })
  }
  const commands = [
    { name: 'Menu lateral', keys:'Ctrl Shift B',run:central },
    { name: 'Lixeira', keys: '', run: () => showBin('all') },
    { name: 'Personalizar atalhos', keys: '', run: () => customize(true) },
    { name: 'Capturas da imersão', keys: 'Ctrl Shift C', run: () => toggleCapture(!capture) },
    ...pins.map((p) => ({ name: 'Atalho · ' + p.label, keys: '', run: () => launch(p) })),
    { name: 'Adicionar obra', keys: 'Ctrl O', run: () => adding(true) },
    { name: 'Importar em lote', keys: '', run: () => adding('batch') },
    { name: 'Preparar mangás · OCR', keys: 'Ctrl Shift M', run: () => prepare({ section: 'mangas' }) },
    {
      name: 'Sincronizar audiobook · SubThx',
      keys: 'Ctrl Shift L',
      run: () => prepare({ section: 'audio' }),
    },
    { name: 'Fila e pastas monitoradas', keys: 'Ctrl Shift P', run: () => prepare({ section: 'fila' }) },
    { name: 'Trechos',keys:'',run:()=>go('Biblioteca','frases') },
    { name: 'Pastas da coleção', keys: 'Ctrl Shift F', run: () => go('Biblioteca', 'pastas') },
    { name: 'Importar baralho do Anki', keys: '', run: () => go('Cartões', 'anki') },
    { name: 'Gerenciar cartões', keys: 'Ctrl B', run: () => go('Cartões') },
    { name: 'Atalhos de teclado', keys: '?', run: () => shortcuts(true) },
    ...nav.map(([n, , keys]) => ({
      name: labelOf(n),
      keys,
      run: () => go(n),
    })),
    ...foldersOf(db.works).map((n) => ({ name: 'Pasta · ' + n, keys: '', run: () => visit(n) })),
  ]
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        w ||
        focus ||
        e.altKey ||
        document.querySelector('[role=dialog]:not(dialog),dialog[open]')
      )
        return
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')) return
      const key = e.ctrlKey ? 'Ctrl ' + (e.shiftKey ? 'Shift ' : '') + e.key.toUpperCase() : e.key
      const action = commands.find((x) => x.keys && x.keys === key)
      if (
        e.key === 'Escape' &&
        index &&
        !document.querySelector('.dock-wrap:not(.docked),.dock-body:focus-within')
      ) {
        e.preventDefault()
        jump(index - 1)
        return
      }
      if (action) {
        e.preventDefault()
        action.run()
      } else if (key === '/') {
        e.preventDefault()
        showFinder(true)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const openDetail = (item: Work) => go('Biblioteca', 'id:' + item.id)
  const [clock, updateClock] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => updateClock(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!isTauri()) return
    const update = listen<{
      work: string
      id: string
      seconds: number
      position: number
      progress: string
    }>('nagi-progress', ({ payload: p }) => {
      revision.current++
      set((db) => {
        const old = db.sessions.find((x) => x.id === p.id)
        const stamp = old?.stamp ?? Date.now()
        const session = {
          ...old,
          ...p,
          stamp,
          day: sessionDay(old ?? {stamp}),
          manual: 0,
          note: 'Imersão no aplicativo',
        }
        return {
          ...db,
          works: db.works.map((w) =>
            w.id === p.work ? { ...w, position: p.position, progress: p.progress } : w,
          ),
          sessions: p.seconds > 0 ? [session, ...db.sessions.filter((x) => x.id !== p.id)] : db.sessions,
        }
      })
    })
    const syncStudy = () => void refresh().catch((e) => msg(notifyError(e)))
    window.addEventListener('nagi-learned', syncStudy)
    const learned = listen<{ window: string }>('nagi-learning', ({ payload }) => {
      if (payload.window !== 'main') void refresh().catch((e) => msg(notifyError(e)))
    })
    const saved = listen('nagi-captured', () => void refresh().catch((e) => msg(notifyError(e))))
    return () => {
      void update.then((f) => f())
      void saved.then((f) => f())
      window.removeEventListener('nagi-learned', syncStudy)
      void learned.then((f) => f())
    }
  }, [])
  const minute = Math.floor(clock / 60_000)
  const lastMinute = useRef(minute)
  useEffect(() => {
    // Do not restart a long initial replay at the minute boundary. Catch
    // up once it completes, even if more than one minute elapsed.
    if (db.homeTotals?.pending) return
    if (minute !== lastMinute.current && db.homeTotals && !fullCollection.current)
      void refresh().catch((e) => msg(notifyError(e)))
    lastMinute.current = minute
  }, [minute, db.homeTotals?.pending])
  useEffect(() => {
    if (!ready || focus || !db.reviews.length || (tab !== 'Início' && tab !== 'Revisão')) return
    if (db.instant && Math.floor(db.instant.asOf / 60_000) === minute) return
    let alive = true
    const apply = (instant: Data['instant']) => {
      if (alive) set((current) => (current.reviews === db.reviews ? { ...current, instant } : current))
    }
    call<Data['instant']>('instant')
      .then(apply)
      .catch(() => apply(null))
    return () => {
      alive = false
    }
  }, [ready, focus, minute, db.reviews, tab, db.instant?.asOf])
  const home = tab === 'Início'
  const stage = async (item: Work, playNow=false) => {
    showFinder(false)
    if(!item.path)return openDetail(item)
    if (item.fileOnline===0) {
      try {
        const file=await choose(mediaFiles,'Reconectar · '+item.title)
        if(!file)return
        await manageLibrary('reconnect',{work:item.id,previous:item.path,path:file})
        await refresh()
        wake()
        msg('Arquivo reconectado. A posição foi preservada.')
      } catch(e){msg(notifyError(e))}
      return
    }
    if (!isTauri()) return read(item)
    try {
      await call('readerWindow', { id: item.id, play:playNow, position: item.jumpTo??(playNow&&item.position>=((item.playback?.duration||Infinity)-1)?0:undefined) })
    } catch (e) {
      msg(notifyError(e))
    }
  }
  function viewImported(id:string, action?: 'ocr'){
    const work=db.works.find(w=>w.id===id)
    if(!work)return msg('A obra não está disponível. Atualize a biblioteca.')
    adding(false)
    if (action === 'ocr' && work.kind === 'Mangá') prepareMedia(work)
    else openDetail(work)
  }
  useEffect(() => {
    if (tab !== 'Biblioteca' || !ready || !isTauri()) return
    let active = true
    const check = async () => {
      try {
        const current = await manageLibrary<number>('editorialRevision')
        if (active && current !== db.libraryRevision) await refresh()
      } catch (e) { if (active) msg(notifyError(e)) }
    }
    window.addEventListener('focus',check)
    return () => { active=false; window.removeEventListener('focus',check) }
  }, [tab,ready,db.libraryRevision])
  function organizeParts(work:Work){
    const series=collections(db.works,db.settings).find(g=>g.items.some(x=>x.id===work.id))
    if(series)arrangeParts(series)
  }
  async function trash(ids: string[], restore: boolean) {
    setMoving(true)
    try {
      await call('trash', { ids, restore })
      await refresh()
      removeWork(undefined)
      if (detail && ids.includes(detail.id)) go('Biblioteca')
      if (restore) wake()
      msg(restore ? (ids.length > 1 ? ids.length + ' obras restauradas.' : 'Obra restaurada.') : 'Obra movida para a lixeira.')
    } catch (e) {
      msg(notifyError(e))
    } finally {
      setMoving(false)
    }
  }
  function prepareMedia(work:Work) {
      prepare({section:work.kind==='Mangá'?'mangas':work.kind==='Vídeo'?'legendas':'audio',work})
  }
  const catalogWork = db.works.find(item => item.id === catalogId)
  function options(menu: Work, e?: MouseEvent, edition?: Series, suggested?: string[]) {
    const part=e?.target instanceof Element && e.target.closest('.ep-card,.parts-grid article')
    const present=menu.path && menu.fileOnline!==0
    const review={ name:'Revisar cartões da obra', Icon: BookMarked, run:()=>go('Revisão','work:'+menu.id) }
    const register={ name:'Registrar progresso', Icon:NotebookPen, run:()=>record({w:menu}) }
    const process={ name:menu.kind==='Mangá'?'Processar OCR':menu.kind==='Vídeo'?'Preparar áudio e legendas':'Preparar áudio',
      Icon: Wrench, run:()=>prepareMedia(menu) }
    if(part){
      const play=menu.fileOnline===0?'Reconectar':menu.status==='Concluída'?'Rever':menu.position?'Continuar':menu.kind==='Vídeo'?'Assistir':'Abrir'
      return openMenu(e,[
        ...(menu.path?[{name:play,Icon:Play,run:()=>stage(menu,true)}]:[]),
        {name:'Abrir ficha',Icon:BookOpen,run:()=>openDetail(menu)},
        register,
        ...(db.examples.some(row=>row.work===menu.id)?[review]:[]),
        ...(present?[process]:[]),
      ])
    }
    openMenu(e, [
      ...(e?[{ name: 'Abrir ficha', Icon: BookOpen, run: () => openDetail(menu) }]:[]),
      { name: menu.metadata ? 'Atualizar metadados' : 'Identificar obra', Icon: SearchIcon,
        run: () => showCatalog(menu.linkedBook || menu.id) },
      ...(menu.path && e ? [{ name: menu.fileOnline===0?'Reconectar':'Continuar', Icon: Play, run: () => stage(menu,true) }] : []),
      ...(present?[process]:[]),
      ...(menu.path?[{name:'Organizar partes',Icon:ListChecks,run:()=>edition?arrangeParts(edition):organizeParts(menu)}]:[]),
      ...(suggested?.length?[{name:'Conferir possível franquia',Icon:Layers3,run:()=>editGroup({ work:menu, scope:'franchise',suggested })}]:[]),
      { name: 'Organizar franquia', Icon: LibraryBig, run: () => editGroup({ work:menu, scope:'franchise' }) },
      { name: 'Agrupar por obra', Icon: Layers3, run: () => editGroup({ work:menu, scope:'adaptation' }) },
      { name: 'Organizar em pastas', Icon: FolderOpenDot, run: () => editFolder({ one: menu }) },
      register, review,
      {
        name: 'Excluir obra',
        Icon: Trash2,
        danger: true,
        run: () => {
          const series = collections(db.works, db.settings).find((g) =>
            g.items.some((w) => w.id === menu.id),
          )
          removeWork({ work: menu, all: false, series: series?.items.map((w) => w.id) ?? [menu.id] })
        },
      },
    ])
  }
  const library = (
    <>
      {subsection === 'pastas' && !folder ? (
        <Folders api={api} visit={visit} create={() => editFolder({})} />
      ) : subsection === 'frases' ? (
        <>
          <PassageSearch api={api} read={stage} state={passageStates.current.get(seed)!} />
          {!db.works.some((w) => w.path) && <p>Adicione uma obra para pesquisar nas suas mídias.</p>}
        </>
      ) : (
        <>
          {folder && (
            <div className="line spread folder-heading">
              <div className="line">
                <button
                  className="textbtn"
                  onClick={() =>
                    history[index - 1]?.seed === 'pastas' ? jump(index - 1) : go('Biblioteca', 'pastas')
                  }
                >
                  Pastas
                </button>
                <ChevronRight />
                <h2>{folder}</h2>
              </div>
              <button className="secondary" onClick={() => editFolder({ folder })}>
                <FolderPlus />
                Adicionar à pasta
              </button>
            </div>
          )}
          <HybridLibrary key={seed} api={api} scope={scope} state={shelfStates.current.get(shelfKey)!} query={libraryQuery} change={setLibraryQuery} folder={folder}
            scopeControl={!folder && !seed.startsWith('franchise:') && <CollectionNav scope={scope} change={v=>go('Biblioteca','collection:'+v)}/>}
            manage={!folder && <><Playlists api={api}/><RefreshDossiers api={api}/></>}
            organize={ids=>editFolder({ids})}
            family={seed.startsWith('franchise:')?seed.slice(10):''}
            visit={id=>go('Biblioteca','franchise:'+id)}
            back={()=>index?jump(index-1):go('Biblioteca')}
            menu={options} detail={openDetail} stage={w=>stage(w,true)} group={editGroup}
            trash={()=>showBin('work')} add={adding}/>
        </>
      )}
    </>
  )
  return (
    <>
      <WindowBehavior msg={msg}/>
      <OperationDock open={id=>go('Configurações','panel-'+id)} hidden={!!w || focus}/>
      <WindowBar
        capture={() => toggleCapture(!capture)}
        back={index ? () => jump(index - 1) : undefined}
        forward={history[index + 1] ? () => jump(index + 1) : undefined}
        reading={!!w || focus}
        video={!!w && ['Vídeo', 'Mangá', 'Novel'].includes(w.kind)}
        msg={msg}
        palette={() => showFinder(true)}
        central={central}
        navigation={<div className="n-context" data-tauri-drag-region>
          <NavigationToggle compact={compactNav} toggle={()=>setCompactNav(!compactNav)}/>
          <span>{labelOf(area)}</span>
          {(detail || area !== tab) && <><ChevronRight/><b>{detail?.title || labelOf(tab)}</b></>}
        </div>}
      />
      <div className={'shell top-shell ' + (w ? 'readingmode' : focus ? 'focus' : '')}>
        {!w && !focus && ready && !err && (
          <Navigation compact={compactNav} active={area} bin={()=>showBin('all')} help={()=>shortcuts(true)}
            items={primary.map(([name,icon,shortcut])=>({
              name,icon,shortcut,label:labelOf(name),select:()=>{
                if (!compactNav && matchMedia('(max-width:1000px)').matches) setCompactNav(true)
                go(name)
              }
            }))}/>
        )}
        {err ? (
          <div className="page error" role="alert">Não foi possível abrir o perfil. {err}
            <button className="secondary" onClick={()=>void refresh().catch(e=>error(notifyError(e)))}>Tentar novamente</button>
          </div>
        ) : !ready || waitingForCollection ? (
          <div className="page" role="status">Abrindo a coleção…</div>
        ) : w ? (
          <Reader key={w.id} work={w} initialPosition={w.jumpTo} api={api} exit={() => read(null)} />
        ) : (
          <main className="page" data-space={tab} key={tab + nonce}>
            {!home && !focus && !detail && tab !== 'Descobrir' && tab !== 'Biblioteca' && tab !== 'Buscar frases' && tab !== 'Configurações' && (tab !== 'Cartões' || ['packs', 'web', 'anki'].includes(seed)) && (
              <header className="heading">
                <div>
                  <span className="page-emblem"><PageIcon /></span>
                  <h1>
                    {tab === 'Cartões'
                      ? seed === 'anki'
                        ? 'Importar baralho'
                        : seed === 'packs'
                          ? 'Baralhos prontos'
                          : 'Gerenciar cartões'
                      : labelOf(tab)}
                  </h1>
                </div>
                {(tab === 'Cartões' || (area === 'Revisão' && !!seed)) && (
                  <button className="secondary" onClick={() => deckSummary && history[index-1]?.tab==='Revisão' ? jump(index-1) : go('Revisão')}>
                    <ArrowLeft />
                    Baralhos
                  </button>
                )}
              </header>
            )}
            {tab === 'Descobrir' && <Explorer api={api} visit={openDetail} close={() => go('Biblioteca')} />}
            {tab === 'Treinar' && <Training api={api} mode={seed} go={mode => go('Treinar',mode)} />}
            {tab === 'Ferramentas' && (
              <Studio route={history[index]} origin={origins.current[index]} api={api} section={seed || 'fila'} go={(id) => go('Ferramentas', id)}
                detail={openDetail} openWork={stage} />
            )}
            {!focus && update.release?.downloaded && tab !== 'Configurações' && (
              <div className="line filters" role="status">
                <button className="secondary" onClick={() => go('Configurações', 'updates')}>
                  <RefreshCw /> Nagi {update.release.version} pronto para instalar
                </button>
              </div>
            )}
            {home && <Home api={api} go={go} open={openDetail} stage={item=>stage(item,true)}
              selected={selectedHome} now={clock} add={adding} review={()=>destination('quick')} />}
            {(tab === 'Biblioteca' || !!subsection) &&
              (detail ? (
                <>
                  <WorkPage
                    edition={detailEdition}
                    selectEdition={selectDetailEdition}
                    api={api}
                    w={detail}
                    stage={stage}
                    menu={(edition,suggested)=>options(detail,undefined,edition,suggested)}
                    log={(old) => record({ w: db.works.find((x) => x.id === old?.work) ?? detail, old })}
                    go={go}
                    back={() => (index ? jump(index - 1) : go('Biblioteca'))}
                  />
                </>
              ) : (
                library
              ))}
            {tab === 'Dicionários' && <Dictionary key={seed} api={api} seed={seed} />}
            {tab === 'Cartões' && seed === 'packs' && (
              <PackShelf api={api} view={(s) => go('Cartões', s)} />
            )}
            {tab === 'Cartões' && seed === 'web' && <WebCards api={api} />}
            {tab === 'Cartões' && seed === 'anki' && <Anki api={api} view={() => go('Cartões', '')} />}
            {tab === 'Revisão' && (!seed || deckSummary) && !focus && <ReviewHub selection={deckSummary ? seed.slice(8) : ''} api={api} go={go} now={clock}
              paused={canResume()?paused:undefined} resume={()=>go('Revisão','resume')}
              start={deck=>{if(deck)go('Revisão','start:'+deck)}} />}
            {tab === 'Cartões' && !['packs', 'web', 'anki'].includes(seed) && (
              <CardBrowser
                key={seed}
                api={api}
                seed={seed}
                review={(id) => go('Revisão',reviewRoute(id))}
              />
            )}
            {tab === 'Revisão' && !deckSummary && (!!seed || focus) && (
              <Browse
                applyGrade={applyGrade}
                api={api}
                focus={focus}
                enter={on=>on?enter(true):exitStudy()}
                quick={seed==='quick'||!!restore?.quick}
                checkpoint={checkpoint}
                restore={restore}
                empty={()=>{move(items=>items.map((r,i)=>i===index?{tab:'Revisão',seed:''}:r));setSeed('');enter(false)}}
                seed={restore?.seed || (seed==='quick'||seed==='resume'?'all':seed || 'all')}
                key={tab+seed}
                review={tab === 'Revisão'}
              />
            )}
            {tab === 'Imersão' && <Collection api={api} open={openDetail} resume={item=>stage(item,true)} seed={seed} route={history[index]}/>}
            {tab === 'Progresso' && <Progress api={api} go={go} />}
            {tab === 'Configurações' && <Settings key={seed} route={history[index]} api={api} seed={seed} update={update} />}
          </main>
        )}
        <div id="study-panel" style={{ display: 'contents' }} />
        {ready && !waitingForCollection && !focus && !w && capture && (
          <Dock
            db={db}
            name="Capturas"
            detach={() => void call('toolWindow',{page:'Capturas', seed:captureFilter})
              .then(()=>toggleCapture(false)).catch(e=>msg(notifyError(e)))}
            area="capture"
            pinned={pinned}
            onPin={pin}
            close={() => toggleCapture(false)}
          >
            <Captures api={api} filter={captureFilter} select={filterCaptures} />
          </Dock>
        )}
      </div>
      {!waitingForCollection && <>
      {shortcutsOpen && <Shortcuts db={db} pins={pins} save={savePins} close={() => customize(false)} />}
      <datalist id="decknames">
        {Array.from(new Set(db.cards.map((c) => c.deck))).map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      {folderEdit && (
        <FolderEdit api={api} {...folderEdit} visit={visit} close={() => editFolder(undefined)} />
      )}
      {arranging && <PartEditor api={api} series={arranging} close={()=>arrangeParts(undefined)}/>}
      {groupEdit && <GroupDialog api={api} target={groupEdit} close={() => editGroup(undefined)} />}
      {preparation && (
        <Modal wide title="Ferramentas" close={() => prepare(undefined)}>
          <Studio
            api={api}
            section={preparation.section}
            key={preparation.section}
            initialWork={preparation.work}
            go={(section) => prepare({ section })}
            detail={(w) => {
              prepare(undefined)
              openDetail(w)
            }}
            openWork={(w) => {
              prepare(undefined)
              stage(w)
            }}
          />
        </Modal>
      )}
      {removal && (
        <Modal title="Excluir obra" close={() => removeWork(undefined)}>
          <div className="stack">
            <strong>{removal.work.title}</strong>
            {removal.series.length > 1 && (
              <label className="line">
                <input
                  type="checkbox"
                  checked={removal.all}
                  onChange={(e) => removeWork({ ...removal, all: e.target.checked })}
                />{' '}
                Incluir todos os {removal.series.length} itens desta obra
              </label>
            )}
            <p>
              Você pode restaurar a obra na lixeira da Imersão. Os arquivos, cartões e o histórico serão
              preservados.
            </p>
            <footer>
              <button className="secondary" onClick={() => removeWork(undefined)}>
                Cancelar
              </button>
              <button
                className="primary danger"
                disabled={moving}
                onClick={() => trash(removal.all ? removal.series : [removal.work.id], false)}
              >
                Mover para a lixeira
              </button>
            </footer>
          </div>
        </Modal>
      )}
      {bin && <RecycleBin initial={bin==='all'?undefined:'work'} api={api} close={()=>showBin(undefined)}/>}
      {catalogWork && <IdentityDialog key={catalogWork.id} api={api} w={catalogWork} close={() => showCatalog('')} />}
      <ContextMenu
        work={(id, e) => {
          const w = db.works.find((w) => w.id === id)
          if (w) options(w, e)
        }}
        find={!focus && !w ? (s) => go('Dicionários', s) : undefined}
      />
      {help && (
        <Modal title="Atalhos de teclado" close={() => shortcuts(false)}>
          <div className="key-list">
            {[
              { name: 'Busca rápida e comandos', keys: 'Ctrl K' },
              { name: 'Voltar e avançar', keys: 'Alt ← / →' },
              { name: 'Tela cheia', keys: 'F11' },
              ...commands.filter((x) => x.keys),
              { name: 'Vídeo em tela cheia', keys: 'F / duplo clique' },
              { name: 'Reproduzir ou pausar', keys: 'Espaço' },
              { name: 'Frase anterior ou seguinte no vídeo e audiolivro', keys: '← / →' },
              { name: 'Voltar ou avançar 5 segundos', keys: 'Shift + ← / →' },
              { name: 'Ajustar volume ou silenciar', keys: '↑ / ↓ / M' },
              { name: 'Próximo áudio ou legenda', keys: 'A / J' },
              { name: 'Mostrar ou ocultar legenda', keys: 'V' },
              { name: 'Alternar transcrição', keys: 'T' },
              { name: 'Dicionário na revisão', keys: 'Shift + apontar' },
              { name: 'Revelar resposta', keys: 'Espaço' },
              { name: 'Avaliar conforme os botões', keys: '1 a 2 ou 1 a 4' },
            ].map((x) => (
              <div key={x.name}>
                <span>{x.name}</span>
                <kbd>{x.keys}</kbd>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {finder && (
        <Finder
          db={db}
          close={() => showFinder(false)}
          open={(a) => (db.works.some((w) => w.id === a.id) ? openDetail(a) : stage(a))}
          commands={commands}
          find={go}
        />
      )}
      {add==='batch'?<BatchImport view={viewImported} api={api} paths={[]} close={()=>adding(false)} back={()=>adding(true)}/>:add && (
        <Add
          view={viewImported}
          volumes={(section) => {
            adding(false)
            prepare({ section })
          }}
          api={api}
          close={() => adding(false)}
          read={stage}
        />
      )}
      {log && (log.old
        ? !log.old.legacy ? <Collection api={api} edit={log.old} close={()=>record(null)}/> : <SessionCorrection w={log.w} old={log.old} api={api} close={() => record(null)} />
        : <Log w={log.w} api={api} close={() => record(null)} />)}
      </>}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button className="icon" aria-label="Fechar aviso" onClick={() => say('')}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}
installLeveling()
createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Provider delayDuration={400}>
      {detached ? <Detached options={detached}/> : readerOptions ? (
        <>
          <ReaderWindow />
          <ContextMenu />
        </>
      ) : (
        <App />
      )}
    </Provider>
  </MotionConfig>,
)
