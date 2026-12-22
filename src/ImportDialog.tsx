import { useEffect, useMemo, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { ArrowLeft, FilePlus2, FolderOpen, FolderPlus, Check, X, Layers3, Copy, Link2,
  ArrowDown01, RefreshCw, Undo2, AlertCircle } from 'lucide-react'
import { Modal, type Services, iconOf } from './ui'
import { base, call, mediaFiles, notifyError, num } from './core'
import { library, wake } from './processing'
import { decision, partKey } from './partPlan'
import { NumberFields } from './PartEditor'
import { type ImportRow, importRow, importQueue, newPaths, pending, checkedRow, compareRows,
  applyGroupTitle, originalGroup, reviewBatch, type Inspection, updatePlan, type ImportDraft, resumeRows } from './batchImport'

const sizeText=(bytes:number)=>bytes>=1024**3?(bytes/1024**3).toLocaleString('pt-BR',{maximumFractionDigits:2})+' GB':
  Math.ceil(bytes/1024**2).toLocaleString('pt-BR')+' MB'
const perPage=45
type DraftInfo={batch:string;saved:number;total:number;title:string}
type Props={api:Services;paths:string[];close:()=>void;back:()=>void;view:(id:string)=>void}
export function BatchImport({api,paths,close,back,view}:Props) {
  const [rows,set]=useState<ImportRow[]>([])
  const [status,say]=useState('')
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [done,progress]=useState(0)
  const [total,plan]=useState(0)
  const [page,turn]=useState(0)
  const [sort,order]=useState(false)
  const [filter,filterBy]=useState(false)
  const [external,link]=useState(false)
  const [undo,confirmUndo]=useState(false)
  const [batch,setBatch]=useState<string>(()=>crypto.randomUUID())
  const [drafts,setDrafts]=useState<DraftInfo[]>([])
  const [discard,confirmDiscard]=useState('')
  const [root,setRoot]=useState('')
  const stop=useRef(false)
  const started=useRef(false)
  const knownParts=useMemo(()=>{
    const keys=new Set<string>()
    for(const w of api.db.works){
      const choice=decision(w)
      if(choice&&choice.number!=null)keys.add(partKey(w.kind,choice))
    }
    return keys
  },[api.db.works])
  const review=useMemo(()=>reviewBatch(rows),[rows])
  const {issues,duplicates,selected}=review
  const groups=new Map<string,number>()
  for(const row of selected){
    const key=originalGroup(row)
    if(!row.plan.customTitle)groups.set(key,(groups.get(key)??0)+1)
  }
  const all=rows.filter(r=>pending(r)&&r.inspection)
  const completed=rows.filter(r=>r.state==='done')
  const repeated=rows.filter(r=>r.state==='exists').length+duplicates.size
  const problems=rows.filter(r=>issues.has(r.path)||r.error)
  const visible=filter?problems:rows
  const sorted=sort?[...visible].sort(compareRows):visible
  const current=Math.min(page,Math.max(0,Math.ceil(visible.length/perPage)-1))
  const patch=(row:ImportRow)=>set(old=>old.map(r=>r.path===row.path?row:r))
  function begin() {stop.current=false;wait(true);progress(0);plan(0);fail('');say('')}
  async function inspect(path:string){
    const inspection=await library<Inspection>('inspectImport',{path})
    return checkedRow(path,inspection)
  }
  async function retry(row:ImportRow){
    begin()
    say('Conferindo '+base(row.path))
    try {
      const next=await inspect(row.path)
      patch(row.inspection?.digest===next.inspection?.digest?updatePlan(next,row.plan,row.kind):next)
    } catch(e){patch({...row,error:notifyError(e),checked:false,state:'error',inspection:undefined})}
    finally{wait(false);say('')}
  }
  async function add(source:'folder'|'files'|string[]) {
    begin()
    try {
      say('Selecionando arquivos…')
      let files:string[]
      if (source==='folder') {
        const folder=await open({directory:true,multiple:false,title:'Incluir pasta e subpastas'})
        if(!folder)return
        say('Procurando obras nas subpastas…')
        files=await library<string[]>('importPaths',{folder})
      } else if(source==='files') {
        const result=await open({multiple:true,title:'Escolha obras, volumes ou episódios',filters:[{name:'Obras',extensions:mediaFiles}]})
        if(!result)return
        files=result
      } else files=source
      const fresh=newPaths(rows,files)
      if(!fresh.length)throw Error(files.length?'Esses arquivos já estão na lista.':'Nenhuma obra compatível nesta pasta.')
      plan(fresh.length)
      const list:ImportRow[]=[]
      for(const path of fresh){
        if(stop.current)break
        say('Conferindo '+base(path))
        try{list.push(await inspect(path))}
        catch(e){list.push({...importRow(path),state:'error',checked:false,error:notifyError(e)})}
        progress(list.length)
      }
      set([...rows,...list])
      filterBy(false)
      turn(Math.floor(rows.length/perPage))
    }catch(e){fail(notifyError(e))}
    finally{wait(false);say(stop.current?'Conferência interrompida.':'')}
  }
  useEffect(()=>{if(paths.length&&!started.current){started.current=true;void add(paths)}},[])
  useEffect(()=>{
    let active=true
    library<{list:DraftInfo[];root:string}>('listImports').then(info=>{
      if(active&&info){setDrafts(info.list);setRoot(info.root)}
    }).catch(e=>{if(active)fail(notifyError(e))})
    return ()=>{active=false}
  },[])
  async function dismiss(id:string){
    await library('dismissImport',{batch:id})
    setDrafts(old=>old.filter(d=>d.batch!==id))
  }
  async function recover(id:string,remove=false){
    begin()
    try{
      if(remove){await dismiss(id);return}
      const draft=await library<ImportDraft>('resumeImport',{batch:id})
      set(resumeRows(draft))
      setBatch(id)
      link(draft.external)
      turn(0)
      say('Lote recuperado. Os arquivos pendentes serão verificados de novo ao importar.')
    }catch(e){fail(notifyError(e))}
    finally{wait(false);confirmDiscard('')}
  }
  async function run() {
    if(busy||!selected.length||issues.size)return
    begin()
    filterBy(false)
    plan(selected.length)
    let changed=false,processed=0,failed=false
    try {
      await library('saveImport',{batch,external,rows:[...completed,...selected]})
      await importQueue(selected,row=>{
        say('Importando '+base(row.path))
        return call<string|null>('addWork',{title:row.title.trim(),path:row.path,kind:row.kind,skipExisting:true,
          batch,external,digest:row.inspection?.digest,plan:{...row.plan,title:row.plan.title.trim()}})
      },(row,n)=>{
        processed=n
        if(row.state==='error')failed=true
        if(row.state==='done')changed=true
        set(old=>old.map(r=>r.path===row.path?row:
          row.state!=='error'&&pending(r)&&r.inspection?.digest===row.inspection?.digest?
            {...r,checked:false,state:'exists',error:undefined}:r))
        progress(n)
      },()=>stop.current)
      if(changed){wake();await api.refresh()}
      if(processed===selected.length&&!failed){
        await dismiss(batch)
        say('Importação concluída. Confira os itens abaixo ou abra a biblioteca.')
      }else say('Progresso salvo neste dispositivo. Para retomar depois, abra Importar em lote.')
    }catch(e){say('');fail(notifyError(e))}
    finally{wait(false)}
  }
  async function revert(){
    const ids=completed.flatMap(row=>row.work?[row.work]:[])
    begin()
    try{
      await call('trash',{ids,restore:false})
      await api.refresh()
      await dismiss(batch)
      api.msg('Itens deste lote enviados à lixeira. Os originais foram preservados.')
      close()
    }catch(e){fail(notifyError(e))}finally{wait(false)}
  }
  return <Modal title="Importar em lote" wide close={()=>{if(!busy)close()}}
    heading={<span className="dialog-name"><FolderPlus/> {undo?'Desfazer importação':rows.length?'Conferir importação':'Importar em lote'}</span>}>
    <div className="import-view">
      {undo?<><div className="arrange-banner"><strong>Enviar {completed.length} itens à lixeira?</strong>
        <p>Apenas os itens criados neste lote sairão da biblioteca. Os originais e os cartões serão preservados.
          Você pode restaurar as obras pela lixeira.</p></div>
        <div className="arrange-list">{completed.map(row=><div className="arrange-line" key={row.path}>
          <div><strong>{row.title}</strong><small>{base(row.path)}</small></div></div>)}</div>
        <footer><button className="secondary" disabled={busy} onClick={()=>confirmUndo(false)}>Cancelar</button>
          <button className="primary danger" disabled={busy} onClick={()=>void revert()}>Enviar à lixeira</button></footer>
      </>:<>
      <div className="batch-tools">
        <button className="secondary" disabled={busy} onClick={()=>void add('files')}><FilePlus2/>Adicionar arquivos</button>
        <button className="secondary" disabled={busy} onClick={()=>void add('folder')}><FolderOpen/>Incluir pasta</button>
        <span className="grow"/>
        {rows.length>0&&<button className="textbtn" aria-pressed={sort} onClick={()=>{order(!sort);turn(0)}}>
          <ArrowDown01/>{sort?'Ordem dos arquivos':'Ordenar por parte'}</button>}
      </div>
      {!rows.length&&!busy&&!!drafts.length&&<section className="import-drafts" aria-label="Importações interrompidas">
        <strong>Importações interrompidas</strong>
        {drafts.map(d=><article key={d.batch}>
          <RefreshCw/>
          <div><strong>{d.title}</strong><small>{discard===d.batch?'Os itens já importados ficarão na biblioteca.':
            num(d.total)+' no lote · '+new Date(d.saved).toLocaleString('pt-BR')}</small></div>
          {discard===d.batch?<><button className="textbtn" onClick={()=>confirmDiscard('')}>Cancelar</button>
            <button className="secondary" onClick={()=>void recover(d.batch,true)}>Descartar pendências</button></>:
          <><button className="textbtn" onClick={()=>confirmDiscard(d.batch)}>Descartar</button>
            <button className="secondary" onClick={()=>void recover(d.batch)}>Retomar lote</button></>}
        </article>)}
      </section>}
      {!rows.length&&!busy&&<div className="batch-intro"><Layers3/><b>Vídeos, mangás, novels e áudio</b>
        <p>Inclua arquivos ou uma pasta com subpastas. Confira os títulos e a numeração antes de importar.
          Para reunir faixas em um audiolivro, use Escuta.</p></div>}
      {!!rows.length&&<>
        <div className="import-recap" role="status">
          <div><b>{num(selected.length)}</b> {selected.length===1?'selecionado':'selecionados'}</div>
          <div><b>{num(review.editions)}</b> {review.editions===1?'grupo':'grupos'} por tipo e título</div>
          <div><b>{num(repeated)}</b> {repeated===1?'repetido':'repetidos'}</div>
          <div><b>{num(completed.length)}</b> {completed.length===1?'importado':'importados'}</div>
        </div>
        <div className="batch-tools">
          <label><input type="checkbox" checked={!!all.length&&all.every(r=>r.checked)} disabled={busy||!all.length}
            onChange={e=>set(rows.map(r=>pending(r)&&r.inspection?{...r,checked:e.target.checked}:r))}/>Selecionar todo o lote</label>
          <span className="grow"/>
          <button className="textbtn" aria-pressed={filter} onClick={()=>{filterBy(!filter);turn(0)}}>
            <AlertCircle/>{filter?'Ver todos':'Só pendências'} · {problems.length}</button>
        </div>
        <div className="arrange-list" key={current}>
          {!visible.length&&<p className="all-clear">Tudo conferido. Use “Ver todos” para revisar o lote.</p>}
          {sorted.slice(current*perPage,(current+1)*perPage).map(row=>{
            const Icon=iconOf(row.kind)
            const ready=pending(row)
            const file=base(row.path)
            const duplicate=duplicates.get(row.path)
            const issue=issues.get(row.path)
            const others=row.plan.customTitle&&row.plan.title.trim()?groups.get(originalGroup(row))??0:0
            const reason=row.state==='done'?'Importado':row.state==='exists'?
              row.inspection?.duplicate==='trash'?'Na lixeira':'Já existe':duplicate?'Cópia de '+base(duplicate):''
            return <article className="import-file" key={row.path} data-failed={!!issue||!!row.error}>
              <div className="import-origin">
                {ready?<input type="checkbox" aria-label={'Incluir '+file} disabled={busy||!row.inspection} checked={row.checked}
                  onChange={e=>patch({...row,checked:e.target.checked})}/>:<Check/>}
                <Icon/><strong title={row.path}>{file}</strong>
                {reason&&<small className="import-reason" title={reason}>{reason}</small>}
                {row.state==='done'&&row.work&&!busy&&<button className="textbtn"
                  onClick={()=>view(row.work!)}>Ver obra</button>}
                {row.error&&<button className="icon" title="Analisar novamente" aria-label={'Analisar novamente '+file}
                  disabled={busy} onClick={()=>void retry(row)}><RefreshCw/></button>}
                {ready&&<button className="icon" aria-label={'Retirar '+file} disabled={busy}
                  onClick={()=>set(rows.filter(x=>x!==row))}><X/></button>}
              </div>
              {ready&&row.checked&&row.inspection&&!duplicate&&<div className="import-edit">
                <label>Formato
                  {/\.epub$/i.test(file)?<select value={row.kind} disabled={busy} aria-label={'Formato de '+file}
                    onChange={e=>patch(updatePlan(row,row.plan,e.target.value))}>
                    <option>Mangá</option><option>Novel</option>
                  </select>:<b>{row.kind}</b>}
                </label>
                <label>Obra<input aria-label={'Título de '+file} value={row.plan.title} disabled={busy} maxLength={280}
                  onChange={e=>patch(updatePlan(row,{...row.plan,title:e.target.value,customTitle:true}))}/></label>
                <NumberFields plan={row.plan} label={file} disabled={busy}
                  onChange={p=>patch(updatePlan(row,p))}/>
              </div>}
              {!reason&&row.checked&&row.inspection&&<>
              <div className="import-hint">
                <small>{row.plan.customTitle?'Título editado':row.plan.titleFromFolder?'Título da pasta':'Título do arquivo'}
                  {' · '}{row.plan.manualNumber?'Numeração editada':row.plan.number==null?'Sem número detectado':'Número do arquivo'}</small>
                {others>0&&<button className="textbtn" disabled={busy} onClick={()=>set(applyGroupTitle(rows,row))}>
                  Aplicar título a mais {others} {others===1?'arquivo':'arquivos'} do grupo</button>}
                {['Mangá','Novel'].includes(row.kind)&&<button className="textbtn" disabled={busy}
                  onClick={()=>patch(updatePlan(row,{...row.plan,axis:row.plan.axis==='volume'?'chapter':'volume',manualNumber:true}))}>
                  {row.plan.axis==='volume'?'Usar capítulo':'Usar volume'}</button>}
              </div>
              {knownParts.has(partKey(row.kind,row.plan))&&<small className="part-change">
                A biblioteca já tem esta numeração com outro conteúdo. Confira se é uma edição diferente.
              </small>}
              <small className="import-destination">
                {external?'Manter na origem · ':'Destino previsto · '+({'Mangá':'Mangás','Novel':'Novels','Vídeo':'Animes e vídeos','Escuta':'Audiobooks'} as Record<string,string>)[row.kind]+' / '}
                {external?row.path:row.plan.title+' / '+row.title+(file.match(/\.[^.]+$/)?.[0]||'')}
              </small></>}
              {(issue||row.error)&&<small role="alert">{issue||row.error}</small>}
            </article>
          })}
        </div>
        {visible.length>perPage&&<div className="batch-tools">
          <button disabled={!current} onClick={()=>turn(current-1)}>Anterior</button>
          <small>{current+1} / {Math.ceil(visible.length/perPage)}</small>
          <button disabled={(current+1)*perPage>=visible.length} onClick={()=>turn(current+1)}>Próxima</button>
        </div>}
        {!!all.length&&<div className="import-storage">
          <div role="group" aria-label="Armazenamento do lote">
            <button aria-pressed={!external} disabled={busy||!!completed.length} onClick={()=>link(false)}><Copy/>Copiar para a biblioteca</button>
            <button aria-pressed={external} disabled={busy||!!completed.length} onClick={()=>link(true)}><Link2/>Manter na origem</button>
          </div>
          <small>{external?'O arquivo precisa permanecer acessível no local atual.':
            sizeText(review.bytes)+' em arquivos principais · '+(root||'Biblioteca')}</small>
        </div>}
      </>}
      {busy&&<progress aria-label="Progresso do lote" max={total||1} value={total?done:undefined}/>}
      {busy&&total>0&&<small>{num(done)} de {num(total)} · {Math.round(100*done/total)}%</small>}
      {status&&<small role="status">{status}</small>}
      {!!issues.size&&<small role="alert">Corrija ou desmarque os itens com conflito antes de continuar.</small>}
      <footer>
        {busy?<button className="secondary" onClick={()=>{stop.current=true;say('Parando após o arquivo atual…')}}>Interromper</button>:<>
          {!!completed.length?<button className="textbtn" onClick={()=>confirmUndo(true)}><Undo2/>Desfazer lote</button>:
            <button className="textbtn" onClick={back}><ArrowLeft/>Voltar</button>}
          <span className="grow"/>
          <button className={completed.length&&!all.length?'primary':'secondary'} onClick={close}>Fechar</button>
          {!!all.length&&<button className="primary" disabled={!selected.length||!!issues.size}
            onClick={()=>void run()}>Importar {num(selected.length)}</button>}
        </>}
      </footer>
      </>}
      {error&&<p role="alert">{error}</p>}
    </div>
  </Modal>
}
