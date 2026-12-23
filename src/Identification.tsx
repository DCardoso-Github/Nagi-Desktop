import { useEffect, useRef, useState } from 'react'
import { applicableParts, credits, importMatch } from './importIdentity'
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
import { BookSearch } from 'lucide-react'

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
  kind === 'Vídeo'
    ? ['Anime', 'MAL Anime', 'TMDB', 'Jiten']
    : kind === 'Mangá'
      ? ['MAL Mangá', 'Mangá', 'Jiten']
      : ['MAL Mangá', 'Mangá', 'Jiten', 'Livros']
async function lookUp(w: Work, local: Identity) {
  const providers = catalogs(w.kind)
  let suggestions: Candidate[] = []
  const combined:Candidate[]=[]
  let ok = false
  for (const provider of providers) {
    try {
      const data = await identify<Candidate[] | { xml: string }>(w, 'search', {
        provider,
        query: local.title,
      })
      const list = Array.isArray(data) ? data : books(data.xml)
      ok = true
      if(w.importBatch){
        combined.push(...list)
        if(combined.length && (provider==='MAL Anime'||provider==='Mangá'))break
        continue
      }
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
  if(w.importBatch&&ok){
    const match=importMatch(local,base(w.originalPath||w.path),combined)
    return {result:match.selected, suggestions:match.choices, evidence:match.evidence,
      state:match.selected?'matched':match.choices.length?'ambiguous':'unmatched'}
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
        (w) => w.path && (!w.linkedBook || w.id === w.linkedBook) && !w.metadata && !failed.has(w.id),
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
              local:{...local,evidence:'evidence' in info ? info.evidence:undefined},
              expectedState:w.identification??null,expectedKey:meta(w).key??'',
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
    <div className="line filters">
      <label className="line">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={toggle} /> Identificar obras
        online
      </label>
      <small className="grow">
        Consulta títulos no AniList, MyAnimeList via Jikan, TMDB, Jiten e NDL. O áudio e os livros ficam
        neste dispositivo. O TMDB requer a variável TMDB_READ_TOKEN no Windows.
      </small>
    </div>
  )
}
export function identityLabel(w: Work) {
  const i = reviewedIdentity(w,localInfo(w) || undefined)
  if (!i) return ''
  const name = meta(w).title || i.title
  return [name !== w.title ? name : null, i.author, partCounter(i), !w.metadata ? i.year : null]
    .filter(Boolean)
    .join(' · ')
}
export function IdentityButton({ api, w }: { api: Services; w: Work }) {
  const [show, set] = useState(false)
  const [candidate,choose]=useState<Candidate>()
  const [spread,include]=useState(false)
  const others=show?applicableParts(api.db.works,w):[]
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const local = reviewedIdentity(w,localInfo(w) || undefined)
  const [query, search] = useState(local?.title || w.title)
  const [provider, setProvider] = useState('')
  const [manual, setManual] = useState<Candidate[]>()
  if (!local || (w.linkedBook && w.id !== w.linkedBook)) return null
  const copyTitle = libraryTitle(local, meta(w))
  async function renameCopy() {
    wait(true)
    try {
      await identify(w, 'rename', { copyTitle })
      await api.refresh()
      set(false)
    } catch (e) {
      fail(notifyError(e))
    } finally {
      wait(false)
    }
  }
  const choices: Candidate[] = manual ?? (JSON.parse(w.suggestions || '[]') || [])
  const state = w.identification
  const description: Record<string, string> = {
    local: 'Identificação local',
    matched: 'Correspondência automática',
    manual: 'Selecionada por você',
    offline: 'Catálogos indisponíveis',
    ignored: 'Mantida a ficha local',
    unmatched: 'Sem correspondência segura',
    ambiguous: 'Confira as opções',
  }
  async function save(result?: Candidate, retry = false) {
    wait(true)
    try {
      const info = retry
        ? await lookUp(w, local!)
        : { state: result ? 'manual' : 'ignored', result, suggestions: choices }
      const evidence=retry?('evidence' in info?info.evidence:undefined):result?'Escolha manual':'Ficha local'
      const apply=result&&spread?others.map(item=>({work:item.id,previous:item.partPlan,
        local:{...(reviewedIdentity(item,localInfo(item))||identifyName(item)),evidence}})):[]
      const saved=await identify(w, 'save', { ...info, local:{...local,evidence}, retry,apply:apply?.map(row=>({...row,copyTitle:libraryTitle(row.local,info.result)})),
        expectedState:w.identification??null,expectedKey:meta(w).key??'', copyTitle: libraryTitle(local!, info.result) })
      if(saved===false)throw Error('A identificação mudou durante a consulta. Reabra a ficha.')
      await api.refresh()
      set(false)
    } catch (e) {
      fail(notifyError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button
        className="textbtn"
        aria-label={'Identificação de ' + w.title}
        title="Conferir metadados"
        onClick={() => {choose(undefined);include(false);set(true)}}
      >
        <BookSearch />
        {state === 'ambiguous' || state === 'unmatched' ? 'Conferir' : ''}
      </button>
      {show && (
        <Modal wide title="Identificação da obra" close={() => !busy && set(false)}>
          <div className="stack">
            <b>{local.title}</b>
            <small>
              {[local.origin, identityLabel(w), description[state || 'local']]
                .filter(Boolean)
                .join(' · ')}
            </small>
            {localInfo(w)?.evidence&&<small>{localInfo(w)?.evidence}</small>}
            <small style={{ overflowWrap: 'anywhere' }}>{w.path}</small>
            {/[\\/]Biblioteca[\\/]/i.test(w.path) && w.title !== copyTitle && (
              <button className="secondary" disabled={busy} onClick={renameCopy}>
                Renomear cópia para {copyTitle}
              </button>
            )}
            <label>
              Catálogo
              <select
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value)
                  setManual(undefined)
                  fail('')
                }}
              >
                <option value="">Automático</option>
                {catalogs(w.kind).map((k) => (
                  <option key={k} value={k}>
                    {providers[k]}
                  </option>
                ))}
              </select>
            </label>
            <div className="line">
              <input
                aria-label="Corrigir título para pesquisa"
                value={query}
                onChange={(e) => search(e.target.value)}
                maxLength={100}
              />
              <button
                className="secondary"
                disabled={busy || !query.trim() || !online(api)}
                onClick={async () => {
                  wait(true)
                  fail('')
                  try {
                    const results = await searchCatalog({ ...local, title: query.trim() }, provider)
                    choose(undefined)
                    setManual(results.choices)
                    if (!results.choices.length)
                      fail('Sem resultados. Experimente o título original ou outra grafia.')
                  } catch (e) {
                    fail(notifyError(e))
                  } finally {
                    wait(false)
                  }
                }}
              >
                Buscar
              </button>
            </div>
            {!online(api)&&<small>Para buscar novos resultados, ative os catálogos em Ajustes → Identificação.</small>}
            <div className="int-candidates">{choices.map((item) => (
              <button className="secondary" aria-pressed={candidate?.key===item.key} disabled={busy} key={item.key}
                onClick={()=>choose(item)}>
                {online(api)&&item.cover&&<img src={item.cover} referrerPolicy="no-referrer" loading="lazy" alt=""/>}
                <span><b>{item.title||item.alt}</b><small>{[item.kind,item.format,item.year].filter(Boolean).join(' · ')}</small>
                {credits(item)&&<small>{credits(item)}</small>}
                <small>{meta(w).key===item.key?'✓ ':''}{item.provider} · {item.key}</small></span>
              </button>
            ))}</div>
            {candidate&&<div className="int-hint">
              <b>Vincular a {candidate.title||candidate.alt}</b>
              {!!others.length&&<label className="line"><input type="checkbox" checked={spread}
                onChange={e=>include(e.target.checked)}/>Aplicar também a outras partes deste lote ({others.length})</label>}
              {spread&&others.map(item=><small key={item.id}>{item.title} · {base(item.originalPath||item.path)}</small>)}
              <button className="primary" disabled={busy} onClick={()=>save(candidate)}>
                Confirmar identificação{spread?' · '+(1+others.length):''}
              </button>
            </div>}
            <div className="line filters">
              {online(api) && (
                <button className="secondary" disabled={busy} onClick={() => save(undefined, true)}>
                  Pesquisar novamente
                </button>
              )}
              <button className="textbtn" disabled={busy} onClick={() => save()}>
                Manter só dados locais
              </button>
            </div>
            <small>
              Uma escolha manual fica protegida contra novas identificações automáticas. Busca pelo
              título nos catálogos disponíveis.
            </small>
            {error && <small className="error">{error}</small>}
          </div>
        </Modal>
      )}
    </>
  )
}
export type Preview = {
  local: Identity
  result?: Candidate
  state: 'manual' | 'matched' | 'ignored' | 'ambiguous' | 'unmatched'
  suggestions: Candidate[]
}
export async function searchCatalog(local: Identity, only?: string) {
  const sources = only ? [only] : catalogs(local.kind)
  const suggestions: Candidate[] = []
  let success = false
  for (const provider of sources) {
    try {
      const data = await call<Candidate[] | { xml: string }>('explore', { provider, query: local.title })
      const { selected, choices } = matchTitle(local, Array.isArray(data) ? data : books(data.xml))
      success = true
      if (selected)
        return {
          selected,
          choices: choices.some((c) => c.key === selected.key) ? choices : [selected, ...choices],
        }
      suggestions.push(
        ...choices.filter(
          (x) => !suggestions.some((y) => x.key === y.key || (x.mal && x.mal === y.mal)),
        ),
      )
      if (suggestions.length >= 9) break
    } catch (e) {
      if (only) throw e
      continue
    }
  }
  if (!success) throw Error('Catálogos indisponíveis. A obra pode ser adicionada com dados locais.')
  return { choices: suggestions.slice(0, 9), selected: undefined }
}
export function CatalogPreview({
  path,
  kind,
  choose,
}: {
  path: string
  kind: string
  choose: (entry: Preview | undefined) => void
}) {
  const local = identifyName({ path, kind, title: path.split(/[\\/]/).pop() || '' })
  const [provider, setProvider] = useState('')
  const [query, change] = useState(local.title.slice(0, 100)),
    [busy, set] = useState(true),
    [info, update] = useState<Preview>(),
    [err, fail] = useState('')
  useEffect(() => {
    let active = true
    choose(undefined)
    update(undefined)
    fail('')
    set(true)
    if (!query.trim()) {
      set(false)
      return
    }
    const timer = window.setTimeout(() => {
      const identity = { ...local, title: query.trim() }
      searchCatalog(identity, provider)
        .then(({ selected, choices }) => {
          if (!active) return
          const item: Preview = {
            local: identity,
            state: selected ? 'matched' : choices.length ? 'ambiguous' : 'unmatched',
            result: selected,
            suggestions: choices,
          }
          update(item)
          choose(item)
        })
        .catch((e) => {
          if (active) fail(notifyError(e))
        })
        .finally(() => {
          if (active) set(false)
        })
    }, 700)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query, path, kind, choose, provider])
  return (
    <div className="catalog-preview stack">
      <label>
        Catálogo · {kind}
        <select value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="">Automático</option>
          {catalogs(kind).map((id) => <option key={id} value={id}>{providers[id]}</option>)}
        </select>
      </label>
      <label>
        Título para identificação
        <input maxLength={100} value={query} onChange={(e) => change(e.target.value)} />
      </label>
      <small>
        {busy
          ? 'Consultando catálogos…'
          : err ||
            (info?.state === 'matched'
              ? 'Correspondência automática'
              : info?.suggestions.length
                ? 'Confira a edição ou escolha outra obra'
                : 'Sem correspondência. Corrija o título ou mantenha os dados locais.')}
      </small>
      {!!info?.suggestions.length && (
        <select
          aria-label="Identificação da obra"
          value={info.result?.key || ''}
          onChange={(e) => {
            const result = info.suggestions.find((x) => x.key === e.target.value)
            const selected: Preview = { ...info, result, state: result ? 'manual' : 'ignored' }
            update(selected)
            choose(selected)
          }}
        >
          <option value="">Manter só dados locais</option>
          {info.suggestions.map((x) => (
            <option key={x.key} value={x.key}>
              {[x.title || x.alt, x.kind, x.format, x.year, x.provider, x.mal ? 'MAL ' + x.mal : '']
                .filter(Boolean)
                .join(' · ')}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}
