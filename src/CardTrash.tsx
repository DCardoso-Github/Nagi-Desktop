import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CheckSquare, ChevronRight, CircleAlert, Layers3, LibraryBig, Search, Trash2, Undo2, X } from 'lucide-react'
import { call, notifyError, num } from './core'
import { Modal, type Services } from './ui'
import { wake } from './processing'

type Kind='card'|'deck'|'work'
type Item={kind:Kind;id:string;name:string;reading:string;deck:string;batch:string;stamp:number;amount:number}
type Request={op:'list'}|{op:'deck';deck:string}|{op:'cards';ids:string[]}
const kinds=[['deck','Baralhos',Layers3],['card','Cartões',BookOpen],['work','Obras',LibraryBig]] as const
const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().trim()
const amount=(n:number)=>num(n)+(n===1?' cartão':' cartões')
export function RecycleBin({api,close,changed,initial}:{api:Services;close:()=>void;changed?:()=>void;initial?:Kind}) {
  const [list,load]=useState<Item[]>()
  const [tab,show]=useState<Kind|'all'>(initial||'all')
  const [query,search]=useState('')
  const [deck,expand]=useState<Item>()
  const [page,turn]=useState(0)
  const [picks,pick]=useState(new Set<string>())
  const [pending,confirm]=useState<Item[]>()
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [notice,say]=useState('')
  const key=(r:Item)=>r.kind+'/'+r.id
  const reload=()=>call<Item[]>('recycleList').then(load)
  useEffect(()=>{void reload().catch(e=>fail(notifyError(e)))},[])
  const all=list||[]
  const root=all.filter(r=>!r.batch)
  const term=normalize(query)
  const matches=all.filter(r=>(tab==='all'?!r.batch:tab===r.kind)&&(!deck||r.batch===deck.id) &&
    normalize(r.name+' '+r.reading+' '+r.deck).includes(term))
  const size=50
  const start=Math.min(page,Math.max(0,Math.ceil(matches.length/size)-1))*size
  const visible=matches.slice(start,start+size)
  const selected=matches.filter(r=>picks.has(key(r)))
  const total=matches.length
  const everything=total>0 && selected.length===total
  function reset(){pick(new Set());turn(0);confirm(undefined);fail('');say('')}
  function section(k:Kind|'all',parent?:Item){show(k);expand(parent);reset();search('')}
  function dismiss(){if(busy)return;if(pending){confirm(undefined);fail('')}else close()}
  async function apply(rows:Item[],purge=false){
    if(busy||!rows.length||(purge && rows!==pending))return
    wait(true);fail('');say('')
    try {
      const items=rows.map(({kind,id,stamp,amount,batch})=>({kind,id,stamp,amount,batch}))
      await call('recycleItems',{op:purge?'purge':'restore',items,confirmed:purge})
      confirm(undefined);pick(new Set())
      if(!purge && rows.some(r=>r.kind==='work'))wake()
      await Promise.all([api.refresh(),reload()])
      changed?.()
      say((purge?'Exclusão concluída':'Restauração concluída')+' · '+num(rows.length)+(rows.length===1?' item':' itens'))
    }catch(e){fail(notifyError(e))}
    finally{wait(false)}
  }
  const cards=pending?.reduce((n,r)=>n+(r.kind==='work'?0:r.amount),0)||0
  const works=pending?.filter(r=>r.kind==='work').length||0
  const decks=pending?.filter(r=>r.kind==='deck').length||0
  return <Modal title="Lixeira" wide close={dismiss}>
    <div className="recycle">
      {pending ? <section className="bin-confirm stack">
        <CircleAlert/>
        <h3>Apagar definitivamente?</h3>
        <b>{[decks?num(decks)+(decks===1?' baralho':' baralhos'):'',cards?amount(cards):'',works?num(works)+(works===1?' obra':' obras'):''].filter(Boolean).join(' · ')}</b>
        <div className="bin-list">{pending.slice(0,8).map(r=><div key={key(r)}>{r.name}{r.kind==='deck'?' · '+amount(r.amount):''}</div>)}
          {pending.length>8 && <small>e mais {num(pending.length-8)}</small>}
        </div>
        {!!cards && <p>Os cartões selecionados, seus exemplos e o histórico de revisão serão excluídos.</p>}
        {!!works && <p>As obras selecionadas perderão o histórico de imersão e as cópias locais disponíveis para remoção. Os arquivos originais e os cartões vinculados serão preservados. Pastas monitoradas podem importar os originais novamente.</p>}
        <strong>Esta ação não pode ser desfeita.</strong>
        <footer><button autoFocus className="secondary" disabled={busy} onClick={dismiss}>Cancelar</button>
          <button className="primary erase" disabled={busy} onClick={()=>void apply(pending,true)}><Trash2/>{busy?'Apagando…':'Apagar definitivamente'}</button>
        </footer>
      </section> : <>
        <nav>
          <button disabled={busy} aria-pressed={tab==='all'} onClick={()=>section('all')}><Trash2/> Todos</button>
          {kinds.map(([k,title,Icon])=><button key={k} disabled={busy} aria-pressed={tab===k} onClick={()=>section(k)}>
            <Icon/>{title}<small>{num(all.filter(r=>r.kind===k).length)}</small>
          </button>)}
        </nav>
        {deck?<button disabled={busy} className="textbtn" onClick={()=>section('deck')}><ArrowLeft/>{deck.name}</button>:
          <small>{tab==='all'?'Os cartões de um baralho excluído aparecem agrupados. Abra o baralho para escolher cartões individuais.':
            tab==='card'?'Inclui cartões que foram para a lixeira junto com o baralho.':'Selecione um ou mais itens para restaurar ou apagar.'}</small>}
        <label className="study-query"><Search/><input type="search" placeholder="Buscar por nome, leitura, tipo ou baralho" value={query} disabled={busy} onChange={e=>{search(e.target.value);reset()}}/></label>
        <div className="bin-tools">
          <button disabled={!total||busy} aria-pressed={everything} onClick={()=>pick(everything?new Set():new Set(matches.map(key)))}>
            {everything?<X/>:<CheckSquare/>}{everything?'Limpar seleção':'Selecionar todos'} · {num(total)}
          </button>
          {tab==='work' && !query && matches.some(r=>r.deck==='Mangá') && <button disabled={busy} onClick={()=>search('Mangá')}>Filtrar mangás</button>}
          <span className="grow"/>
          {start>0||total>size?<><small>{num(start+1)}–{num(start+visible.length)} de {num(total)}</small>
            <button disabled={busy||!start} aria-label="Página anterior" onClick={()=>turn(start/size-1)}><ArrowLeft/></button>
            <button disabled={busy||start+size>=total} aria-label="Próxima página" onClick={()=>turn(start/size+1)}><ArrowRight/></button></>:null}
        </div>
        <div className="bin-list" key={start+'-'+tab+'-'+query}>
          {!list&&!error?<small>Carregando…</small>:!total && <small>{root.length?'Nenhum item neste filtro.':'A lixeira está vazia.'}</small>}
          {visible.map(r=>{
            const Icon=r.kind==='deck'?Layers3:r.kind==='card'?BookOpen:LibraryBig
            return <article key={key(r)} data-kind={r.kind}>
              <label><input type="checkbox" aria-label={'Selecionar '+r.name} disabled={busy} checked={picks.has(key(r))} onChange={e=>{
                const next=new Set(picks);if(e.target.checked)next.add(key(r));else next.delete(key(r));pick(next)
              }}/>
                <Icon/><span><b>{r.name}</b>{r.reading && <small> · {r.reading}</small>}
                <small>{r.kind==='deck'?amount(r.amount):r.deck}{r.stamp>1?' · '+new Date(r.stamp).toLocaleDateString('pt-BR'):''}</small></span>
              </label>
              {r.kind==='deck' && !!r.amount && <button className="textbtn" disabled={busy} onClick={()=>section('card',r)}>Ver cartões<ChevronRight/></button>}
              <button className="icon" disabled={busy} aria-label={'Restaurar '+r.name} title="Restaurar" onClick={()=>void apply([r])}><Undo2/></button>
              <button className="icon erase" disabled={busy} aria-label={'Apagar '+r.name} title="Apagar definitivamente" onClick={()=>confirm([r])}><Trash2/></button>
            </article>
          })}
        </div>
        <footer>
          {tab==='all'&&!query&&!selected.length && <button className="textbtn erase" disabled={busy||!root.length} onClick={()=>confirm(root)}>Esvaziar lixeira</button>}
          <span className="grow"/><small>{num(selected.length)} {selected.length===1?'selecionado':'selecionados'}</small>
          <button className="secondary erase" disabled={busy||!selected.length} onClick={()=>confirm(selected)}><Trash2/> Apagar</button>
          <button className="primary" disabled={busy||!selected.length} onClick={()=>void apply(selected)}><Undo2/> Restaurar</button>
        </footer>
      </>}
      {notice && <small role="status">{notice}</small>}
      {error && <p role="alert">{error}</p>}
    </div>
  </Modal>
}

export function useCardTrash(api: Services, changed?: () => void) {
  const [request, show] = useState<Request>()
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const close=()=>{if(!busy){show(undefined);fail('')}}
  const deck=request?.op==='deck'?request.deck:''
  const count=request?.op==='cards'?request.ids.length:api.db.cards.filter(c=>c.deck===deck||c.deck.startsWith(deck+'::')).length
  async function move(){
    if(busy||!request||request.op==='list')return
    wait(true);fail('')
    try {
      await call('cardTrash',{...request,count}); await api.refresh();changed?.()
      if(deck){
        const last=localStorage.getItem('nagi.deck')
        if(last===deck||last?.startsWith(deck+'::'))localStorage.removeItem('nagi.deck')
      }
      show(undefined);api.msg('Movido para a lixeira.')
    }catch(e){fail(notifyError(e))}finally{wait(false)}
  }
  return {
    openTrash:()=>show({op:'list'}),
    removeCards:(ids:string[])=>show({op:'cards',ids}),
    removeDeck:(deck:string)=>({name:'Excluir baralho',Icon:Trash2,danger:true,run:()=>show({op:'deck',deck})}),
    modal: request && (request.op==='list'?<RecycleBin api={api} changed={changed} close={close}/>:
      <Modal title={deck?'Excluir baralho':'Excluir cartões'} close={close}>
        <div className="stack">
          {deck && <b>{deck}</b>}
          <p>{deck?'O baralho, seus sub-baralhos e ':''}{amount(count)} {deck||count!==1?'serão movidos':'será movido'} para a lixeira. Você poderá restaurar o conteúdo, a mídia e o histórico de revisão.</p>
          <footer><button className="secondary" disabled={busy} onClick={close}>Cancelar</button>
          <button className="primary" disabled={busy} onClick={()=>void move()}><Trash2/>Mover para a lixeira</button></footer>
          {error && <p role="alert">{error}</p>}
        </div>
      </Modal>)
  }
}
