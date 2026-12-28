import { ChapterActions } from './ChapterControls'
import { WorkCoverage } from './StudyFit'
import {storyFor} from './franchises.js'
import {stillTime, previewFrame, partProgress} from './episodes.js'
import {MonitorSmartphone, Download, ChartNoAxesCombined, PanelsTopLeft} from 'lucide-react'
import { WorkDossier, stillOf } from './WorkDossier'
import { identify as dossierOf } from './dossier.js'
import { getEpisodes } from './DiscoverFeed'
import { connectFacts } from './dossierView.js'
import { WorkInfo, PartCards } from './WorkInfo'
import { CardExplorer, type Location as CardLocation } from './CardExplorer'
import { groupSummary, collections, editionsOf, shelfPart, type Series } from './series'
import { Picker } from './design/Picker'
import { relatedImports } from './importIdentity'
import { useState, useRef, useEffect } from 'react'
import { deckGroups } from './deckGroups'
import { Ellipsis, ListOrdered, ScanText } from 'lucide-react'
import { decision, plannedTitle } from './partPlan'
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Play,
  Settings2,
  Flame,
  Layers3,
  Target,
  Clock3,
  ChevronDown,
  Check,
  ArrowLeft,
  NotebookPen,
  BookOpenText,
  History,
  Info,
  BookMarked,
  CalendarDays,
  Headphones,
  Clapperboard,
  LibraryBig,
  Search,
  GraduationCap,
  Star,
  PenLine,
  Volume2,
} from 'lucide-react'
import {
  time,
  seen,
  dateLabel,
  num,
  mastery,
  type Work,
  type Session,
  type Data,
  type Card,
} from './core'
import { Flash, Modal, iconOf, High, type Services } from './ui'
import { meta, sourceInfo } from './Catalog'
import { Goals } from './StudyPath'
import { activity, coverage, setting, type Topic } from './jlpt'
import { Artwork, coverOf } from './Artwork'
import { IdentityButton, identityLabel } from './Identification'
import { workSection } from './identity'
import { eligible } from './reviewQueue'
export type Go = (
  n: 'Início' | 'Biblioteca' | 'Dicionários' | 'Revisão' | 'Cartões' | 'Progresso' | 'Treinar' | 'Configurações',
  seed?: string,
) => void
export function titleOf(w: Work) {
  const reviewed=decision(w)
  if(reviewed)return plannedTitle(reviewed,w.kind)
  return meta(w).title || w.title
}
const mediaLabel = (w: Work) =>
  w.kind === 'Novel' ? 'Novel' : w.kind === 'Escuta' && w.chapterCount ? 'Audiobook' : w.kind
function unitOf(w: Work) {
  if (w.progress) return w.progress
  if (w.chapterCount) return w.chapterCount + ' capítulos'
  const total = w.total || meta(w).total
  if (total) return (w.units || 0) + ' / ' + total + ' ' + (w.unit || '')
  return w.status
}
function progress(w: Work) {
  const total = w.total || meta(w).total || 0
  return w.status === 'Concluída'
    ? 100
    : total
      ? Math.min(100, Math.round(((w.units || 0) / total) * 100))
      : 0
}
export function Tile({
  series,
  w,
  open,
  quick,
  menu,
}: {
  w: Work
  open: (w: Work) => void
  series?: Series
  quick?: (w: Work) => void
  menu?: (w: Work) => void
}) {
  const Icon = iconOf(w.kind)
  const grouped = series && series.items.length > 1
  const pct = progress(w)
  return (
    <div className="tile" data-work-id={w.id}>
      {menu && (
        <button className="tile-options" aria-label={'Opções de ' + titleOf(w)} onClick={() => menu(w)}>
          <Ellipsis />
        </button>
      )}
      <button className="tile-main" data-origin={w.id} onClick={() => open(w)} title={w.title}>
        <span className="tile-poster">
          <Artwork work={grouped ? series.items.find((x) => x.cover || x.autoCover) || w : w} />
          <span className="tile-tag">
            <Icon />
            {grouped ? groupSummary(series.items) : mediaLabel(w)}
          </span>
          {pct > 0 && (
            <span className="tile-meter">
              <i style={{ width: pct + '%' }} />
            </span>
          )}
        </span>
        <b>{grouped ? series.title : titleOf(w)}</b>
        <small>
          {grouped
            ? [shelfPart(w,series.story), w.progress].filter(Boolean).join(' · ')
            : w.status === 'Concluída'
              ? 'Concluída'
              : unitOf(w)}
        </small>
      </button>
      {!w.path && w.kind!=='Estudo'&&<small><MonitorSmartphone size={15}/> Sem arquivo local</small>}
      {quick && w.path && (
        <button className="quick-start" title={'Abrir ' + w.title} onClick={() => quick(w)}>
          <Play fill="currentColor" />
        </button>
      )}
    </div>
  )
}
export function WorkPage({
  reviewFranchise,
  processMedia,
  edition,
  selectEdition,
  organize,
  api,
  w,
  log,
  stage,
  go,
  back,
  menu,
}: {
  api: Services
  w: Work
  log: (s?: Session) => void
  edition: string
  processMedia: (work:Work) => void
  reviewFranchise: (ids:string[]) => void
  selectEdition: (value:string) => void
  stage: (w: Work, playNow?:boolean) => void
  go: Go
  organize: (selection?: Series) => void
  menu: () => void
  back: () => void
}) {
  const { db } = api
  const original = collections(db.works, db.settings).find((g) => g.items.some((x) => x.id === w.id))
  const story = storyFor(w,db.works,db.settings)
  const adaptation = original && story.grouped ? {...original,title:story.title,items:story.items} : original
  const related = relatedImports(db.works,w)
  const sequence = story.grouped && (story.format==='Filmes' || (
    story.parts.every(p=>p.number>0) && new Set(story.parts.map(p=>p.season+'/'+p.number)).size===story.parts.length))
  const editions = sequence ? [] : editionsOf(adaptation?.items ?? [w])
  const activeEdition = editions.find(e => e.value === edition && e.items.some(item => item.id === w.id))
  const group = adaptation && activeEdition
    ? { ...adaptation, items: activeEdition.items, resume: w }
    : adaptation
  const grouped = group && group.items.length > 1

  const [part, scope] = useState('')
  const ids = new Map((group?.items ?? [w]).filter((x) => !part || x.id === part).map((x) => [x.id, x]))
  const sessions = db.sessions.filter((s) => ids.has(s.work))
  const examples = db.examples.filter((e) => ids.has(e.work))
  const byCard = new Map(db.cards.map((c) => [c.id, c]))
  const cards = Array.from(new Set(examples.map((e) => e.card)))
  const binding=dossierOf(w)
  const parts = story.format==='Filmes' ? 'Filmes' : !sequence && group?.items.some((x) => x.linkedAudio && x.linkedAudio !== x.id)
    ? 'Livro e áudio'
    : ['Vídeo', 'Anime', 'Série'].includes(w.kind)
      ? 'Episódios'
      : w.kind === 'Escuta' || binding.chapter
        ? 'Capítulos'
        : w.kind === 'Filme'
          ? 'Filme'
          : 'Volumes'

  const sections = [
    {title:'Sobre a obra', Icon:BookOpenText, hint:'Sinopse e ficha técnica'},
    {title:'Vocabulário', Icon:ChartNoAxesCombined, hint:'Cobertura e frequência'},
    {title:'Cartões', Icon:Layers3, hint:cards.length===1 ? '1 cartão' : cards.length+' cartões'},
    {title:'Histórico', Icon:History, hint:sessions.length===1 ? '1 sessão' : sessions.length+' sessões'},
  ]
  const [still,setStill]=useState({id:'',src:''})
  const [expanded,expand]=useState(false)
  const [chapters,showChapters]=useState(false)
  useEffect(()=>{
    let active=true
    expand(false)
    showChapters(false)
    if(w.kind==='Vídeo' && w.path && w.fileOnline!==0)
      void previewFrame(w,stillTime(w),stillOf).then(src=>{if(active)setStill({id:w.id,src})}).catch(()=>{})
    return ()=>{active=false}
  },[w.id,w.fileRevision])
  const completion=partProgress(w)
  const backdrop=(still.id===w.id && still.src)||coverOf(w)

  const [active,activate]=useState({id:'',page:''})
  const page=active.id===w.id ? active.page : parts
  const section=sections.find(s=>s.title===page)
  const set=(name:string)=>{
    expand(false)
    scope('')
    activate({id:w.id,page:name})
    requestAnimationFrame(()=>document.querySelector<HTMLElement>('.work-return, .ep-actions .work-expand')?.focus({preventScroll:true}))
  }
  const start=(a:Work)=>stage(a,a.kind==='Vídeo'||a.kind==='Escuta')
  const facts=useRef<HTMLDivElement>(null)
  useEffect(()=>connectFacts(facts.current!,w),[w])
  const download=(episode=binding.part,season=binding.season)=>getEpisodes(api,w,episode,season)
  const dossier=(tab:string)=><WorkDossier facts={html=>{if(facts.current)facts.current.innerHTML=html}} acquire={download} w={w} tab={tab} api={api} play={start} choose={a=>go('Biblioteca','id:'+a.id)}/>
  const [web, browse] = useState<CardLocation>()
  const label = (id: string) => shelfPart(ids.get(id)!,story) || ids.get(id)?.title
  const available = !!w.path
  const Icon = iconOf(w.kind)
  return (
    <>

      <section data-work-id={w.id} className={section ? "ep-hero is-exploring" : "ep-hero"}>
        {backdrop && <img className="ep-scene" alt="" src={backdrop}/>}
        <div className="ep-top">
          <button className="icon" aria-label="Voltar" onClick={back}><ArrowLeft/></button>
          <div className="ep-utilities">
            {(binding.video||w.kind==='Mangá') && <button className="icon" title="Downloads" aria-label="Downloads" onClick={()=>download()}><Download/></button>}
            {binding.video&&available&&w.fileOnline!==0&&<button className="icon" title="Capítulos do episódio" aria-label="Capítulos do episódio" onClick={()=>showChapters(true)}><Clapperboard/></button>}
            <button className="icon" aria-label="Gerenciar coleção" title="Gerenciar coleção" aria-expanded={expanded} onClick={()=>expand(!expanded)}><Settings2/></button>
            <button className="icon" aria-label="Opções da obra" title="Opções da obra" onClick={menu}><Ellipsis/></button>
          </div>
        </div>
        <div className="ep-lead">
          <div className="ep-poster"><Artwork work={w}/></div>
          <div className="ep-info">
            <div className="ep-eyebrow"><Icon/>{[story.format||mediaLabel(w),story.format!=='Filmes'&&binding.season?'Temporada '+binding.season:'',w.personal?.favorite?'Favorita':''].filter(Boolean).join('  ·  ')}</div>
            <h1 lang="ja">{story.format==='Filmes'?w.title:story.grouped?story.title:binding.video?binding.name:grouped?adaptation?.title||titleOf(w):titleOf(w)}</h1>
            <div className="stream-meta" ref={facts}/>
            <div className="ep-facts">{[story.format!=='Filmes'&&binding.part?'第'+binding.part+(binding.video||binding.chapter?'話':w.kind==='Escuta'?'章':'巻'):'',binding.absolute?'Nº '+binding.absolute:'',w.progress||w.status].filter(Boolean).join('  ·  ')}
              {completion>0 && <progress aria-label="Progresso da parte" max={100} value={completion}/>}
            </div>
            <div className="ep-actions">
              {available ? <button className="ep-resume" onClick={()=>start(w)}><Play fill="currentColor"/>{w.fileOnline===0?'Reconectar':w.position?'Continuar':binding.video?'Assistir':'Abrir obra'}</button>
              : <button className="ep-resume" onClick={()=>log()}><PenLine/>Registrar progresso</button>}
              {!section && <button className="ep-manage work-expand" onClick={()=>set('Sobre a obra')}><PanelsTopLeft/>Explorar obra</button>}
            </div>
          </div>
        </div>
      </section>
      {chapters && <Modal title="Capítulos do episódio" close={()=>showChapters(false)} wide>
        <ChapterActions key={w.id} work={w} db={db} items={group?.items || [w]}/>
      </Modal>}
      {expanded && <section className="work-tools" aria-label="Gerenciar coleção">
        <div className="ep-admin line wrap">
        {!!w.path && <button className="secondary" onClick={()=>organize(activeEdition ? group : undefined)}><ListOrdered/>Organizar partes</button>}
        <IdentityButton w={w} api={api} labeled/>
        <button className="secondary" onClick={()=>log()}><NotebookPen/>Registrar progresso</button>
        {cards.length>0 && <button className="secondary" onClick={()=>go('Revisão','work:'+w.id)}><Layers3/>Revisar cartões</button>}

            {!!related.length&&<button className="secondary" onClick={()=>reviewFranchise(related)}>
              <Layers3/>Conferir possível franquia</button>}
            {available && w.kind==='Mangá' && w.fileOnline!==0 && (
              <button className="secondary" onClick={()=>processMedia(w)}><ScanText/>Processar OCR</button>
            )}
          {editions.length > 1 && <div className="hy-edition">
            <Picker label="Edição" value={activeEdition?.value ?? ''}
              items={[{value:'',label:'Todas as edições'}, ...editions.map(({value,label})=>({value,label}))]}
              onChoose={value=>{
                const chosen=editions.find(e=>e.value===value)
                scope('')
                selectEdition(value)
                if(chosen&&!chosen.items.some(item=>item.id===w.id))go('Biblioteca','id:'+chosen.resume.id)
              }}/>
          </div>}

        </div>
      </section>}
      {section && <div className="work-heading ds-navigation">
        <button className="work-return" onClick={()=>set(parts)}><ArrowLeft/>{parts}</button>
        <nav className="ds-switch" aria-label="Explorar obra">
          {sections.map(({title,hint,Icon})=><button key={title} aria-pressed={page===title} title={hint} onClick={()=>set(title)}><Icon/>{title}</button>)}
        </nav>
        {grouped && ['Cartões', 'Histórico'].includes(page) && (
          <select aria-label="Parte da obra" value={part} onChange={(e) => scope(e.target.value)}>
            <option value="">Obra completa</option>
            {group.items.map((x) => (
              <option key={x.id} value={x.id}>
                {shelfPart(x,story)}{story.format!=='Filmes' && ' · '+x.title}
              </option>
            ))}
          </select>
        )}
      </div>}
      {page === 'Vocabulário' && <WorkCoverage key={w.id} db={db} w={w}/>}
      {page===parts && (binding.key||binding.video||story.grouped) && !activeEdition && editions.length<2 && parts!=='Livro e áudio' && w.kind!=='Escuta' ? dossier('parts') : page === parts && (
        <PartCards
          key={w.id}
          items={group?.items || [w]}
          emptyContents={available && !grouped && editions.length < 2 ? (
            <nav className="work-shortcuts single-work-links" aria-label="Estudo da obra">
              {sections.slice(1).map(({title,hint,Icon})=>(
                <button key={title} onClick={()=>set(title)}>
                  <Icon/><span><b>{title}</b><small>{hint}</small></span><ChevronRight/>
                </button>
              ))}
            </nav>
          ) : undefined}
          work={w}
          stage={stage}
          choose={(item) => go('Biblioteca', 'id:' + item.id)}
        />
      )}
      {page === 'Sobre a obra' && (
        <>
          {dossier('overview')}
          {w.chapterWarning && <p className="error">{w.chapterWarning}</p>}
          {w.notes && (
            <>
              <div className="section">
                <h2>Minha resenha</h2>
              </div>
              <p>{w.notes}</p>
            </>
          )}
          {w.chapterCount ? (
            <p className="hint">
              {w.chapterCount} capítulos de áudio · Abra a obra para navegar pelos capítulos.
            </p>
          ) : null}
        </>
      )}
      {page === 'Cartões' && (
        <div className="panel list work-records">
          <div className="ep-heading"><h3>Frases da obra</h3><span>{examples.length}</span></div>
          {!examples.length && <p>Ao criar um cartão nesta obra, a frase aparecerá aqui.</p>}
          {examples.map((e) => {
            const card = byCard.get(e.card)
            return (
              card && (
                <button
                  key={e.id}
                  className="widebtn row"
                  onClick={() =>
                    browse({
                      card,
                      example: deckGroups(db)
                        .examples(card, '', '')
                        .findIndex((x) => x.id === e.id),
                    })
                  }
                >
                  <b lang="ja">{card.term}</b>
                  <span className="grow quote" lang="ja">
                    <High ex={e} />
                  </span>
                  {grouped && <small>{label(e.work)}</small>}
                  <ChevronRight />
                </button>
              )
            )
          })}
        </div>
      )}
      {page === 'Histórico' && (
        <div className="panel work-records">
          <div className="ep-heading"><h3>Sessões</h3><span>{sessions.length}</span>
            <button className="secondary" onClick={()=>log()}><NotebookPen/>Registrar progresso</button>
          </div>
          {!sessions.length && <p>Sem sessões registradas.</p>}
          {sessions.map((s) => (
            <button className="row widebtn" key={s.id} onClick={() => log(s)}>
              <History />
              {grouped && <small>{label(s.work)}</small>}
              <b>{dateLabel(s.stamp)}</b>
              <span className="grow">{s.note}</span>
              {s.seconds ? time(s.seconds) : 'Sem duração'}
              <PenLine />
            </button>
          ))}
        </div>
      )}
      {web && (
        <CardExplorer
          entry={web}
          grouped={false}
          api={api}
          close={() => browse(undefined)}
        />
      )}
    </>
  )
}
export function StudyCalendar({ db }: { db: Data }) {
  const { calendar, streak } = activity(db)
  const [selected, choose] = useState(90)
  const day = calendar[selected]
  return (
    <section className="panel calendar">
      <div className="line spread">
        <h3>Últimos 91 dias</h3>
        <span className="streak">
          <Flame />
          {streak} dias seguidos
        </span>
      </div>
      <div className="calendar-grid">
        {calendar.map((d, i) => (
          <button
            key={i}
            title={dateLabel(+d.date) + ' · ' + d.minutes + ' min · ' + d.answers + ' revisões'}
            aria-pressed={selected === i}
            onClick={() => choose(i)}
            data-tone={
              !d.active ? 0 : d.minutes >= 60 ? 4 : d.minutes >= 30 ? 3 : d.minutes >= 15 ? 2 : 1
            }
          />
        ))}
      </div>
      <small>
        {dateLabel(+day.date)} · {day.minutes} min de imersão · {day.answers} revisões
      </small>
    </section>
  )
}
export function Decks({
  db,
  choose,
  selected,
}: {
  db: Data
  choose: (deck: string) => void
  selected: string
}) {
  const { names: decks, groups } = deckGroups(db)
  if (!decks.length) return null
  return (
    <div className="deck-grid">
      {decks.map((deck) => {
        const cards = [...groups.get(deck)!]
        const due = cards.filter((c) => c.reps > 0 && eligible(c, db.instant, Date.now())).length
        return (
          <button
            key={deck}
            className="panel"
            aria-pressed={deck === selected}
            onClick={() => choose(deck === selected ? '' : deck)}
          >
            <Layers3 />
            <b>{deck}</b>
            <small>
              {cards.length} cartões · {due} para revisar
            </small>
          </button>
        )
      })}
    </div>
  )
}
