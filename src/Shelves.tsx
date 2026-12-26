import { ChapterActions } from './ChapterControls'
import { WorkCoverage } from './StudyFit'
import {MonitorSmartphone, Download, Files, UsersRound, ChartNoAxesCombined, PanelsTopLeft} from 'lucide-react'
import { WorkDossier, stillOf } from './WorkDossier'
import { identify as dossierOf } from './dossier.js'
import { getEpisodes } from './DiscoverFeed'
import { connectFacts } from './dossierView.js'
import { WorkInfo, PartCards } from './WorkInfo'
import { CardExplorer, type Location as CardLocation } from './CardExplorer'
import { groupSummary, collections, editionsOf, partOf, type Series } from './series'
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
  n: 'Início' | 'Biblioteca' | 'Dicionários' | 'Revisão' | 'Cartões' | 'Progresso' | 'Configurações',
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
            ? [partOf(w).label, w.progress].filter(Boolean).join(' · ')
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
  const adaptation = collections(db.works, db.settings).find((g) => g.items.some((x) => x.id === w.id))
  const related = relatedImports(db.works,w)
  const editions = editionsOf(adaptation?.items ?? [w])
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
  const parts = group?.items.some((x) => x.linkedAudio && x.linkedAudio !== x.id)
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
    {title:'Cartões', Icon:Layers3, hint:cards.length+' na coleção'},
    {title:'Histórico', Icon:History, hint:sessions.length+' sessões'},
    {title:'Créditos e edições', Icon:UsersRound, hint:'Equipe e publicação'},
    {title:'Arquivos e fontes', Icon:Files, hint:'Mídia e catálogos'},
    ...(w.kind==='Vídeo'?[{title:'Capítulos do episódio', Icon:Clapperboard, hint:'Abertura, final e outros'}]:[]),
  ]
  const [still,setStill]=useState({id:'',src:''})
  const [expanded,expand]=useState(false)
  useEffect(()=>{
    let active=true
    expand(false)
    if(w.kind==='Vídeo' && w.path && w.fileOnline!==0 && w.position>2)
      void stillOf(w,Math.min(85,Math.floor(w.position/2))).then(src=>{if(active)setStill({id:w.id,src})}).catch(()=>{})
    return ()=>{active=false}
  },[w.id,w.fileRevision])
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
  const label = (id: string) => partOf(ids.get(id)!).label || ids.get(id)?.title
  const available = !!w.path
  const Icon = iconOf(w.kind)
  const pct = progress(w)
  return (
    <>

      <section data-work-id={w.id} className="ep-hero">
        {backdrop && <img className="ep-scene" alt="" src={backdrop}/>}
        <div className="ep-top">
          <button className="icon" aria-label="Voltar" onClick={back}><ArrowLeft/></button>
          <button className="icon" aria-label="Opções da obra" onClick={menu}><Ellipsis/></button>
        </div>
        <div className="ep-lead">
          <div className="ep-poster"><Artwork work={w}/></div>
          <div className="ep-info">
            <div className="ep-eyebrow"><Icon/>{[mediaLabel(w),binding.season?'Temporada '+binding.season:'',w.personal?.favorite?'Favorita':''].filter(Boolean).join('  ·  ')}</div>
            <h1 lang="ja">{binding.video?binding.name:grouped?adaptation?.title||titleOf(w):titleOf(w)}</h1>
            <div className="stream-meta" ref={facts}/>
            <div className="ep-facts">{[binding.part?'第'+binding.part+(binding.video||binding.chapter?'話':w.kind==='Escuta'?'章':'巻'):'',binding.absolute?'Nº '+binding.absolute:'',w.progress||w.status].filter(Boolean).join('  ·  ')}</div>
            <div className="ep-actions">
              {available ? <button className="ep-resume" onClick={()=>start(w)}><Play fill="currentColor"/>{w.fileOnline===0?'Reconectar':w.position?'Continuar':binding.video?'Assistir':'Abrir obra'}</button>
              : <button className="ep-resume" onClick={()=>log()}><PenLine/>Registrar progresso</button>}
              {(binding.video||w.kind==='Mangá') && <button className="ep-manage" onClick={()=>download()}><Download/>Downloads</button>}
              <button className="ep-manage work-expand" onClick={()=>expand(!expanded)} aria-expanded={expanded}><PanelsTopLeft/>Explorar obra<ChevronDown/></button>
            </div>
          </div>
        </div>
      </section>
      {expanded && <section className="work-tools" aria-label="Explorar obra">
        <nav className="work-shortcuts">
          {sections.map(({title,hint,Icon})=><button key={title} aria-label={title} aria-pressed={page===title} onClick={()=>set(title)}>
            <Icon/><span><b>{title}</b><small>{hint}</small></span><ChevronRight/>
          </button>)}
        </nav>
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
        <h2><section.Icon/>{page}</h2>
        {grouped && ['Cartões', 'Histórico'].includes(page) && (
          <select aria-label="Parte da obra" value={part} onChange={(e) => scope(e.target.value)}>
            <option value="">Obra completa</option>
            {group.items.map((x) => (
              <option key={x.id} value={x.id}>
                {partOf(x).label} · {x.title}
              </option>
            ))}
          </select>
        )}
      </div>}
      {page==='Capítulos do episódio' && <ChapterActions key={w.id} work={w} db={db} items={group?.items || [w]}/>}
      {page === 'Créditos e edições' && dossier('credits')}
      {page === 'Arquivos e fontes' && dossier('sources')}
      {page === 'Vocabulário' && <WorkCoverage key={w.id} db={db} w={w}/>}
      {page===parts && (binding.key||binding.video||w.kind==='Mangá') && parts!=='Livro e áudio' && w.kind!=='Escuta' ? dossier('parts') : page === parts && (
        <PartCards
          key={w.id}
          items={group?.items || [w]}
          work={w}
          stage={stage}
          choose={(item) => go('Biblioteca', 'id:' + item.id)}
        />
      )}
      {page === 'Sobre a obra' && (
        <>
          {dossier('overview')}
          <div className="study-links">
            <button className="panel" onClick={() => log()}>
              <Target />
              <div className="grow">
                <b>
                  {pct ? pct + '% · ' : ''}
                  {unitOf(w)}
                </b>
                <small>{w.rating ? 'Nota ' + w.rating + '/10' : 'Atualizar progresso'}</small>
              </div>
            </button>
            <button className="panel" onClick={() => set('Histórico')}>
              <Clock3 />
              <div>
                <b>{time(seen(sessions))}</b>
                <small>Tempo de imersão</small>
              </div>
            </button>
            <button className="panel" onClick={() => set('Cartões')}>
              <Layers3 />
              <div>
                <b>{cards.length} cartões</b>
                <small>
                  {
                    cards.filter((id) => byCard.has(id) && mastery(byCard.get(id)!) === 'Dominado')
                      .length
                  }{' '}
                  dominados
                </small>
              </div>
            </button>
          </div>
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
        <div className="panel list">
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
        <div className="panel">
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
