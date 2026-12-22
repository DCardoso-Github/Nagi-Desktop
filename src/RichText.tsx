import { createElement, useEffect, useRef, useState, type ReactNode } from 'react'
import { Bold, Italic, Underline, Strikethrough, List, ListOrdered, Highlighter, RemoveFormatting, Undo2, Redo2 } from 'lucide-react'

// The database stores only a restricted tree. No pasted HTML, URLs or event attributes.
type Part = string | [string,string,Part[]]
const tags=new Set('b strong i em u s strike mark ul ol li div p span br sub sup'.split(' '))
const classes=new Set(('gloss-text gloss-sense gloss-note gloss-head gloss-example gloss-reference gloss-body '+
  'sense-n sense-quote sense-reference').split(' '))
function read(root:Node,depth=0):Part[] {
  const out:Part[]=[]
  for(const child of Array.from(root.childNodes)){
    if(child.nodeType===Node.TEXT_NODE)out.push(child.textContent||'')
    else if(child instanceof HTMLElement){
      const tag=child.localName
      if(depth>24){out.push(child.innerText);continue}
      const content=read(child,depth+1)
      if(child.style.backgroundColor && child.style.backgroundColor!=='transparent')out.push(['mark','',content])
      else if(tags.has(tag))out.push([tag,classes.has(child.className)?child.className:'',content])
      else out.push(...content)
    }
  }
  return out
}
function renderNodes(parts:Part[],depth=0):ReactNode {
  if(!Array.isArray(parts)||depth>28)throw Error()
  return parts.map((node,i)=>{
    if(typeof node==='string')return node
    if(!Array.isArray(node)||!tags.has(node[0]))throw Error()
    const [tag,cls,children]=node
    return createElement(tag,{key:i,className:classes.has(cls)?cls:undefined},tag==='br'?undefined:renderNodes(children,depth+1))
  })
}
export function renderRich(data?:string|null):ReactNode {
  if(data)try{return renderNodes(JSON.parse(data))}catch{return null}
  return null
}
const actions = [
  ['Negrito','bold',Bold],['Itálico','italic',Italic],['Sublinhar','underline',Underline],
  ['Tachar','strikeThrough',Strikethrough],['Realçar','hiliteColor',Highlighter],
  ['Marcadores','insertUnorderedList',List],['Numerar','insertOrderedList',ListOrdered],
  ['Limpar estilo','removeFormat',RemoveFormatting],['Desfazer','undo',Undo2],['Refazer','redo',Redo2],
] as const
export function RichEditor({title,content,onChange}:{title:string;content:ReactNode;onChange:(plain:string,data:string)=>void}){
  const initial=useRef(content)
  const box=useRef<HTMLDivElement>(null)
  const [active,mark]=useState<string[]>([])
  const selecting=()=>!!box.current?.contains(document.getSelection()?.anchorNode||null)
  const reflect=()=>mark(selecting()?actions.filter(([,op])=>document.queryCommandState(op)).map(([,op])=>op):[])
  useEffect(()=>{
    document.addEventListener('selectionchange',reflect)
    return ()=>document.removeEventListener('selectionchange',reflect)
  },[])
  function save(){
    const el=box.current!
    const clone=el.cloneNode(true) as HTMLElement
    clone.querySelectorAll('.sense-n').forEach(node=>node.replaceWith((node.textContent||'')+'. '))
    clone.querySelectorAll('em').forEach(node=>node.replaceWith('［'+(node.textContent||'')+'］'))
    clone.querySelectorAll('br').forEach(node=>node.replaceWith('\n'))
    clone.querySelectorAll('div,p,li,.sense-quote,.sense-reference').forEach(node=>node.append('\n'))
    const plain=(clone.textContent||'').replace(/\u00a0/g,' ').replace(/\n{3,}/g,'\n\n').trim()
    onChange(plain,plain?JSON.stringify(read(el)):'')
    reflect()
  }
  function format(op:string){
    if(!selecting()) box.current?.focus()
    document.execCommand('styleWithCSS',false,'false')
    document.execCommand(op,false,op==='hiliteColor'?'#ffdf77':undefined)
    save()
  }
  return <div className="rich-field">
    <div role="toolbar" aria-label={'Formatar '+title}>{actions.map(([label,op,Icon])=>
      <button key={op} title={label} type="button" aria-label={label} aria-pressed={active.includes(op)}
        onMouseDown={e=>e.preventDefault()} onClick={()=>format(op)}><Icon/></button>)}</div>
    <div ref={box} className="rich-paper" role="textbox" aria-label={title} aria-multiline contentEditable
      spellCheck={false} suppressContentEditableWarning onInput={save}
      onDrop={e=>e.preventDefault()} onPaste={e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))}}>
      {initial.current}
    </div>
  </div>
}
