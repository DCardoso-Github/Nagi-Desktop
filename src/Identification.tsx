import {ScanSearch as CatalogIcon, ShieldCheck as LocalIcon} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { applicableParts, credits } from './importIdentity'
import { call, url, base, ext, notifyError, type Work } from './core'
import {
  type Candidate,
  type Tags,
  type Identity,
  identifyName,
  libraryTitle,
  partCounter,
  localInfo,
  matchTitle,
} from './identity'
import { decision, identityFor } from './partPlan'
import { books, meta, providers } from './Catalog'
import { Modal, type Services } from './ui'
import { ExternalLink, BookSearch, Check, CircleCheck, Search } from 'lucide-react'
import './design/identity.css'

const identify = <T,>(w: Work, op: string, p: object = {}) =>
  call<T>('identify', { work: w.id, op, ...p })
export const online = (api: Services) =>
  !api.db.settings.some((s) => s.key === 'identifyOnline' && s.value === 'no')
async function readLocal(w: Work) {
  if (w.linkedBook === w.id && w.kind === 'Escuta')
    return { title: w.title, kind: w.kind, origin: 'Audiobook' }
  const tags = await identify<Tags>(w, 'probe')
  if (ext(w.path) === 'epub') {
    const { unzipSync, strFromU8 } = await import('fflate')
    const res = await fetch(url(w.path))
    if (res.ok) {
      const archive = unzipSync(new Uint8Array(await res.arrayBuffer()), {
        filter: (f) => /\.opf$/i.test(f.name) && f.originalSize < 2_000_000,
      })
      const opf = Object.values(archive)[0]
      if (opf) {
        const xml = new DOMParser().parseFromString(strFromU8(opf), 'application/xml')
        for (const key of ['title', 'creator', 'date'] as const)
          tags[key] = xml.getElementsByTagNameNS('*', key)[0]?.textContent?.trim()
      }
    }
  }
  return identifyName(w, tags)
}

function reviewedIdentity(w:Work, detected?:Identity) {
  const plan=decision(w)
  return plan ? {...identityFor(plan,w.kind),author:detected?.author,year:detected?.year} : detected
}

const catalogs = (kind: string) =>
  ['Vídeo','Anime','Série','Filme'].includes(kind)
    ? ['Anime', 'MAL Anime', 'TMDB', 'Jiten', 'TVmaze']
    : kind === 'Mangá'
      ? ['MAL Mangá', 'Mangá', 'Jiten']
      : ['MAL Mangá', 'Mangá', 'Jiten', 'Livros']
async function lookUp(w: Work, local: Identity) {
  const providers = catalogs(w.kind)
  let suggestions: Candidate[] = []
  let ok = false
  for (const provider of providers) {
    try {
      const data = await identify<Candidate[] | { xml: string }>(w, 'search', {
        provider,
        query: local.title,
      })
      const list = Array.isArray(data) ? data : books(data.xml)
      ok = true
      const { selected, choices } = matchTitle(local, list)
      if (selected) return { result: selected, state: 'matched', suggestions: choices }
      suggestions.push(
        ...choices.filter(
          (x) => !suggestions.some((y) => x.key === y.key || (x.mal && x.mal === y.mal)),
        ),
      )
      // Let another source resolve ambiguous editions.
    } catch {
      continue
    }
  }
  return {
    suggestions: suggestions.slice(0, 8),
    state: suggestions.length ? 'ambiguous' : ok ? 'unmatched' : 'offline',
  }
}
export function useIdentifications(api: Services) {
  const current = useRef(api)
  current.current = api
  useEffect(() => {
    const failed = new Set<string>()
    let stop = false,
      timer: number
    const next = async () => {
      const { db } = current.current
      const active = online(current.current)
      const candidates = db.works.filter(
        (w) => !w.importBatch && w.path && (!w.linkedBook || w.id === w.linkedBook) && !w.metadata && !failed.has(w.id),
      )
      const w =
        candidates.find((w) => !w.identity) ||
        candidates.find((w) => active && w.identification === 'local')
      let wait = 2200
      if (w)
        try {
          const detected = await readLocal(w).catch(() => localInfo(w) || identifyName(w))
          const local = reviewedIdentity(w,detected) || detected
          if (stop) return
          const canSearch = active && local.title.length <= 100 && /[\p{L}]/u.test(local.title)
          const info = canSearch
            ? await lookUp(w, local)
            : { state: active ? 'unmatched' : 'local', suggestions: [] }
          if (stop) return
          if (
            await identify(w, 'save', {
              local,
              expectedState:w.identification??null,expectedKey:w.identityKey??'',
              ...info,
              copyTitle: libraryTitle(local, 'result' in info ? info.result : undefined),
            })
          )
            await current.current.refresh()
          wait = canSearch ? 2400 : 160
        } catch {
          failed.add(w.id)
        }
      if (!stop) timer = window.setTimeout(next, wait)
    }
    timer = window.setTimeout(next, 600)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [])
}
export function IdentitySettings({ api }: { api: Services }) {
  const enabled = online(api)
  const [busy, set] = useState(false)
  async function toggle() {
    set(true)
    try {
      await call('setting', { key: 'identifyOnline', value: enabled ? 'no' : 'yes' })
      await api.refresh()
    } catch (e) {
      api.msg(notifyError(e))
    } finally {
      set(false)
    }
  }
  return (
    <section className="panel stack n-sources">
      <h2><CatalogIcon/> Identificação de obras</h2>
      <label className="line"><span><b>Identificar obras online</b>
        <small>Busque títulos, capas e informações da série ao importar ou identificar uma obra.</small></span>
        <input type="checkbox" role="switch" checked={enabled} disabled={busy} onChange={toggle}/>
      </label>
      <h3>Fontes de metadados</h3>
      <div className="metadata-list">{[
        ['AniList','Anime, mangá e light novel','A'],
        ['MyAnimeList','Anime e mangá via Jikan','M'],
        ['Jiten','Obras em japonês','字'],
        ['NDL','Biblioteca Nacional do Japão','本'],
        ['TVmaze','Séries por título ou ID do IMDb · Sem cadastro','TV'],
      ].map(([name,note,mark])=><div key={name}><i aria-hidden>{mark}</i><span><b>{name}</b><small>{note}</small></span></div>)}</div>
      <TmdbSettings/>
      <small><LocalIcon/> A consulta é feita nos catálogos online. Os arquivos das obras ficam neste dispositivo.</small>
    </section>
  )
}
type TokenStatus = {saved:boolean; configured:boolean}
function TmdbSettings() {
  const [status,update]=useState<TokenStatus>()
  const [token,write]=useState('')
  const [busy,lock]=useState(false)
  const [message,say]=useState('')
  useEffect(()=>{
    let alive=true
    call<TokenStatus>('tmdb',{op:'status'}).then(s=>{if(alive)update(s)})
      .catch(e=>{if(alive)say(notifyError(e))})
    return ()=>{alive=false}
  },[])
  async function run(op:'open'|'save'|'remove') {
    if(busy)return
    lock(true)
    say('')
    try{
      const result=await call<TokenStatus>('tmdb',{op,...(op==='save'?{token:token.trim()}:{})})
      update(result)
      if(op!=='open'){
        write('')
        say(op==='save'?'Acesso verificado. O TMDB já está disponível.':'Token local removido.')
      }
    }catch(e){say(notifyError(e))}
    finally{lock(false)}
  }
  return <div className="tmdb-settings">
    <div className="line">
      <b>TMDB</b>
      <small className="tag">{!status?'Verificando…':status.configured?(status.saved?'Conectado':'Configurado pelo Windows'):status.saved?'Revise o token':'Opcional'}</small>
      <button type="button" className="textbtn" disabled={busy} onClick={()=>run('open')}>Obter token <ExternalLink/></button>
    </div>
    <p>Busque filmes e séries por título ou pelo código do IMDb. Copie o <b>API Read Access Token</b> da sua conta TMDB.</p>
    <form onSubmit={e=>{e.preventDefault();if(token.trim())run('save')}}>
      <input type="password" autoComplete="off" aria-label="Token de leitura do TMDB" disabled={busy}
        maxLength={8192} spellCheck={false} value={token} placeholder={status?.saved?'Cole outro token para substituir':'Cole o token de leitura'} onChange={e=>write(e.target.value)}/>
      <button className="primary" disabled={busy||!token.trim()}><LocalIcon/>{busy?'Aguarde…':'Validar e salvar'}</button>
      {status?.saved && <button type="button" className="secondary" disabled={busy} onClick={()=>run('remove')}>Remover token</button>}
    </form>
    {message && <small role="status">{message}</small>}
    <small>Protegido pela sua conta do Windows e salvo somente neste computador.</small>
  </div>
}

export function identityLabel(w: Work) {
  const i = reviewedIdentity(w,localInfo(w) || undefined)
  if (!i) return ''
  const name = meta(w).title || i.title
  return [name !== w.title ? name : null, i.author, partCounter(i), !w.metadata ? i.year : null]
    .filter(Boolean)
    .join(' · ')
}
export function IdentityButton({api,w,labeled=false}:{api:Services;w:Work;labeled?:boolean}) {
  const [show, set] = useState(false)
  const target = w.linkedBook && api.db.works.find(x => x.id===w.linkedBook) || w
  const label = target.metadata ? 'Atualizar metadados' : 'Identificar obra'
  return <>
    <button className={labeled?'secondary':'icon'} title={label} aria-label={label} onClick={()=>set(true)}>
      <BookSearch/>{labeled && label}
    </button>
    {show && <IdentityDialog key={target.id} api={api} w={target} close={()=>set(false)}/>}
  </>
}

const downloads = new Map<string, Promise<string>>()
function Poster({item}:{item:Candidate}) {
  const [src, set] = useState('')
  const cover = item.cover
  useEffect(()=>{
    set('')
    if(!cover) return
    let current = true
    let promise = downloads.get(cover)
    if(!promise) {
      promise = call<string>('catalogCover',{cover})
      downloads.set(cover, promise)
      void promise.finally(()=>downloads.delete(cover)).catch(()=>{})
    }
    promise.then(path=>{if(current)set(path)}).catch(()=>{})
    return ()=>{current=false}
  },[cover])
  return <span className="id-poster">{src?<img src={src} alt="" onError={()=>set('')}/>:<BookSearch/>}</span>
}

type Lookup = { choices: Candidate[]; selected?: Candidate }
export async function searchCatalog(local: Identity, only?: string): Promise<Lookup> {
  const sources = only ? [only] : /^(?:https:\/\/(?:www\.)?imdb\.com\/title\/)?tt\d{7,10}(?:[/?#]|$)/.test(local.title)
    ? ['TMDB','TVmaze'] : catalogs(local.kind)
  const suggestions: Candidate[] = []
  let success = false
  for (const provider of sources) {
    try {
      const data = await call<Candidate[] | { xml: string }>('explore', { provider, query: local.title })
      const list = Array.isArray(data) ? data : books(data.xml)
      success = true
      for(const item of list){
        if(!item.title && !item.alt)continue
        const old = suggestions.find(x=>x.key===item.key || (x.kind===item.kind && !!x.mal && x.mal===item.mal))
        if(!old) suggestions.push(item)
        else if(!old.cover && item.cover) old.cover=item.cover
      }
      const match=matchTitle(local,suggestions)
      if(match.selected || only) return match
    } catch(e) { if(only)throw e }
  }
  if(!success) throw Error('Os catálogos não responderam. Confira a conexão e tente novamente.')
  return matchTitle(local,suggestions)
}

type PickerProps = {
  local:Identity; enabled:boolean; disabled?:boolean; selected?:Candidate; existing?:string
  change:(item:Candidate|undefined, choices:Candidate[], title:string)=>void
}
export function CatalogPicker({local, enabled, disabled, selected, existing, change}:PickerProps){
  const [query,search]=useState(local.title.slice(0,100))
  const [source,pick]=useState('')
  const [revision,retry]=useState(0)
  const [matches,results]=useState<Lookup>({choices:[]})
  const [busy,wait]=useState(enabled)
  const [error,fail]=useState('')
  const title=query.trim()
  const reset=()=>{change(undefined,[],title);results({choices:[]});fail('')}
  useEffect(()=>{
    if(!enabled||!title){wait(false);return}
    let active=true
    wait(true)
    const task=window.setTimeout(()=>{
      searchCatalog({...local,title},source).then(r=>{if(active)results(r)})
        .catch(e=>{if(active)fail(notifyError(e))})
        .finally(()=>{if(active)wait(false)})
    },revision ? 100 : 380)
    return ()=>{active=false;clearTimeout(task)}
  },[enabled,source,query,revision,local.kind])
  if(!enabled) return <p className="hint">Ative a consulta a catálogos em Ajustes → Identificação para pesquisar.</p>
  const refresh=()=>{reset();retry(n=>n+1)}
  return <div className="id-picker">
    <div className="id-search">
      <label><Search/><input value={query} maxLength={100} disabled={disabled}
        aria-label="Título para identificação" placeholder={['TMDB','TVmaze'].includes(source)?'Título ou ID do IMDb':'Pesquisar título'}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();refresh()}}}
        onChange={e=>{search(e.target.value);reset()}}/></label>
      <select aria-label="Catálogo" value={source} disabled={disabled} onChange={e=>{pick(e.target.value);reset()}}>
        <option value="">Todos os catálogos</option>
        {catalogs(local.kind).map(id=><option key={id} value={id}>{providers[id]}</option>)}
      </select>
      <button className="secondary" disabled={disabled||!title} onClick={refresh}>Buscar</button>
    </div>
    {busy || error || !matches.choices.length ?
      <div role="status" className="id-empty"><BookSearch/>{busy?'Consultando catálogos…':error||(!title?'Informe o nome da obra.':'Nenhum título compatível. Tente outra grafia ou fonte.')}</div> :
      <div className="id-results" role="group" aria-label="Resultados do catálogo">
        {matches.choices.map(item=>{
          const active=selected?.key===item.key
          const titleText=item.title||item.alt
          const other=[item.alt,item.english].find(x=>x&&x!==titleText)
          return <button key={item.key} aria-pressed={active} disabled={disabled} className="id-candidate"
            onClick={()=>change(item,matches.choices,title)}>
            <Poster item={item}/>
            <span className="id-description">
              <small>{existing===item.key?'Ficha atual':matches.selected===item?'Sugestão':item.kind}</small>
              <b lang="ja">{titleText}</b>{other&&<span>{other}</span>}
              <span>{[item.year,item.format||item.kind,item.total && (item.total + (item.kind==='Anime'?' ep.':' vol.'))].filter(Boolean).join(' · ')}</span>
              {credits(item)&&<span>{credits(item)}</span>}
              <em>{item.provider}</em>
            </span>
            {active && <CircleCheck className="id-tick"/>}
          </button>
        })}
      </div>}
  </div>
}

export function IdentityDialog({api,w,close,parts,remaining,next}:{
  api:Services; w:Work;close:()=>void; parts?:Work[]; remaining?:number; next?:()=>void
}){
  const local=reviewedIdentity(w,localInfo(w)) || identifyName({...w,path:w.path||w.title})
  const siblings=parts??applicableParts(api.db.works,w)
  const [spread,include]=useState(true)
  const [choice,select]=useState<Candidate>()
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [expected]=useState({expectedState:w.identification??null,expectedKey:w.identityKey??''})
  const targets=spread?siblings:[]
  const count=targets.length+1
  const label=w.metadata?'Atualizar metadados':'Identificar obra'
  const titleFor=(item:Work,info:Identity)=>libraryTitle(info,choice,decision(item)?.customTitle?item.title:'')
  async function save(){
    if(!choice||busy)return
    wait(true); fail('')
    try{
      const apply=targets.map(item=>{
        const info=reviewedIdentity(item,localInfo(item))||identifyName(item)
        return {work:item.id,previous:item.partPlan,local:info,copyTitle:titleFor(item,info)}
      })
      const saved=await identify(w,'save',{...expected,state:'manual',local,apply,
        copyTitle:titleFor(w,local),result:choice,suggestions:[choice]})
      if(saved===false)throw Error('A identificação mudou. Abra a ficha novamente.')
      await api.refresh()
      api.msg('Metadados atualizados · '+(choice.title||choice.alt))
      if(next)next();else close()
    }catch(e){fail(notifyError(e))}finally{wait(false)}
  }
  return <Modal wide title={label} close={()=>{if(!busy)close()}} heading={<span className="dialog-name"><BookSearch/>{label}</span>}>
    <section className="id-review">
      <div className="id-context"><div><b>{local.title}</b><small>{[local.kind,local.season?'Temporada '+local.season:'',w.edition].filter(Boolean).join(' · ')}</small></div>
        {remaining&&<span className="tag">{remaining===1?'Última obra':remaining+' obras pendentes'}</span>}
      </div>
      <CatalogPicker local={local} enabled={online(api)} disabled={busy} existing={meta(w).key} selected={choice}
        change={item=>{select(item);fail('')}}/>
      {!!siblings.length && <label className="id-spread">
        <input type="checkbox" checked={spread} disabled={busy} onChange={e=>include(e.target.checked)}/>
        Usar esta ficha nas {siblings.length+1} partes compatíveis do lote
      </label>}
      {error&&<p role="alert" className="error">{error}</p>}
    </section>
    <footer>
      <button className="textbtn" disabled={busy} onClick={next||close}>{next?'Identificar depois':'Cancelar'}</button>
      <button className="primary" disabled={!choice||busy} onClick={save}><Check/>{busy?'Aplicando…':count>1?'Confirmar em '+count+' partes':'Confirmar identificação'}</button>
    </footer>
  </Modal>
}
export type Preview = {
  local: Identity; result?: Candidate; state:'manual'|'ignored'; suggestions: Candidate[]
}
export function CatalogPreview({path,kind,choose}:{path:string;kind:string;choose:(entry:Preview|undefined)=>void}){
  const local=identifyName({path,kind,title:base(path)})
  const [selected,select]=useState<Candidate>()
  return <CatalogPicker local={local} enabled selected={selected} change={(result,suggestions,title)=>{
    select(result)
    choose(result?{local:{...local,title},state:'manual',result,suggestions}:undefined)
  }}/>
}
