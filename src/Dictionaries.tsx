import { Pages } from './StageControls'
import { useState, useEffect } from 'react'
import { ChevronUp, ChevronDown, ChevronsUp, Trash2, LoaderCircle, Search, BookOpenCheck } from 'lucide-react'
import { Modal, type Services } from './ui'
import { type Data, call, num, notifyError } from './core'
import { contour, readings, type MetaItem } from './pitch'
import './dictionary.css'

export function Pitch({ reading, n, source }: { reading: string; n: number; source: string[] }) {
  const data = contour(reading, n)
  if (!data) return null
  const hint =
    source.join(' · ') + ' · ' + data.type + (n === 0 ? ' · Sem queda' : ' · Queda após a mora ' + n)
  return (
    <span className="pitch" tabIndex={0} title={hint} aria-label={hint}>
      <span className="moras" lang="ja">
        {data.points.map(({ s, high }, i) => (
          <span
            key={i}
            className={
              (high ? 'high' : 'low') +
              (i && high !== data.points[i - 1].high ? ' bend' : '') +
              (i === data.points.length - 1 ? ' particle' : '')
            }
          >
            {s}
          </span>
        ))}
      </span>
      <b>[{n}]</b>
    </span>
  )
}
export function Frequency({
  term,
  reading,
  compact = false,
  mode = 'all',
}: {
  term: string
  reading: string
  compact?: boolean
  mode?: 'pitch' | 'freq' | 'all'
}) {
  const [rows, set] = useState<MetaItem[]>([])
  useEffect(() => {
    let live = true
    set([])
    call<MetaItem[]>('frequencies', { term, reading })
      .then((r) => {
        if (live) set(r)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [term, reading])
  const { frequencies, accents, records } = readings(rows, reading)
  if (mode !== 'pitch' && term === reading && /[\p{Script=Han}]/u.test(term))
    for (const r of records.filter((x) => x.kanji))
      frequencies.push([r.label, [...r.specific, ...r.general].join(' · ')])
  if ((mode === 'freq' || !accents.length) && (mode === 'pitch' || !frequencies.length)) return null
  return (
    <div className={'phonetics' + (compact ? ' compact' : '')}>
      {mode !== 'freq' && accents.length > 0 && (
        <div className="accentline">
          {accents.map(([n, src]) => (
            <Pitch key={n} n={n} reading={reading} source={src} />
          ))}
        </div>
      )}
      {mode !== 'pitch' && frequencies.length > 0 && (
        <div className="freq">
          {frequencies.map(([k, v]) => (
            <small key={k}>
              {k} <b>{v}</b>
            </small>
          ))}
        </div>
      )}
    </div>
  )
}
type Packs = Data['packages']
export function DictionarySettings({ api, pending }: { api: Services; pending: boolean }) {
  const [query,filter]=useState('')
  const [page,turn]=useState(0)
  const original = api.db.packages
  const [busy, wait] = useState(false),
    [items, change] = useState(original)
  useEffect(() => change(original), [original])
  const clean=(s:string)=>s.normalize('NFKC').trim().toLowerCase()
  const [filterState,setFilterState]=useState('Todos')
  const enabled=items.filter(p=>p.enabled)
  const accepts=(p:Packs[number])=>clean(p.title+' '+p.revision).includes(clean(query))
    && (filterState==='Todos'||!!p.enabled===(filterState==='Ativos'))
  const matches=items.map((p,i)=>({p,i})).filter(({p})=>accepts(p))
  const start=Math.min(page,Math.max(0,Math.ceil(matches.length/6)-1))*6
  const locked = pending || busy
  const [removing, confirmRemove] = useState<Packs[number]>()
  const removed = api.db.removedPackages ?? []
  async function remove(title:string, revision?:string) {
    if (locked) return
    wait(true)
    try {
      const result = await call<{pending?:boolean}>('removeDictionary',{title,revision,restore:revision===undefined})
      confirmRemove(undefined)
      await api.refresh()
      api.msg(revision===undefined ? 'Download liberado na próxima sincronização.' :
        result?.pending ? 'Dicionário excluído. Um arquivo de índice em uso permaneceu no disco.' : 'Dicionário excluído deste computador.')
    } catch(e) {
      api.msg(notifyError(e))
    } finally { wait(false) }
  }
  async function commit(list: Packs, reset = false) {
    if (locked) return
    wait(true)
    change(list)
    try {
      await call('dictionaryPrefs', {
        reset,
        items: list.map(({ title, enabled }) => ({ title, enabled })),
      })
      await api.refresh()
    } catch (e) {
      change(original)
      api.msg(notifyError(e))
    } finally {
      wait(false)
    }
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return
    const a = [...items]
    const [x] = a.splice(from, 1)
    a.splice(to, 0, x)
    turn(Math.floor(a.slice(0,to).filter(accepts).length/6))
    commit(a)
  }
  if (!items.length && !removed.length) return <p>Importe os seus dicionários Yomitan v3 para começar.</p>
  return (
    <>
      <header className="lex-header">
        <div>
          <h2>Ordem de consulta</h2>
          <small role="status">{busy && <LoaderCircle className="spin" />} {num(enabled.reduce((sum,p)=>sum+p.entries,0))} registros ativos</small>
        </div>
        <button
          className="textbtn"
          disabled={locked}
          title="Restaurar a ordem e as ativações do seu perfil"
          onClick={() => commit(items, true)}
        >
          Restaurar padrão
        </button>
        <button
          disabled={locked || items.every((p) => p.enabled)}
          className="secondary"
          onClick={() => commit(items.map((p) => ({ ...p, enabled: 1 })))}
        >
          Ativar todos
        </button>
      </header>
      {items.length>0 && <>
        <div className="lex-guide"><BookOpenCheck/>
          <span>{enabled.length?'Ao criar um cartão, a primeira fonte com resultado fornece a definição.':'Ative uma fonte para consultar definições.'}</span>
        </div>
        <div className="lex-filter">
          <div role="group" aria-label="Filtrar por ativação">
            {['Todos','Ativos','Inativos'].map((name,k)=><button key={name} aria-pressed={filterState===name}
              onClick={()=>{setFilterState(name);turn(0)}}>{name} <b>{[items.length,enabled.length,items.length-enabled.length][k]}</b></button>)}
          </div>
          <label><Search/><input type="search" value={query} placeholder="Nome ou revisão" aria-label="Filtrar dicionários" onChange={e=>{filter(e.target.value);turn(0)}}/></label>
          <Pages page={start/6} size={6} total={matches.length} set={turn}/>
        </div>
        {!matches.length?<p role="status">Nenhum dicionário corresponde aos filtros.</p>:
          <div className="lex-list">
          <div className="lex-columns" aria-hidden="true"><span>Ativo</span><span>Ordem</span><span>Fonte</span><span>Registros</span><span>Ações</span></div>
          {matches.slice(start,start+6).map(({p,i}) => (
            <div key={p.title} className={'dictrow lex-row' + (p.enabled ? '' : ' inactive')}>
              <button role="switch" aria-checked={!!p.enabled} className="dictswitch" aria-label={p.title}
                disabled={locked} title={p.enabled?'Desativar':'Ativar'}
                onClick={()=>commit(items.map(a=>a.title===p.title?{...a,enabled:a.enabled?0:1}:a))}><i/></button>
              <select className="dictorder" aria-label={'Prioridade de '+p.title} value={i} disabled={locked}
                onChange={e=>move(i,Number(e.target.value))}>
                {items.map((_,n)=><option value={n} key={n}>{n+1}</option>)}
              </select>
              <div className="grow">
                <b lang="ja">{p.title}</b>
                <small>{p.revision?'Revisão '+p.revision:'Sem revisão informada'}</small>
              </div>
              <small aria-label={num(p.entries)+' registros'}>{num(p.entries)}</small>
              <div className="line">
                <button disabled={locked||!i} className="icon" title="Mover ao topo" aria-label={'Mover ao topo '+p.title}
                  onClick={()=>move(i,0)}><ChevronsUp/></button>
                <button disabled={locked||!i} className="icon" title="Subir" aria-label={'Subir '+p.title}
                  onClick={()=>move(i,i-1)}><ChevronUp/></button>
                <button disabled={locked||i===items.length-1} className="icon" title="Descer" aria-label={'Descer '+p.title}
                  onClick={()=>move(i,i+1)}><ChevronDown/></button>
                <button className="icon dict-delete" disabled={locked} title="Excluir deste computador"
                  aria-label={'Excluir dicionário '+p.title} onClick={()=>confirmRemove(p)}><Trash2/></button>
              </div>
            </div>
          ))}
          </div>}
      </>}
      {!!removed.length && <details className="dict-removed">
        <summary>Excluídos neste computador · {removed.length}</summary>
        <p className="hint">Reimporte o ZIP ou permita o download se houver uma cópia na sua nuvem.</p>
        {removed.map(({title})=><div key={title} className="row"><span className="grow">{title}</span>
          <button className="secondary" disabled={locked} onClick={()=>remove(title)}>Permitir download</button></div>)}
      </details>}
      {removing && <Modal title="Excluir dicionário?" close={()=>{ if(!busy) confirmRemove(undefined) }}>
        <div className="stack">
          <b>{removing.title}</b>
          <p>Os {num(removing.entries)} registros e o índice local serão removidos. O ZIP original, seus cartões e as cópias na nuvem e em outros dispositivos serão preservados.</p>
          <small>O download automático deste dicionário ficará bloqueado neste computador até você permitir novamente.</small>
          <div className="line"><button disabled={locked} className="secondary" onClick={()=>confirmRemove(undefined)}>Cancelar</button>
            <button disabled={locked} className="primary dict-confirm" onClick={()=>remove(removing.title,removing.revision)}>
              {busy?<LoaderCircle className="spin"/>:<Trash2/>}{busy?'Excluindo…':'Excluir deste computador'}</button></div>
        </div>
      </Modal>}
    </>
  )
}
