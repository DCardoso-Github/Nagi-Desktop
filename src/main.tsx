import {SessionCorrection} from './SessionCorrection'
import { DesktopUpdate, useDesktopUpdate } from './DesktopUpdate'
import { ComponentManager } from './ComponentManager'
import { ImmersionHistory } from './ImmersionHistory'
import { readerOptions, ReaderWindow } from './ReaderWindow'
import { isTauri } from '@tauri-apps/api/core'
import { listen, emitTo } from '@tauri-apps/api/event'
import { CardFrame } from './CardAppearance'
import { CardExplorer, type Location as CardLocation } from './CardExplorer'
import { CardBrowser } from './CardBrowser'
import { ReviewLookup } from './ReviewLookup'
import { optionsFor, scheduled } from './deckOptions'
import { collections, groupSummary } from './series'
import { GroupDialog } from './GroupDialog'
import { SlidersHorizontal, Search as SearchIcon } from 'lucide-react'
import { Anki } from './Anki'
import { PackShelf, WebCards } from './Packs'
import { PassageSearch } from './LibraryQueue'
import { eligible, recordAnswer, type SavedGrade } from './reviewQueue'
import { library as manageLibrary, useProcessing, wake } from './processing'
import {
  useIdentifications,
  IdentitySettings,
  IdentityButton,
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
import { Explorer, WorkDetails, meta, sourceInfo } from './Catalog'
import { SavedRules, Activity, Pronunciation, filtered, type Rules } from './StudyTools'
import { deckGroups } from './deckGroups'
import { Studio } from './Studio'
import { Folders, FolderEdit, foldersOf } from './Folders'
import { Globe2, Wrench, FolderOpenDot, FolderPlus, Keyboard, Ellipsis, ListChecks } from 'lucide-react'
import { url } from './core'
import React, { useState, useEffect, useRef } from 'react'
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
import { MotionConfig, motion } from 'motion/react'
import { Provider } from '@radix-ui/react-tooltip'
import { WindowBar, Finder, Tip } from './Window'
import {
  ArrowLeft,
  Headphones,
  Tv,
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
import { WorkPage, Tile, StudyCalendar, Decks, titleOf } from './Shelves'
import { Goals } from './StudyPath'
import { JlptProgress } from './JlptProgress'
import { activity, setting } from './jlpt'

import { createPortal } from 'react-dom'
import { Home } from './Home'
import { Dock, Shortcuts, Captures, mediaSections } from './Workspace'
import { usePreference } from './preferences'
import { matchesSection, lateral, reviewTotals, type Pin } from './navigation'
import { PanelRight } from 'lucide-react'
import './layout.css'
import { ReviewHub } from './ReviewHub'
import './collection.css'
import './edition.css'
import './update.css'
import './desktop22.css'
import './desktop23.css'
import './collectionFlow.css'
import './design/system.css'
import { Navigation, NavigationToggle, useNavigationSize } from './design/Navigation'
import './design/navigation.css'
import { libraryIndex, queryLibrary, sectionCount } from './libraryIndex'
import { Artwork } from './Artwork'
import { PartEditor } from './PartEditor'
import { partOf, type Series } from './series'
import { VoicePanel } from './ui'
import { BatchImport } from './ImportDialog'
import { GraduationCap, ChartColumn, History as HistoryIcon, BookOpenCheck, Boxes, CalendarRange } from 'lucide-react'
import { SettingsNav, initialPanel, SchedulePanel, StoragePanel } from './ControlCenter'
import { ContextMenu, openMenu } from './ContextMenu'
import { RecycleBin } from './CardTrash'
import { Trash2 } from 'lucide-react'
// Keep keyboard shortcuts stable even when a section is put on hold.
const primary = [
  ['Início', House, 'Ctrl 1'],
  ['Biblioteca', LibraryBig, 'Ctrl 2'],
  ['Revisão', BookMarked, 'Ctrl 6'],
  ['Cartões', Layers3, 'Ctrl 5'],
  ['Progresso', TrendingUp, 'Ctrl 9'],
  ['Dicionários', BookOpenText, 'Ctrl 4'],
  ['Ferramentas', Wrench, 'Ctrl 3'],
  ['Configurações', Gear, 'Ctrl ,'],
] as const
const nav = [
  ...primary,
  ['Pastas', FolderPlus, ''],
  ['Buscar frases', SearchIcon, ''],
] as const
type Nav = (typeof nav)[number][0]
const labelOf = (n: Nav) => (n === 'Revisão' ? 'Revisar' : n)
const availablePin = (p: Pin) => nav.some(([tab]) => tab === p.tab)
const tools: Nav[] = ['Biblioteca', 'Pastas', 'Buscar frases']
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
  view: (id:string) => void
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
    loading(true)
    try {
      const data = {
        title: copyTitle || title,
        kind,
        path: manual ? '' : file,
        subtitle: manual ? '' : sub,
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
          const value = match ? preview : { local, state: 'ignored', suggestions: [] }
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
  return (
    <Modal
      title="Adicionar obra"
      close={() => {
        if (!busy) close()
      }}
    >
      <fieldset disabled={busy} style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
        <div className="switch">
          <button
            className={!manual ? 'active' : ''}
            onClick={() => {
              mode(false)
              arrange(undefined)
              setFile('')
              setTitle('')
              setSub('')
              setProgress('')
              setStatus(statuses[0])
            }}
          >
            Abrir arquivo
          </button>
          <button
            className={manual ? 'active' : ''}
            onClick={() => {
              mode(true)
              arrange(undefined)
              setTitle('')
            }}
          >
            Registro manual
          </button>
        </div>
        <div className="stack">
          {!manual && !file && (
            <div className="modes">
              {(
                [
                  ['Vídeo', Tv, ['mp4', 'mkv', 'webm']],
                  [
                    'Leitura',
                    BookOpen,
                    ['txt', 'epub', 'pdf', 'cbz', 'zip', 'jpg', 'jpeg', 'webp', 'png'],
                  ],
                  ['Escuta', Headphones, voices],
                ] as const
              ).map(([label, Icon, formats]) => (
                <button key={label} disabled={busy} onClick={() => pick([...formats])}>
                  <Icon />
                  {label}
                </button>
              ))}
            </div>
          )}
          {!manual && !file && (
            <button className="batch-entry" disabled={busy} onClick={() => setBatch([])}>
              <FolderPlus /><span><b>Importar em lote</b><small>Várias obras, episódios ou pastas</small></span>
              <ArrowRight />
            </button>
          )}
          {!manual && !file && (
            <div className="prepare-links">
              {[
                ['mangas', 'Volumes e OCR'],
                ['audio', 'Livros e áudio'],
                ['fila', 'Fila e pastas'],
                ['online', 'Fontes externas'],
              ].map(([id, label]) => (
                <button key={id} className="secondary" onClick={() => volumes(id)}>
                  <Wrench />
                  {label}
                </button>
              ))}
            </div>
          )}
          {!manual && !chapters && (
            <button className="drop" disabled={busy} onClick={() => pick()}>
              <FolderOpen />
              <b>{file ? base(file) : 'Selecionar arquivos'}</b>
              <small>Para vários capítulos, use Escuta e selecione os arquivos juntos.</small>
            </button>
          )}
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
              {sub ? base(sub) : 'Legenda opcional · SRT, ASS ou VTT'}
            </button>
          )}
          <label>
            Título
            <input placeholder="Nome da obra" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          {!manual && file && !chapters && (
            <>
              <label className="line">
                <input type="checkbox" checked={match} onChange={(e) => setMatch(e.target.checked)} />
                Identificar pelo título no MyAnimeList e em outros catálogos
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
          <button className="secondary" disabled={busy || !title.trim()} onClick={() => save(false)}>
            {kind === 'Mangá' ? 'Adicionar e gerar OCR' : 'Só adicionar'}
          </button>
        )}
        <button
          className="primary"
          disabled={!title.trim() || (!manual && !file) || busy}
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
        const Icon=(tabs[0]==='JLPT'?[GraduationCap,ChartColumn,CalendarRange,HistoryIcon]:[BookOpenCheck,Boxes])[n]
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
  return (
    <>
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
      {panel === 0 && (
        <SearchBox
          value={q}
          set={(v) => {
            results([])
            type(v)
          }}
          hint="Pesquisar grafia, leitura ou flexão · 取引, 海, 諦めた"
        />
      )}
      {!panel && !q && (
        <div className="zone-tools suggestions">
          <small>Experimente</small>
          {['彼女', '弱点', '取引', '食べたい'].map((word) => (
            <button key={word} lang="ja" onClick={() => type(word)}>
              {word}
            </button>
          ))}
        </div>
      )}
      {panel === 0 ? (
        q && (
          <div className="panel">
            {currentEntry && (
              <article className="entry fullentry">
                <div className="line">
                  <strong lang="ja">{currentEntry.term}</strong>
                  <span>{currentEntry.reading}</span>
                  {currentEntry.level && <span className="tag">{currentEntry.level}</span>}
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
          <div className="section">
            <h2>Pacotes locais</h2>
            <span className="faint">{api.db.packages.length} instalados</span>
          </div>
          <div className="panel">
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
          <p className="hint">
            Os arquivos ZIP originais são preservados. Entradas de texto são pesquisáveis. Os alertas
            listam os bancos recuperados e as entradas omitidas.
          </p>
        </>
      )}
    </>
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
function Browse({
  api,
  applyGrade,
  review,
  seed,
  openSource,
  focus,
  enter,
}: {
  api: Services
  applyGrade: (r: SavedGrade) => void
  review: boolean
  seed: string
  openSource: (w: Work) => void
  focus: boolean
  enter: (on: boolean) => void
}) {
  const { db, msg, refresh } = api
  const [drawer, showDrawer] = useState(false)
  const [fixed, pinDrawer] = usePreference(db, review ? 'review-pin' : 'deck-pin', false)
  const [lookup, showLookup] = useState(false)
  const [writing, writeKanji] = useState<boolean>()
  const fromCard = seed.startsWith('card:') ? seed.slice(5) : ''
  const fromWork = seed.startsWith('work:') ? seed.slice(5) : ''
  const fromDeck = /^(deck|start):/.test(seed) ? seed.slice(seed.indexOf(':') + 1) : ''
  const [q, type] = useState(
      fromCard || fromWork || fromDeck || (review && seed === 'all') || seed === 'new-only' ? '' : seed,
    ),
    [deck, filter] = useState(fromDeck),
    [kind, category] = useState(''),
    [state, stage] = useState(seed === 'new-only' ? 'Novo' : ''),
    [work, origin] = useState(fromWork)
  const opts = optionsFor(db, deck)
  const [entry, pick] = useState<(CardLocation & { selection?: Card[] }) | null>(null)
  const [grouped] = usePreference(db, 'groupTerms', true)
  const [back, flip] = useState(false),
    [next, preview] = useState<Next[]>([]),
    [busy, lock] = useState(false)
  const [zoom, setZoom] = usePreference(db, 'card-zoom', 100)
  const sending = useRef(false)
  const [done, count] = useState(0)
  const [timeNow, tick] = useState(Date.now())
  const [tag, tagBy] = useState(''),
    [mistakes, errors] = useState(false)
  const [practice, free] = useState(false),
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
  const list = React.useMemo(
    () =>
      filtered(db, { deck, kind, state, work, tag, mistakes, q }, timeNow).filter(
        (c) => !c.suspended && (!fromCard || c.id === fromCard),
      ),
    [db, deck, kind, state, work, tag, mistakes, q, timeNow],
  )
  const scheduledCards = React.useMemo(
    () => scheduled(db, list, timeNow, opts),
    [db, list, timeNow, deck],
  )
  const available = focus && practice ? list.slice(done) : scheduledCards
  const queue =
    opts.limit && review ? available.slice(0, Math.max(0, opts.limit - (focus ? done : 0))) : available
  const item = queue[0]
  const groups = deckGroups(db)
  const examples = item ? groups.examples(item, deck, work) : []
  const ex = item && examples[item.reps % examples.length]
  const byReading =
    writing ??
    (item && optionsFor(db, item.deck).writing) ??
    (item?.anki === 'writing' || item?.deck.startsWith('Escrita ·'))
  const start = useRef(Date.now()),
    op = useRef(crypto.randomUUID())
  useEffect(() => {
    const t = setInterval(() => {
      if (!focus || !item) tick(Date.now())
    }, 5000)
    return () => clearInterval(t)
  }, [item?.id, focus])
  React.useLayoutEffect(() => {
    if (focus) window.scrollTo(0, 0)
    flip(false)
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
      call<Next[]>('preview', { card: item.id })
        .then((n) => {
          if (alive) preview(n)
        })
        .catch((e) => msg(notifyError(e)))
      return () => {
        alive = false
      }
    }
  }, [item?.id, review, focus, practice])
  useEffect(() => {
    if ((!entry && !lookup) || !focus || !review) return
    const opened = Date.now(),
      reviewId = op.current
    return () => {
      if (op.current === reviewId) start.current += Date.now() - opened
    }
  }, [entry, focus, review, lookup])
  async function rate(grade: number) {
    if (sending.current || !focus || !back) return
    sending.current = true
    lock(true)
    try {
      if (practice) {
        if (grade === 3) score((h) => h + 1)
        count((d) => d + 1)
        flip(false)
        return
      }
      const saved = await call<SavedGrade | { repeat: true }>('grade', {
        grade,
        card: item.id,
        id: op.current,
        example: ex?.id,
        reps: item.reps,
        duration: Date.now() - start.current,
      })
      if ('repeat' in saved) await refresh()
      else applyGrade(saved)
      flip(false)
      count((d) => d + 1)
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
        !item ||
        lookup ||
        document.querySelector('[role=dialog],[role=menu],.card-frame.customizing') ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.repeat
      )
        return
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
                        <option value="">Todos os baralhos</option>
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
                        {db.works.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.title}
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
        <div className="panel setup">
          <span className="study-icon">
            <BookMarked />
          </span>
          <h2>
            {queue.length
              ? num(queue.length) + (queue.length === 1 ? ' cartão disponível' : ' cartões disponíveis')
              : 'Revisão em dia'}
          </h2>
          <p>
            {queue.length
              ? num(queue.filter((c) => c.reps > 0).length) +
                ' revisões · ' +
                num(queue.filter((c) => !c.reps).length) +
                ' novos'
              : db.instant && list.length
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
          </p>
          {queue.length > 0 && (
            <button
              className="primary"
              onClick={() => {
                count(0)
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
                score(0)
                free(true)
                enter(true)
              }}
            >
              Revisar sem alterar a agenda · {list.length}
            </button>
          )}
          <Offline api={api} queue={queue} />
          <small>
            {db.instant ? 'RWKV-Instant + FSRS-7' : 'Somente FSRS-7 · RWKV indisponível'} · Retenção de
            90%
          </small>
        </div>
      )}
      {review ? (
        <>
          {focus && (
            <div className="review-focus">
              <div className="review-scroll" key={item?.id}>
                {item ? (
                  <div key={item.id} className="review panel" style={{ zoom: zoom / 100 }}>
                    <ReviewLookup api={api} example={ex} onOpen={showLookup} />
                    {back ? (
                      <>
                        <Flash
                          autoplay={optionsFor(db, item.deck).autoplay !== false}
                          key={item.id}
                          start={item.reps}
                          card={item}
                          db={db}
                          openSource={openSource}
                          subset={examples}
                          browse={(card, tab) => pick({ card, tab })}
                          msg={msg}
                        />
                        <div className={next.length===4?'grades four':'grades'}>
                          {next.map((n,i) => (
                            <button
                              disabled={busy}
                              key={n.grade}
                              onClick={() => rate(n.grade)}
                              title={['','Não lembrei','Lembrei com dificuldade','Lembrei corretamente','Lembrei sem esforço'][n.grade]}
                            >
                              {n.grade === 1 ? <RotateCcw /> : <Check />}
                              <b>{['','Errei','Difícil','Bom','Fácil'][n.grade]}</b>
                              <small>
                                {practice
                                  ? 'Treino'
                                  : db.instant && n.grade > 1 && next.length===2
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
                              {byReading && ex.prompt ? (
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
                            <button className="primary" onClick={() => flip(true)}>
                              Mostrar resposta <kbd>Espaço</kbd>
                            </button>
                          </div>
                        )}
                      </CardFrame>
                    )}
                  </div>
                ) : (
                  <div className="placeholder panel">
                    <Check />
                    <h2>
                      {practice
                        ? 'Revisão livre concluída'
                        : available.length
                          ? 'Sessão concluída'
                          : 'Revisão em dia'}
                    </h2>
                    <p>
                      {practice
                        ? hits + ' acertos em ' + done + ' respostas. A agenda foi preservada.'
                        : db.cards.length
                          ? 'Nenhum cartão pendente para esta seleção.'
                          : 'Abra uma obra para criar seu primeiro cartão.'}
                    </p>
                    <button className="primary" onClick={() => enter(false)}>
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
                <div className="meter">
                  <i style={{ width: (100 * done) / Math.max(1, done + queue.length) + '%' }} />
                </div>
                <small>
                  {queue.length} {queue.length === 1 ? 'restante' : 'restantes'}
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
          source={review ? undefined : openSource}
        />
      )}
    </>
  )
}
import { ExchangeButton } from './Exchange'
function Progress({ api, db, log }: { api: Services; db: Data; log: (w: Work, s?: Session) => void }) {
  const [goals, edit] = useState(false)
  const { today, week, streak } = activity(db)
  const mins = week.reduce((a, d) => a + d.minutes, 0)
  const [panel, to] = useState(0)
  return (
    <>
      <Sections tabs={['JLPT', 'Atividade', 'Calendário', 'Histórico de imersão']} current={panel} set={to} />
      {panel === 0 && <JlptProgress api={api}/>}
      {panel === 1 && (
        <div className="stack">
          <div className="progress-strip">
            <div>
              <small>Imersão hoje</small>
              <strong>
                {today.minutes} / {setting(db, 'minutes', '30')} min
              </strong>
            </div>
            <div>
              <small>Últimos 7 dias</small>
              <strong>
                {mins} / {setting(db, 'learn:weekly', '210')} min
              </strong>
            </div>
            <div>
              <small>Revisões hoje</small>
              <strong>{today.answers}</strong>
            </div>
            <div>
              <small>Sequência</small>
              <strong>
                {streak} {streak === 1 ? 'dia' : 'dias'}
              </strong>
            </div>
            <ExchangeButton api={api} history />
            <button className="secondary" onClick={() => edit(true)}>
              Editar metas
            </button>
          </div>
          <Activity db={db} />
          {goals && <Goals api={api} close={() => edit(false)} />}
        </div>
      )}
      {panel === 2 && <StudyCalendar db={db} />}
      {panel === 3 && <ImmersionHistory db={db} log={log} />}
    </>
  )
}
function Settings({ api, seed, update }: {
  api: Services
  seed: string
  update: ReturnType<typeof useDesktopUpdate>
}) {
  const [edgePath, setEdgePath] = useState('')
  const [saving, set] = useState(false)
  const [installed, available] = useState<boolean>()
  const [installing, installingNow] = useState(false)
  useEffect(() => {
    void call<boolean>('aiInstalled')
      .then(available)
      .catch(() => {})
  }, [])
  async function install() {
    try {
      const path = await open({ directory: true, title: 'Selecione a pasta Nagi-IA' })
      if (!path) return
      installingNow(true)
      await call('installAI', { path })
      available(true)
      api.msg('Pacote instalado. Os próximos processamentos usarão os motores locais.')
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      installingNow(false)
    }
  }
  const [panel, to] = useState<number>(() => initialPanel(seed))
  async function backup() {
    try {
      const folder = await open({ directory: true })
      if (!folder) return
      set(true)
      const dest = await call<string>('backup', { folder })
      api.msg('Cópia salva em ' + dest)
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      set(false)
    }
  }
  return (
    <div className="n-settings">
      <div className="n-heading"><h1>Configurações</h1><span>Nagi 2 · Prévia 2</span></div>
      <SettingsNav panel={panel} choose={to} />
      <div className="settings-content stack" key={panel}>
      {panel === 0 && <AppearanceSettings />}
      {panel === 1 && <><VoicePanel api={api}/><Pronunciation api={api} /></>}
      {panel === 2 && <IdentitySettings api={api} />}
      {panel === 3 && <StoragePanel api={api} />}
      {panel === 3 && (
        <section className="panel">
          <h2>Backup de estudos</h2>
          <button className="primary" disabled={saving} onClick={backup}>
            <Database />
            {saving ? 'Copiando…' : 'Exportar cópia local'}
          </button>
          <p className="hint">
            Inclui a coleção SQLite e os anexos. Os índices dos dicionários e as obras completas ficam de
            fora.
          </p>
        </section>
      )}
      {panel === 4 && <SchedulePanel api={api} />}
      {panel === 6 && (
        <>
        <ComponentManager api={api} />
        <details className="panel"><summary>Pacote local com CUDA e SubThx</summary>
          <h2>Instalação avançada</h2>
          <h3>Pacote de IA · 4 GB</h3>
          <p>
            Adiciona sincronização pelo SubThx, alinhamento de fala e aceleração CUDA em computadores
            compatíveis. Selecione a pasta Nagi-IA da mesma versão.
          </p>
          <button className="primary" disabled={installing || !!installed} onClick={install}>
            {installed
              ? 'Pacote instalado'
              : installing
                ? 'Verificando e instalando…'
                : 'Instalar pacote local'}
          </button>
        </details>
        </>
      )}
      {panel === 7 && (
        <section className="panel stack">
          <h2>Extensão do Microsoft Edge</h2>
          <p>
            Consulte os dicionários locais e crie cartões a partir de legendas, seleções e gravações
            autorizadas de uma aba.
          </p>
          <div className="line wrap">
            <button
              className="primary"
              onClick={async () => {
                try {
                  setEdgePath(await call<string>('edge', { op: 'enable' }))
                  api.msg('Conexão local habilitada para este perfil do Windows.')
                } catch (e) {
                  api.msg(notifyError(e))
                }
              }}
            >
              Conectar ao Edge
            </button>
            <button
              className="secondary"
              onClick={async () => {
                try {
                  await call('edge', { op: 'disable' })
                  setEdgePath('')
                  api.msg('Conexão local desativada.')
                } catch (e) {
                  api.msg(notifyError(e))
                }
              }}
            >
              Desconectar
            </button>
          </div>
          <p>
            Em <b>edge://extensions</b>, ative o modo de desenvolvedor, clique em{' '}
            <b>Carregar sem compactação</b> e selecione a pasta da extensão. Abra o painel pelo ícone do
            Nagi na aba desejada. Clique em <b>Ativar Shift nesta aba</b>, aponte para a palavra e
            pressione <b>Shift</b>. Use <b>Enter</b> para criar o cartão no baralho escolhido.
          </p>
          {edgePath && (
            <input
              aria-label="Pasta da extensão"
              readOnly
              value={edgePath}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
          <small>
            Se mover o Nagi, reconecte pelo novo executável. O Edge pede autorização antes de
            compartilhar a aba. Alguns serviços restringem as legendas, a imagem ou o som.
          </small>
        </section>
      )}
      {panel === 5 && (
        <section className="panel">
          <DesktopUpdate update={update} />
          <p>Windows e Android · Transferências pela rede local ou por arquivo .nagi.</p>
          <h3>Componentes e atribuição</h3>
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
type DetachedOptions = { label: 'cards'|'dictionary'; seed:string; title:string }
const detached = (window as Window & { __NAGI_TOOL__?: DetachedOptions }).__NAGI_TOOL__

// This surface shares the collection but never starts another queue, updater or scanner.
function Detached({options}:{options:DetachedOptions}) {
  const [db,set] = useState<Data>()
  const [seed,search] = useState(options.seed)
  const [message,say] = useState('')
  const [error,fail] = useState('')
  const revision = useRef(0)
  const msg=(value:string)=>say(value)
  const read=async()=>{
    const n=++revision.current
    const next=await call<Data>('snapshot')
    if(n===revision.current){set(next);fail('')}
  }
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
      listen('nagi-captured',sync), listen('nagi-learning',sync)]
    window.addEventListener('focus',sync)
    sync()
    return ()=>{window.removeEventListener('focus',sync);subs.forEach(off=>void off.then(fn=>fn()))}
  },[])
  const api=db && {db,msg,refresh}
  const run=(task:Promise<unknown>)=>void task.catch(e=>msg(notifyError(e)))
  const cards=options.label==='cards'
  const Icon=cards?Layers3:BookOpenText
  return <>
    <WindowBar reading={false} video={false} sandbox={!!db && setting(db,'showcase')==='1'} msg={msg}
      navigation={<span className="detached-name" data-tauri-drag-region><Icon/>{options.title}</span>}
      palette={()=>document.querySelector<HTMLInputElement>('main input:not([type=checkbox])')?.focus()}/>
    <div className="shell top-shell detached-shell">
      <main className="page" data-space={cards?'Cartões':'Dicionários'}>
        {!api ? error || 'Abrindo a coleção…' : cards ?
          <CardBrowser api={api} seed={seed}
            openSource={w=>run(call('readerWindow',{id:w.id,position:w.jumpTo}))}
            review={card=>run(call('toolWindow',{page:'Revisão',card}))}/>
          : <Dictionary key={seed} api={api} seed={seed}/>}
      </main>
    </div>
    <ContextMenu/>
    {(message || (db && error)) && <div className="toast" role="status">{message||error}</div>}
  </>
}

function App() {
  const [arranging, arrangeParts] = useState<Series>()
  const [groupEdit, editGroup] = useState<Work>()
  const [filters, showFilters] = useState(false)
  const [folderEdit, editFolder] = useState<{ one?: Work; folder?: string }>(),
    [preparation, prepare] = useState<{ section: string; work?: Work }>(),
    [removal, removeWork] = useState<{ work: Work; series: string[]; all: boolean }>(),
    [bin, showBin] = useState<'all'|'work'>(),
    [moving, setMoving] = useState(false),
    [help, shortcuts] = useState(false)
  const scroll = useRef<number[]>([])
  const [explore, discover] = useState(false),
    [shelf, showShelf] = useState('')
  const [focus, enter] = useState(false)
  const [section, sectionTo] = useState('Todas')

  const [sort, order] = useState('Recentes')
  const [statusFilter,setStatusFilter]=useState('')
  const [mediaFilter,setMediaFilter]=useState('')
  function clearScope(){
    showShelf('')
    setStatusFilter('')
    setMediaFilter('')
  }

  const [finder, showFinder] = useState(false),
    [seed, setSeed] = useState(''),
    [nonce, version] = useState(0)
  const [db, set] = useState<Data>(initial),
    [tab, navigate] = useState<Nav>('Início'),
    [add, adding] = useState<boolean|'batch'>(false),
    [w, read] = useState<Work | null>(null),
    [log, record] = useState<{ w: Work; old?: Session } | null>(null),
    [toast, say] = useState(''),
    [q, search] = useState(''),
    [filter, group] = useState('')
  const [err, error] = useState(''),
    [ready, started] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const msg = (s: string) => {
    say(s)
    clearTimeout(timer.current!)
    timer.current = setTimeout(() => say(''), 5700)
  }
  const revision = useRef(0)
  const applyGrade = (answer: SavedGrade) => {
    revision.current++
    set((old) => recordAnswer(old, answer))
  }
  const refresh = async () => {
    // A background import may have started reading before the last answer.
    let data: Data, current: number
    do {
      current = revision.current
      data = await call<Data>('snapshot')
    } while (revision.current !== current)
    set(data)
    started(true)
  }
  const api = { db, refresh, msg }
  const sandbox = setting(db, 'showcase') === '1'
  const update = useDesktopUpdate(ready && !sandbox && isTauri())
  const edgeMarker = setting(db, 'edge-change')
  useEffect(() => {
    if (!ready || sandbox || focus || !isTauri()) return
    let pending = false,
      active = true
    async function check() {
      if (pending || document.hidden) return
      pending = true
      try {
        const marker = await call<string>('edge', { op: 'change' })
        if (active && marker && marker !== edgeMarker) await refresh()
      } catch {
        /* Local storage may be busy during an import. Retry on the next check. */
      } finally {
        pending = false
      }
    }
    const timer = setInterval(check, 5000)
    window.addEventListener('focus', check)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [edgeMarker, sandbox, focus, ready])
  const [compactMenu, setCompactMenu] = useNavigationSize(db)
  const [grid, showGrid] = usePreference(db, 'grid', true)
  const [storedPins, storePins] = usePreference<Pin[]>(db, 'pins', [])
  const pins = storedPins.filter(availablePin)
  // Keep pins for inactive sections on disk without exposing invalid routes.
  const savePins = (items: Pin[]) => storePins([...items, ...storedPins.filter((p) => !availablePin(p))])
  const [shortcutsOpen, customize] = useState(false)
  const [pinned, pin] = usePreference(db, 'capture-pin', false)
  const [capture, toggleCapture] = usePreference(db, 'capture-visible', false)
  const [fixed, fix] = usePreference(db, 'library-pin', false)
  const origins = useRef<string[]>([])
  const area = areaOf(tab)
  const PageIcon = nav.find(([name])=>name===tab)?.[1] ?? House
  const peers = area === 'Biblioteca' ? tools : []

  const detail =
    tab === 'Biblioteca' && seed.startsWith('id:')
      ? db.works.find((w) => w.id === seed.slice(3))
      : undefined
  const folder = tab === 'Pastas' && seed.startsWith('pasta:') ? seed.slice(6) : ''
  const subsection = tab === 'Pastas' ? 'pastas' : tab === 'Buscar frases' ? 'frases' : ''
  const [history, move] = useState<{ tab: Nav; seed: string }[]>([{ tab: 'Início', seed: '' }])
  const [index, point] = useState(0)
  useProcessing(api, focus)
  useIdentifications(api)
  useEffect(() => {
    refresh().catch((e) => error(notifyError(e)))
  }, [])
  const go = (n: Nav, query = '', at?: number) => {
    if (!nav.some(([name]) => name === n)) return
    if (isTauri() && (n==='Dicionários' || (n==='Cartões' && !['packs','anki','web'].includes(query)))) {
      showFinder(false)
      void call('toolWindow',{page:n,seed:query}).catch(e=>msg(notifyError(e)))
      return
    }
    if (n === 'Biblioteca') {
      if (query === 'pastas' || query.startsWith('pasta:')) n = 'Pastas'
      if (query === 'frases' || query.startsWith('frases:')) n = 'Buscar frases'
    }
    if (n === 'Biblioteca' && query === 'tarefas') {
      prepare({ section: 'fila' })
      return
    }
    const replace =
      lateral({ tab, seed }, { tab: n, seed: query }) ||
      (areaOf(n) === area && peers.includes(tab) && peers.includes(n))
    if (at == null && n === 'Biblioteca' && query.startsWith('tipo:')) {
      sectionTo(query.slice(5))
      group('')
      search('')
      clearScope()
    }
    scroll.current[index] = window.scrollY
    origins.current[index] = (document.activeElement as HTMLElement)?.dataset?.origin ?? ''
    if (at == null && (tab !== n || query !== seed)) {
      const next = replace ? index : index + 1
      move([...history.slice(0, next), { tab: n, seed: query }])
      scroll.current.length = next
      origins.current.length = next
      point(next)
    } else if (at != null) point(at)
    if (!pinned && capture) toggleCapture(false)
    if (!fixed) showFilters(false)
    say('')
    enter(false)
    setSeed(query)
    version((v) => v + 1)
    navigate(n)
    showFinder(false)
  }
  useEffect(() => {
    const origin = origins.current[index]
    if (origin && !focus && !w)
      document
        .querySelector<HTMLElement>('[data-origin="' + CSS.escape(origin) + '"]')
        ?.focus({ preventScroll: true })
    window.scrollTo(0, w || focus ? 0 : scroll.current[index] || 0)
  }, [w?.id, tab, nonce, focus])
  const jump = (i: number) => {
    if (history[i]) go(history[i].tab, history[i].seed, i)
  }
  useEffect(()=>{
    if (!isTauri()) return
    const off=listen<string>('nagi-review-card',({payload})=>go('Revisão','card:'+payload))
    return ()=>{void off.then(fn=>fn())}
  },[tab,seed,index,history])
  const visit = (name: string) => {
    sectionTo('Todas')
    group('')
    search('')
    clearScope()
    go('Biblioteca', 'pasta:' + name)
  }
  const launch = (p: Pin) => {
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
  const commands = [
    { name: compactMenu ? 'Expandir menu' : 'Recolher menu', keys: 'Ctrl Shift B', run: () => setCompactMenu(!compactMenu) },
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
    { name: 'Pastas da coleção', keys: 'Ctrl Shift F', run: () => go('Biblioteca', 'pastas') },
    { name: 'Importar baralho do Anki', keys: '', run: () => go('Cartões', 'anki') },
    { name: 'Explorador de cartões', keys: 'Ctrl B', run: () => go('Cartões') },
    { name: sandbox?'Fechar demonstração':'Abrir demonstração', keys:'', run: () => {
      if(sandbox) void getCurrentWindow().close()
      else void call('demoWindow').catch(e=>msg(notifyError(e)))
    }},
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
        document.querySelector('[role=dialog]')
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
      set((db) => {
        const old = db.sessions.find((x) => x.id === p.id)
        const session = {
          ...p,
          stamp: old?.stamp ?? Date.now(),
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
  const stage = async (item: Work) => {
    showFinder(false)
    if (!item.path) return openDetail(item)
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
      await call('readerWindow', { id: item.id, position: item.jumpTo })
    } catch (e) {
      msg(notifyError(e))
    }
  }
  function viewImported(id:string){
    const work=db.works.find(w=>w.id===id)
    if(!work)return msg('A obra não está disponível. Atualize a biblioteca.')
    adding(false)
    openDetail(work)
  }
  const showingCollection=!!ready&&!w&&!detail&&(tab==='Biblioteca'||!!folder)
  const bookIndex=React.useMemo(()=>showingCollection?libraryIndex(db.works,db.settings,folder):[],
    [showingCollection,db.works,db.settings,folder])
  const totals=React.useMemo(()=>mediaSections.map(name=>sectionCount(bookIndex,name)),[bookIndex])
  const grouped=React.useMemo(()=>queryLibrary(bookIndex,{section,filter,shelf:folder?'':shelf,sort,q,
    status:statusFilter,media:mediaFilter}),
    [bookIndex,section,filter,shelf,folder,sort,q,statusFilter,mediaFilter])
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
  function options(menu: Work, e?: MouseEvent) {
    openMenu(e, [
      { name: 'Abrir ficha', Icon: BookOpen, run: () => openDetail(menu) },
      ...(menu.path ? [{ name: menu.fileOnline===0?'Reconectar':'Continuar', Icon: BookMarked, run: () => stage(menu) }] : []),
      ...(menu.path
        ? [
            {
              name: menu.kind === 'Mangá' ? 'Preparar mangá e OCR' : 'Preparar áudio e legendas',
              Icon: Wrench,
              run: () => prepare({ section: menu.kind === 'Mangá' ? 'mangas' : 'audio', work: menu }),
            },
          ]
        : []),
      ...(menu.path?[{name:'Organizar partes',Icon:ListChecks,run:()=>organizeParts(menu)}]:[]),
      { name: 'Agrupar por obra', Icon: Layers3, run: () => editGroup(menu) },
      { name: 'Organizar em pastas', Icon: FolderOpenDot, run: () => editFolder({ one: menu }) },
      { name: 'Registrar progresso', Icon: NotebookPen, run: () => record({ w: menu }) },
      { name: 'Revisar cartões da obra', Icon: BookMarked, run: () => go('Revisão', 'work:' + menu.id) },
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
          <PassageSearch api={api} read={stage} seed={seed.startsWith('frases:') ? seed.slice(7) : ''} />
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
          <div className="collection-controls">
            <div className="switch" aria-label="Seções da biblioteca">
              {mediaSections.map((name, i) => {
                const Icon = [LibraryBig, Tv, GalleryVerticalEnd, BookOpen, Headphones][i]
                return (
                  <button
                    key={name}
                    aria-pressed={section === name}
                    className={section === name ? 'active' : ''}
                    onClick={() => {
                      sectionTo(name)
                      group('')
                    }}
                  >
                    <Icon />
                    {name} ·{' '}
                    {totals[i]}
                  </button>
                )
              })}
            </div>
            <div className="rail-controls">
              <label className="collection-search"><SearchIcon/>
                <input type="search" placeholder="Buscar na biblioteca" aria-label="Buscar na biblioteca" value={q}
                  onChange={e=>search(e.target.value)}/>
              </label>
              <button
                className="icon"
                title="Lixeira da coleção"
                aria-label="Lixeira da coleção"
                onClick={() => showBin('work')}
              >
                <Trash2 />
              </button>
              <button
                className="icon"
                title="Filtros e ordenação"
                aria-label="Filtros e ordenação"
                aria-pressed={filters || fixed}
                onClick={() => {
                  if (fixed) fix(false)
                  showFilters(!(filters || fixed))
                }}
              >
                <SlidersHorizontal />
              </button>
              {[LayoutGrid, List].map((Icon, i) => (
                <button
                  className="icon"
                  aria-pressed={grid === !i}
                  title={i ? 'Lista' : 'Capas'}
                  key={i}
                  onClick={() => {
                    showGrid(!i)
                  }}
                >
                  <Icon />
                </button>
              ))}
            </div>
          </div>
          <div className="collection-results">
            <small role="status">{num(grouped.length)} {grouped.length===1?'obra':'obras'}</small>
            <button className="textbtn" onClick={()=>adding('batch')}><FolderPlus/>Importar em lote</button>
            {(shelf || filter || statusFilter || mediaFilter || sort !== 'Recentes') && (
            <button className="textbtn" onClick={() => showFilters(true)}>
              <SlidersHorizontal />
              {[shelf.replace(/^@/,''),filter,statusFilter,mediaFilter,sort].filter(Boolean).join(' · ')}
            </button>
          )}
          </div>
          {!grouped.length ? (
            <div className="panel empty">
              <LibraryBig />
              <div className="grow">
                <b>{db.works.length ? 'Nenhuma obra encontrada' : 'Sua biblioteca começa aqui'}</b>
                <small>
                  {db.works.length
                    ? 'Mude os filtros ou tente outra busca.'
                    : 'Adicione um livro, mangá, vídeo ou audiobook.'}
                </small>
              </div>
              {db.works.length > 0 ? (
                <button
                  className="secondary"
                  onClick={() => {
                    search('')
                    group('')
                    clearScope()
                    sectionTo('Todas')
                  }}
                >
                  Limpar filtros
                </button>
              ) : (
                <button className="secondary" onClick={() => adding(true)}>
                  Adicionar
                </button>
              )}
            </div>
          ) : grid ? (
            <div className="tile-grid">
              {grouped
                .map((series) => series.resume)
                .map((a, index) => (
                  <Tile
                    series={grouped[index]}
                    menu={options}
                    key={a.id}
                    w={a}
                    open={openDetail}
                    quick={stage}
                  />
                ))}
            </div>
          ) : (
            <div className="panel list collection-list">
              {grouped
                .map((series) => series.resume)
                .map((a, index) => (
                  <div key={a.id} data-work-id={a.id} className="row">
                    <button data-origin={a.id} className="workbtn grow" onClick={() => openDetail(a)}>
                      <span className="list-cover"><Artwork work={a}/></span>
                      <div className="grow">
                        <b>{grouped[index].items.length > 1 ? grouped[index].title : titleOf(a)}</b>
                        {grouped[index].items.length > 1 && (
                          <small>{groupSummary(grouped[index].items)}</small>
                        )}
                        {!!a.chapterCount && <small>{a.chapterCount} capítulos · Audiobook</small>}
                        {a.chapterWarning && <small className="error">{a.chapterWarning}</small>}
                        <small>
                          {[a.kind,partOf(a).number!=null?partOf(a).label:'',a.progress||a.status,
                            a.fileOnline===0?'Indisponível':a.external?'Na origem':a.originalPath?'Cópia local':''].filter(Boolean).join(' · ')}
                        </small>
                        <WorkDetails work={a} db={db} />
                      </div>
                    </button>
                    <button
                      className="icon"
                      aria-label={'Opções de ' + a.title}
                      onClick={() => options(a)}
                    >
                      <Ellipsis />
                    </button>
                    <IdentityButton api={api} w={a} />
                    <button
                      className="icon"
                      title="Registrar progresso"
                      onClick={() => record({ w: a })}
                    >
                      <NotebookPen />
                    </button>
                    <button className="icon" title="Abrir" onClick={() => stage(a)}>
                      <ChevronRight />
                    </button>
                  </div>
                ))}
            </div>
          )}
        </>
      )}
    </>
  )
  return (
    <>
      <WindowBar
        sandbox={sandbox}
        capture={() => toggleCapture(!capture)}
        back={index ? () => jump(index - 1) : undefined}
        forward={history[index + 1] ? () => jump(index + 1) : undefined}
        reading={!!w || focus}
        video={!!w && ['Vídeo', 'Mangá', 'Novel'].includes(w.kind)}
        msg={msg}
        palette={() => showFinder(true)}
        toggleNavigation={<NavigationToggle compact={compactMenu} toggle={() => setCompactMenu(!compactMenu)}/>}
        navigation={<div className="n-context" data-tauri-drag-region>
          <span>{labelOf(area)}</span>
          {(detail || area !== tab) && <><ChevronRight/><b>{detail?.title || labelOf(tab)}</b></>}
        </div>}
      />
      <div className={'shell top-shell ' + (w ? 'readingmode' : focus ? 'focus' : '')}>
        {!w && !focus && <Navigation active={area} compact={compactMenu}
          items={primary.map(([name,icon,shortcut]) => ({
            name, icon, shortcut, label: name === 'Configurações' ? 'Ajustes' : labelOf(name),
            select: () => go(name),
          }))}
          bin={() => showBin('all')} help={() => shortcuts(true)}
          settings={seed => go('Configurações',seed)}/>}
        {err ? (
          <div className="page error">Não foi possível abrir o perfil. {err}</div>
        ) : !ready ? (
          <div className="page">Abrindo a coleção…</div>
        ) : w ? (
          <Reader key={w.id} work={w} api={api} exit={() => read(null)} />
        ) : (
          <main className="page" data-space={tab} key={tab + nonce}>
            {!focus && !detail && tab !== 'Configurações' && (tab !== 'Cartões' || ['packs', 'web', 'anki'].includes(seed)) && (
              <header className="heading">
                <div>
                  <span className="page-emblem"><PageIcon /></span>
                  <h1>
                    {tab === 'Cartões'
                      ? seed === 'anki'
                        ? 'Importar Anki'
                        : seed === 'packs'
                          ? 'Baralhos prontos'
                          : 'Buscar cartões'
                      : tab === 'Biblioteca'
                        ? 'Biblioteca'
                        : labelOf(tab)}
                  </h1>
                  {home && (
                    <div className="date">
                      <CalendarDays />
                      {new Date().toLocaleDateString('pt-BR', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      })}
                    </div>
                  )}
                </div>
                {!focus && peers.length > 0 && (
                  <div className="local-tabs" aria-label={area}>
                    {peers.map((n) => (
                      <button key={n} aria-pressed={n === tab} onClick={() => go(n)}>
                        {n==='Biblioteca'?<LibraryBig/>:n==='Pastas'?<FolderOpen/>:<SearchIcon/>}
                        {n === 'Biblioteca' ? 'Coleção' : n}
                      </button>
                    ))}
                    <button onClick={() => discover(true)} title="Explorar obras"><Globe2 /> Catálogos</button>
                  </div>
                )}
                {(tab === 'Cartões' || (area === 'Revisão' && !!seed)) && (
                  <button className="secondary" onClick={() => go('Revisão')}>
                    <ArrowLeft />
                    Baralhos
                  </button>
                )}
                {['Início', 'Biblioteca'].includes(tab) && (
                  <button className="primary" onClick={() => adding(true)}>
                    <Plus />
                    Adicionar obra
                  </button>
                )}
              </header>
            )}
            {tab === 'Ferramentas' && (
              <Studio api={api} section={seed || 'mangas'} go={(id) => go('Ferramentas', id)}
                detail={openDetail} openWork={stage} />
            )}
            {!focus && update.release?.downloaded && tab !== 'Configurações' && (
              <div className="line filters" role="status">
                <button className="secondary" onClick={() => go('Configurações', 'updates')}>
                  <RefreshCw /> Nagi {update.release.version} pronto para instalar
                </button>
              </div>
            )}
            {home && <Home api={api} go={go} open={openDetail} stage={stage} now={clock} />}
            {(tab === 'Biblioteca' || !!subsection) &&
              (detail ? (
                <>
                  <WorkPage
                    organize={()=>organizeParts(detail)}
                    api={api}
                    w={detail}
                    stage={stage}
                    menu={() => options(detail)}
                    log={(old) => record({ w: db.works.find((x) => x.id === old?.work) ?? detail, old })}
                    go={go}
                    back={() => (index ? jump(index - 1) : go('Biblioteca'))}
                  />
                </>
              ) : (
                library
              ))}
            {tab === 'Dicionários' && <Dictionary api={api} seed={seed} />}
            {tab === 'Cartões' && seed === 'packs' && (
              <PackShelf api={api} view={(s) => go('Cartões', s)} />
            )}
            {tab === 'Cartões' && seed === 'web' && <WebCards api={api} />}
            {tab === 'Cartões' && seed === 'anki' && <Anki api={api} view={() => go('Cartões', '')} />}
            {tab === 'Revisão' && !seed && <ReviewHub api={api} go={go} now={clock} />}
            {tab === 'Cartões' && !['packs', 'web', 'anki'].includes(seed) && (
              <CardBrowser
                key={seed}
                api={api}
                seed={seed}
                openSource={stage}
                review={(id) => go('Revisão', 'card:' + id)}
              />
            )}
            {tab === 'Revisão' && !!seed && (
              <Browse
                applyGrade={applyGrade}
                openSource={stage}
                api={api}
                focus={focus}
                enter={enter}
                seed={seed}
                key={tab}
                review={tab === 'Revisão'}
              />
            )}
            {tab === 'Progresso' && <Progress api={api} db={db} log={(w, old) => record({ w, old })} />}
            {tab === 'Configurações' && <Settings key={seed} api={api} seed={seed} update={update} />}
          </main>
        )}
        <div id="study-panel" style={{ display: 'contents' }} />
        {!focus &&
          !w &&
          (tab === 'Biblioteca' || !!folder) &&
          !detail &&
          (!subsection || folder) &&
          (filters || fixed) && (
            <Dock
              db={db}
              name="Filtros"
              area="library"
              pinned={fixed}
              onPin={(v) => {
                fix(v)
                showFilters(true)
              }}
              close={() => {
                showFilters(false)
                fix(false)
              }}
            >
              <div className="line filters shelf-filters">

                {!folder && (
                  <select aria-label="Estante" value={shelf} onChange={(e) => showShelf(e.target.value)}>
                    <option value="">Todas as estantes</option>
                    {[...new Set(db.works.flatMap((w) => w.shelves?.split('\n') || []))].map((s) => (
                      <option value={'@' + s} key={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
                <select aria-label="Situação" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
                  <option value="">Todas as situações</option>
                  {statuses.map(s=><option key={s}>{s}</option>)}
                </select>
                <select aria-label="Mídia" value={mediaFilter} onChange={e=>setMediaFilter(e.target.value)}>
                  <option value="">Todas as mídias</option>
                  {['Com narração','Cópias','Na origem','Indisponíveis','Em processamento','Sem arquivo'].map(s=><option key={s}>{s}</option>)}
                </select>
                <select aria-label="Tipo de obra" value={filter} onChange={(e) => group(e.target.value)}>
                  <option value="">Todos os tipos</option>
                  {kinds
                    .filter(k=>section==='Todas'||db.works.some(w=>w.kind===k&&matchesSection(w,section)))
                    .map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                </select>
                <select aria-label="Ordenar por" value={sort} onChange={(e) => order(e.target.value)}>
                  {['Recentes', 'Adição', 'Título', 'Nota'].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <button
                  className="textbtn"
                  onClick={() => {
                    search('')
                    group('')
                    clearScope()
                    order('Recentes')
                    showFilters(false)
                  }}
                >
                  Limpar
                </button>
              </div>
            </Dock>
          )}
        {ready && !focus && !w && capture && (
          <Dock
            db={db}
            name="Capturas"
            area="capture"
            pinned={pinned}
            onPin={pin}
            close={() => toggleCapture(false)}
          >
            <Captures api={api} stage={stage} />
          </Dock>
        )}
      </div>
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
      {groupEdit && <GroupDialog api={api} w={groupEdit} close={() => editGroup(undefined)} />}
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
      <ContextMenu
        work={(id, e) => {
          const w = db.works.find((w) => w.id === id)
          if (w) options(w, e)
        }}
        find={!focus && !w ? (s) => go('Dicionários', s) : undefined}
        commands={() => showFinder(true)}
        back={focus ? () => enter(false) : index > 0 ? () => jump(index - 1) : undefined}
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
              { name: 'Voltar ou avançar 5 segundos', keys: '← / →' },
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
      {explore && <Explorer api={api} close={() => discover(false)} />}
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
        ? <SessionCorrection w={log.w} old={log.old} api={api} close={() => record(null)} />
        : <Log w={log.w} api={api} close={() => record(null)} />)}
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
