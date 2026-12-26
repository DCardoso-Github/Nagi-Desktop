import {element,button} from './sidePanel.js'

function normalized(s){return s.normalize('NFKC').replace(/\s/g,'')}
export function updateSigns(rows,row){
  const text=row.text.trim()
  if(!text)return rows
  const match=rows.find(r=>r.revision===row.revision&&Math.abs(r.time-row.time)<1.6&&
    (normalized(r.text)===normalized(text)||r.time===row.time&&r.box.every((x,i)=>Math.abs(x-row.box[i])<.015)))
  return [{...row,text,time:match?.time??row.time},...rows.filter(r=>r!==match)].slice(0,250)
}
export function visualText({work,time,frame,read,create}){
  const dialog=element(document.body,'dialog',null,'n-visual')
  dialog.setAttribute('role','dialog')
  dialog.setAttribute('aria-label','Texto do vídeo')
  const row=element(dialog,'div',null,'n-actions')
  element(row,'b','Texto do vídeo')
  button(row,'Fechar',()=>dialog.close())
  element(dialog,'small','Arraste sobre uma linha de texto ou toque para ampliar uma região. Ajuste a seleção antes de ler.')
  const area=element(dialog,'div',null,'n-area')
  const img=element(area,'img')
  img.alt='Quadro pausado'
  const marker=element(area,'i')
  const zoom=element(dialog,'canvas')
  const buttons=element(dialog,'div',null,'n-actions')
  const status=element(dialog,'small')
  status.setAttribute('role','status')
  const field=element(dialog,'textarea')
  field.placeholder='Confira ou transcreva a placa ou legenda'
  field.setAttribute('aria-label','Conferir o texto')
  field.maxLength=600;field.lang='ja'
  const footer=element(dialog,'div',null,'n-actions')
  const key='nagi.visual.'+work.id
  const revision=work.fileRevision||work.path
  let rows=[]
  try{rows=JSON.parse(localStorage.getItem(key)||'[]')}catch{}
  const list=element(dialog,'details')
  let box=[.1,.69,.9,.93],start,version=0,ready=false
  const sec=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
  const point=e=>{
    const b=area.getBoundingClientRect()
    return [Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))]
  }
  function draw(){
    if(!ready)return
    const [l,t,r,b]=box
    Object.assign(marker.style,{left:l*100+'%',top:t*100+'%',width:(r-l)*100+'%',height:(b-t)*100+'%'})
    const w=img.naturalWidth,h=img.naturalHeight,sw=(r-l)*w,sh=(b-t)*h
    const scale=Math.min(1,1840/Math.max(sw,sh))
    zoom.width=Math.max(1,Math.round(scale*sw));zoom.height=Math.max(1,Math.round(scale*sh))
    zoom.getContext('2d').drawImage(img,l*w,t*h,sw,sh,0,0,zoom.width,zoom.height)
  }
  function change(b){
    version++;box=b;field.value='';status.textContent='Seleção em '+sec(time)
    draw()
  }
  area.onpointerdown=e=>{
    if(!ready)return
    area.setPointerCapture(e.pointerId)
    start=point(e)
  }
  area.onpointermove=e=>{
    if(!start||!area.hasPointerCapture(e.pointerId))return
    const [x,y]=point(e),[a,b]=start
    if(Math.abs(x-a)>.015&&Math.abs(y-b)>.015)
      change([Math.min(a,x),Math.min(b,y),Math.max(a,x),Math.max(b,y)])
  }
  area.onpointerup=e=>{
    if(!start)return
    const [x,y]=point(e)
    if(Math.hypot(start[0]-x,start[1]-y)<.03)change([Math.max(0,x-.23),Math.max(0,y-.095),Math.min(1,x+.23),Math.min(1,y+.095)])
    start=null
  }
  area.onpointercancel=()=>{start=null}
  button(buttons,'Faixa inferior',()=>change([.05,.68,.95,.98]))
  button(buttons,'Quadro inteiro',()=>change([0,0,1,1]))
  const ocr=button(buttons,'Ler seleção',async()=>{
    if(!ready)return
    const id=++version
    status.textContent='Lendo no aparelho…';ocr.disabled=true
    try{
      const text=await read(zoom.toDataURL('image/jpeg',.97))
      if(version!==id)return
      field.value=text.slice(0,600)
      status.textContent=text?'Confira a leitura antes de confirmar.':'Nada reconhecido. Ajuste a seleção ou digite o texto.'
    }catch{if(version===id)status.textContent='OCR indisponível. Confira o componente ou digite o texto.'}
    finally{ocr.disabled=false}
  },'n-primary')
  field.oninput=()=>version++
  function confirm(card){
    if(!ready||!field.value.trim()){status.textContent='Selecione a região e confira o texto primeiro.';return}
    const next=updateSigns(rows,{revision,box,time,text:field.value})
    try{localStorage.setItem(key,JSON.stringify(next))}catch{status.textContent='Espaço local insuficiente.';return}
    rows=next
    history()
    status.textContent='Texto confirmado em '+sec(rows[0].time)
    if(card){
      const image=zoom.toDataURL('image/jpeg',.94)
      dialog.close()
      create(rows[0].text,image,rows[0].time)
    }
  }
  button(footer,'Confirmar texto',()=>confirm(false))
  button(footer,'Confirmar e criar cartão',()=>confirm(true),'n-primary')
  function history(){
    list.replaceChildren()
    const items=rows.filter(r=>r.revision===revision)
    element(list,'summary','Nesta edição · '+items.length)
    for(const row of items){
      const group=element(list,'div',null,'n-actions')
      button(group,sec(row.time)+' · '+row.text,()=>load(row))
      button(group,'Excluir',()=>{
        const next=rows.filter(r=>r!==row)
        try{localStorage.setItem(key,JSON.stringify(next));rows=next;history()}catch{status.textContent='Não foi possível excluir.'}
      })
    }
  }
  async function load(saved){
    const id=++version
    ready=false
    if(saved)time=saved.time
    status.textContent='Abrindo quadro…'
    try{
      const src=await frame(time)
      if(id!==version)return
      img.src=src
      await img.decode()
      if(id!==version)return
      ready=true;change(saved?.box||box)
      field.value=saved?.text||''
      list.open=false
    }catch{if(id===version)status.textContent='Quadro indisponível. Aguarde a reprodução e tente outra vez.'}
  }
  dialog.onkeydown=e=>e.stopPropagation()
  dialog.onclose=()=>{version++;dialog.remove()}
  dialog.showModal()
  history()
  void load()
  return ()=>{if(dialog.open)dialog.close()}
}
