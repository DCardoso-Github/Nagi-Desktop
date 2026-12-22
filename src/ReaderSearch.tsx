import { useDeferredValue, useMemo, useState } from 'react'
import { ArrowUpRight, History, Search, Undo2 } from 'lucide-react'
import { Modal } from './ui'
import { time } from './core'
import { findPassages, passageIndex, type Passage } from './readerContext'

type Props={
  title:string
  unit:string
  rows:Passage[]
  current:number
  position?:number
  close:()=>void
  jump:(row:Passage)=>void
  replay:()=>void
}
export function ReaderSearch({title,unit,rows,current,position,close,jump,replay}:Props){
  const [query,set]=useState('')
  const [limit,show]=useState(50)
  const text=useDeferredValue(query)
  const index=useMemo(()=>passageIndex(rows),[rows])
  const matches=useMemo(()=>findPassages(index,text,current),[index,text,current])
  const browsing=!!text.trim()
  return <Modal title="Buscar na obra" close={close} heading={<span className="dialog-name"><Search/>Buscar na obra</span>}>
    <div className="reader-search">
      <strong title={title}>{title}</strong>
      <input autoFocus type="search" value={query} lang="ja" aria-label="Texto da busca"
        placeholder="Pesquisar palavra ou frase" onChange={e=>{set(e.target.value);show(50)}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing){e.stopPropagation();return}
          if(e.key==='Enter'&&browsing&&text===query&&matches.length){e.preventDefault();jump(matches[0])}
        }}/>
      <div className="reader-search-meta">
        {browsing?<span role="status">{matches.length} {matches.length===1?'resultado':'resultados'}</span>:
          <span><History/>Trechos anteriores</span>}
        {position!=null&&position>0&&<button className="textbtn" onClick={replay}>
          <Undo2/>Rever {Math.min(30,Math.ceil(position))} s</button>}
      </div>
      <div className="reader-results">
        {matches.slice(0,limit).map(row=>
          <button key={row.index} onClick={()=>jump(row)}>
            <small>{unit} {row.index+1}{row.time!=null?' · '+time(row.time):''}</small>
            <span lang="ja">{row.body}</span><ArrowUpRight/>
          </button>)}
        {limit<matches.length&&<button className="textbtn" onClick={()=>show(limit+50)}>Mostrar mais</button>}
        {!matches.length&&<p>{!index.length?'Ainda não há texto disponível para esta obra.':
          browsing?'Nenhuma ocorrência encontrada.':'Você está no início da obra.'}</p>}
      </div>
      <small>{unit==='Página'?'A busca inclui somente as páginas com texto ou OCR disponível. ':
        'A busca aceita hiragana, katakana e caracteres de largura completa. '}Esc para voltar.</small>
    </div>
  </Modal>
}
