import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { ArrowLeft, FilePlus2, FolderOpen, FolderPlus, BookOpen, Headphones, Tv, Check, X, Layers3 } from 'lucide-react'
import { Modal, type Services } from './ui'
import { base, call, mediaFiles, notifyError, num } from './core'
import { library, wake } from './processing'
import { type ImportRow, importRow, importQueue, newPaths, pending, queue } from './batchImport'

export function BatchImport({api,paths,close,back}:{api:Services;paths:string[];close:()=>void;back:()=>void}) {
  const [rows,set]=useState<ImportRow[]>([])
  const [status,say]=useState('')
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [done,progress]=useState(0)
  const [total,plan]=useState(0)
  const [page,turn]=useState(0)
  const stop=useRef(false)
  const selected=queue(rows)
  const all=rows.filter(pending)
  const failed=rows.filter(r=>r.state==='error').length
  const count=(s:ImportRow['state'])=>num(rows.filter(r=>r.state===s).length)
  const pageSize=60
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/pageSize)-1))
  const patch=(row:ImportRow)=>set(old=>old.map(r=>r.path===row.path?row:r))
  function begin() {stop.current=false;wait(true);progress(0);plan(0);fail('')}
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
        if(list.length%32===0 || /\.epub$/i.test(path)){
          say('Identificando '+base(path))
          progress(list.length)
          if(list.length)await new Promise(resolve=>setTimeout(resolve,0))
        }
        try{
          list.push(importRow(path,/\.epub$/i.test(path)?await library<string>('epubKind',{path}):undefined))
        }catch(e){ list.push({...importRow(path),state:'error',checked:false,error:notifyError(e)}) }
      }
      set([...rows,...list])
      turn(Math.floor(rows.length/pageSize))
    }catch(e){fail(notifyError(e))}
    finally{wait(false);say('')}
  }
  useEffect(()=>{if(paths.length)void add(paths)},[])
  async function run() {
    if(busy||!selected.length)return
    begin()
    plan(selected.length)
    let changed=false
    try {
      await importQueue(rows,row=>{
        say('Importando '+base(row.path))
        return call<string|null>('addWork',{title:row.title.trim(),path:row.path,kind:row.kind,skipExisting:true})
      },(row,n)=>{
        if(row.state==='done') changed=true
        patch(row)
        progress(n)
      },()=>stop.current)
      if(changed){wake();await api.refresh()}
    } catch(e){fail(notifyError(e))}
    finally{wait(false);say(stop.current?'Importação interrompida. Os itens concluídos foram mantidos.':'')}
  }
  return <Modal title="Importar em lote" wide close={()=>{if(!busy)close()}} heading={<span className="dialog-name"><FolderPlus/> Importar em lote</span>}>
    <div className="batch-view">
      <p>Selecione obras, episódios e volumes de vários tipos. Cada áudio será uma obra. Para reunir capítulos, use Escuta.</p>
      <div className="batch-tools">
        <button className="secondary" disabled={busy} onClick={()=>void add('files')}><FilePlus2/>Adicionar arquivos</button>
        <button className="secondary" disabled={busy} onClick={()=>void add('folder')}><FolderOpen/>Incluir pasta</button>
        <span className="grow"/><small>{num(rows.length)} na lista</small>
      </div>
      {!rows.length && !busy && <div className="batch-intro"><Layers3/><b>Vídeos, mangás, novels e áudio</b>
        <p>O Nagi inclui as subpastas uma vez. Imagens soltas ficam de fora da busca em pastas. Para incluí-las, use Adicionar arquivos.</p></div>}
      {!!rows.length && <>
        <div className="batch-tools">
          <label><input type="checkbox" checked={!!all.length&&selected.length===all.length} disabled={busy||!all.length}
            onChange={e=>set(rows.map(r=>pending(r)?{...r,checked:e.target.checked}:r))}/>Selecionar todos</label>
          <span className="grow"/>
          <small role="status">{count('done')} importados · {count('exists')} já existentes · {failed} com erro</small>
        </div>
        <div className="batch-list" key={current}>
          {rows.slice(current*pageSize,(current+1)*pageSize).map(row=>{
            const Icon=row.kind==='Vídeo'?Tv:row.kind==='Escuta'?Headphones:BookOpen
            const ready=pending(row)
            return <article key={row.path} data-state={row.state}>
              {ready?<input type="checkbox" aria-label={'Incluir '+base(row.path)} disabled={busy} checked={row.checked}
                onChange={e=>patch({...row,checked:e.target.checked})}/>:<Check/>}
              <span><Icon/>{row.kind}</span>
              <div><input aria-label={'Título de '+base(row.path)} value={row.title} disabled={busy||!ready}
                onChange={e=>patch({...row,title:e.target.value})}/>
                <small title={row.path}>{base(row.path)}</small>
                {row.error && <small role="alert">{row.error}</small>}</div>
              {ready?<button className="icon" aria-label={'Retirar '+base(row.path)} disabled={busy}
                onClick={()=>set(rows.filter(x=>x!==row))}><X/></button>:<small>{row.state==='done'?'Importado':'Já existe'}</small>}
            </article>
          })}
        </div>
        {rows.length>pageSize && <div className="batch-tools">
          <button disabled={!current} onClick={()=>turn(current-1)}>Anterior</button>
          <small>{current+1} / {Math.ceil(rows.length/pageSize)}</small>
          <button disabled={(current+1)*pageSize>=rows.length} onClick={()=>turn(current+1)}>Próxima</button>
        </div>}
      </>}
      {busy && <progress max={total||1} value={total?done:undefined}/>}
      {status && <small role="status">{status}</small>}
      {error && <p role="alert">{error}</p>}
      <footer>
        {busy ? <button className="secondary" onClick={()=>{stop.current=true;say('Parando após o arquivo atual…')}}>Interromper</button>:<>
          {!rows.some(r=>!pending(r)) && <button className="textbtn" onClick={back}><ArrowLeft/>Voltar</button>}
          <span className="grow"/>
          <button className="secondary" onClick={close}>Fechar</button>
          {!!all.length && <button className="primary" disabled={!selected.length||selected.some(r=>!r.title.trim())} onClick={()=>void run()}>Importar {num(selected.length)}</button>}
        </>}
      </footer>
    </div>
  </Modal>
}
