export function element(parent,tag,text,cls){
  const el=document.createElement(tag)
  if(text!=null)el.textContent=text
  if(cls)el.className=cls
  parent.append(el)
  return el
}
export function button(parent,text,fn,cls){
  const el=element(parent,'button',text,cls)
  el.type='button'
  el.onclick=fn
  return el
}
export function adaptiveNotes(line,lex,original=[]){
  const notes=[]
  for(const note of original){
    const word=line.slice(note.at,note.at+note.length)
    if(lex.state(word,note.reading)!=='known')notes.push(note)
  }
  lex.scan(line,m=>{
    if(m.ambiguous||!m.reading||m.surface!==m.term||!/\p{Script=Han}/u.test(m.term)||
      m.reading===m.term||lex.state(m.term,m.reading)==='known'||
      original.some(r=>m.at<r.at+r.length&&r.at<m.end))return
    notes.push({at:m.at,length:m.end-m.at,reading:m.reading})
  })
  return notes.sort((a,b)=>a.at-b.at)
}
export function annotated(root,line,notes){
  root.replaceChildren()
  let at=0
  for(const note of notes){
    root.append(line.slice(at,note.at))
    at=note.at+note.length
    element(element(root,'ruby',line.slice(note.at,at)),'rt',note.reading)
  }
  root.append(line.slice(at))
}

export function pinPanel(root,{line,at,lines,lex,find,close,full,toggle}){
  root.replaceChildren()
  root.classList.add('n-side')
  root.setAttribute('aria-label','Consulta fixa')
  const parent=root.parentElement
  const grip=element(root,'div',null,'n-grip')
  grip.tabIndex=0
  grip.role='separator'
  grip.setAttribute('aria-label','Largura da consulta')
  grip.setAttribute('aria-orientation','vertical')
  grip.setAttribute('aria-valuemin','28')
  grip.setAttribute('aria-valuemax','56')
  let width=38
  try{width=+localStorage.getItem('nagi.sideWidth')||width}catch{}
  function size(v){
    width=Math.round(Math.max(28,Math.min(56,v)))
    parent.style.setProperty('--side-w',width+'vw')
    grip.setAttribute('aria-valuenow',String(width))
    try{localStorage.setItem('nagi.sideWidth',String(width))}catch{}
  }
  size(width)
  grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId)
  grip.onpointermove=e=>{
    if(grip.hasPointerCapture(e.pointerId))size(100-100*e.clientX/innerWidth)
  }
  grip.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    e.stopPropagation();e.preventDefault()
    size(e.key==='Home'?28:e.key==='End'?56:width+(e.key==='ArrowLeft'?2:-2))
  }
  const head=element(root,'div',null,'n-actions')
  const fold=button(head,'Consulta fixa  ▾',()=>{
    const folded=root.classList.toggle('n-fold')
    fold.textContent='Consulta fixa  '+(folded?'▴':'▾')
    fold.setAttribute('aria-expanded',String(!folded))
  })
  fold.setAttribute('aria-expanded','true')
  button(head,'Fechar',close)
  const content=element(root,'div',null,'n-content')
  const nav=element(content,'div',null,'n-actions')
  const prev=button(nav,'Anterior',()=>jump(line-1))
  const index=element(nav,'small')
  const next=button(nav,'Próxima',()=>jump(line+1))
  let mode=true
  const ruby=button(content,'Furigana adaptável',()=>{
    mode=!mode
    ruby.textContent=mode?'Furigana adaptável':'Original'
    ruby.setAttribute('aria-pressed',String(mode))
    toggle(mode)
    sentence()
  })
  ruby.setAttribute('aria-pressed','true')
  const sample=element(content,'div',null,'n-japanese')
  sample.lang='ja'
  const result=element(content,'section',null,'n-result')
  result.setAttribute('aria-live','polite')
  function sentence(){
    sample.replaceChildren()
    const text=lines[line]||''
    const notes=new Map((mode?adaptiveNotes(text,lex):[]).map(n=>[n.at,n]))
    let rt,until=0
    for(let i=0;i<text.length;){
      const pos=i,ch=String.fromCodePoint(text.codePointAt(i))
      const note=notes.get(pos)
      if(note){rt=element(sample,'ruby');until=pos+note.length}
      const b=button(i<until?rt:sample,ch,()=>select(line,pos))
      b.dataset.pos=String(i)
      b.tabIndex=pos===at?0:-1
      b.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight'].includes(e.key))return
        e.preventDefault();e.stopPropagation()
        const all=[...sample.querySelectorAll('button')]
        all[all.indexOf(b)+(e.key==='ArrowRight'?1:-1)]?.focus()
      }
      i+=ch.length
      if(i===until&&rt)element(rt,'rt',notes.get(+rt.firstChild.dataset.pos).reading)
    }
    paint(1)
  }
  function paint(length){
    for(const b of sample.querySelectorAll('button'))b.classList.toggle('picked',+b.dataset.pos>=at&&+b.dataset.pos<at+length)
  }
  function jump(n){if(lines[n]!=null)select(n,Math.max(0,lines[n].search(/[\p{L}\p{N}]/u)))}
  let serial=0
  async function select(n,pos){
    const ticket=++serial
    line=n;at=pos
    index.textContent=(n+1)+' / '+lines.length
    prev.disabled=n===0;next.disabled=n>=lines.length-1
    root.classList.remove('n-fold')
    fold.textContent='Consulta fixa  ▾';fold.setAttribute('aria-expanded','true')
    sentence()
    result.textContent='Consultando…'
    const query=Array.from((lines[line]||'').slice(pos)).slice(0,24).join('')
    try{
      const entries=await find(query)
      if(ticket!==serial||!root.isConnected)return
      result.textContent=entries.length?'':'Sem resultados para este trecho.'
      const form=entries[0]?.target||entries[0]?.surface||entries[0]?.term
      if(form&&query.startsWith(form))paint(form.length)
      button(result,'Consulta completa e cartão',()=>full(n,pos,query),'n-primary')
      for(const entry of entries.slice(0,14)){
        const row=element(result,'article')
        element(row,'strong',entry.term+(entry.reading?'  ·  '+entry.reading:''))
        element(row,'small',entry.source)
        element(row,'p',entry.definition)
      }
    }catch{if(ticket===serial)result.textContent='Falha na consulta local.'}
  }
  select(line,at)
  return {select,dispose(){serial++;root.replaceChildren();root.classList.remove('n-side','n-fold');parent.style.removeProperty('--side-w')}}
}
