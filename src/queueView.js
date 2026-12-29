import {listsFrom,operation,order,adjacent,advanceClock,here,playable} from './playQueue.js'
import {uuid} from './collectionV2.js'
import {stamp} from './episodes.js'

function el(tag,cls='',text=''){
  const node=document.createElement(tag)
  node.className=cls
  node.textContent=text
  return node
}
function btn(text,fn,cls='',label=text){
  const b=el('button',cls,text)
  b.type='button'
  b.title=label
  b.setAttribute('aria-label',label)
  b.onclick=fn
  return b
}
const mode='nagi.playlist.active',auto='nagi.playlist.autoplay'
const get=k=>{try{return localStorage.getItem(k)||''}catch{return ''}}
const put=(k,v)=>{try{localStorage.setItem(k,v)}catch{}}
const hint=w=>{
  if(!w)return 'Remova da lista ou recupere a obra.'
  const seconds=w.playback?.duration-w.position
  return [here(w)?(w.position?stamp(w.position):w.kind):'Sem cópia local',seconds>0?stamp(seconds)+' restantes':w.status].filter(Boolean).join(' · ')
}
function track(w,cover,action){
  const b=btn('',action,'pq-track',here(w)?'Tocar agora · '+w.title:w?'Obter · '+w.title:'Indisponível')
  const art=el('span','pq-cover',w?.title?.slice(0,1)||'–')
  const url=w&&cover(w)
  if(url){
    const img=el('img')
    img.loading='lazy'
    img.alt=''
    img.src=url
    img.onerror=()=>img.remove()
    art.append(img)
  }
  const meta=el('span','pq-meta')
  meta.append(el('b','',w?.title||'Parte indisponível'),el('small','',hint(w)))
  b.append(art,meta)
  b.disabled=!w
  return b
}
export function playerQueue(api){
  const current=api.work
  let works=[],ops={},lists=[],list,view,clock=0,dialog,busy=false,disposed=false
  let toast,stop,epoch=0,sectionEnd=0,slept=false,timer=0,until=0
  let active=get(mode)
  function cancel(){
    ++epoch
    stop?.()
    toast?.remove()
    toast=null
  }
  function close(){
    dialog?.close()
    dialog?.remove()
    dialog=null
  }
  function fail(e){api.message(e?.message||String(e))}
  function run(fn){
    if(busy||disposed)return
    busy=true
    Promise.resolve().then(fn).catch(fail).finally(()=>{busy=false})
  }
  function resolve(id,requireCurrent=false){
    lists=listsFrom(ops)
    list=lists.find(x=>x.id===id)
    if(requireCurrent && current && list && list.rows.find(x=>x.id===list.cursor)?.ref!==current.id)list=undefined
    view=order(current,works,list)
  }
  async function read(){
    const state=await api.read()
    works=state.works.filter(playable)
    ops=state.ops
    if(current&&!works.some(x=>x.id===current.id))works.unshift(current)
    for(const op of Object.values(ops))if(op.queue&&Number.isSafeInteger(op.at))clock=Math.max(clock,op.at)
    resolve(active,true)
    if(!current && !list && lists.length)resolve(lists[0].id)
  }
  async function save(changes){
    const events=changes.map(({work,...change})=>{
      const ref=work||works.find(x=>x.id===current?.id)||works[0]
      if(!ref)throw Error('Adicione um vídeo ou áudio à biblioteca.')
      clock=Math.max(Date.now(),clock+1)
      return operation(ref,{list:list?.id,...change},clock)
    })
    await api.write(events)
    for(const op of events)ops[op.id]=op
    resolve(events.at(-1).queue.list)
  }
  function choose(id){active=id||'';put(mode,active)}
  async function launch(row){
    cancel()
    if(!here(row?.work)){close();api.transfer();return}
    if(list)await save([{type:'select',item:row.id,work:row.work}])
    if(disposed)return
    choose(list?.id)
    close()
    await api.play(row.work)
  }
  function render(message='',focus=true){
    if(disposed)return
    if(!dialog){
      dialog=el('dialog','pq')
      dialog.setAttribute('aria-label','Fila de reprodução')
      dialog.oncancel=e=>{e.preventDefault();close()}
      dialog.onclick=e=>{if(e.target===dialog)close()}
      document.body.append(dialog)
      dialog.showModal()
    }
    const panel=el('section','pq-panel'), header=el('div','pq-line')
    header.append(el('h2','',current?'Fila de reprodução':'Playlists'),btn('×',close,'pq-icon','Fechar fila'))
    const modes=el('div','pq-line')
    const picker=el('select')
    picker.setAttribute('aria-label','Ordem de reprodução')
    if(current||!lists.length)picker.add(new Option(current?'Ordem da temporada':'Minha biblioteca',''))
    for(const entry of lists)picker.add(new Option(entry.name,entry.id))
    picker.value=list?.id||''
    picker.onchange=()=>{
      resolve(picker.value)
      if(current && (!list||view.rows[view.idx]?.work?.id===current.id))choose(picker.value)
      render()
    }
    const body=el('div','pq-rows')
    function nameForm(edit){
      const form=el('form','pq-line'), input=el('input')
      input.placeholder='Nome da playlist'
      input.maxLength=80
      input.required=true
      input.value=edit?list.name:''
      input.setAttribute('aria-label',input.placeholder)
      const ok=btn('Salvar',null,'pq-primary')
      ok.type='submit'
      form.onsubmit=e=>{
        e.preventDefault()
        const name=input.value.trim()
        if(!name)return
        run(async()=>{
          const id=edit?list.id:uuid()
          const changes=[{type:edit?'rename':'create',name,list:id}]
          if(!edit && current)changes.push({type:'add',list:id,item:uuid(),work:current})
          await save(changes)
          if(!edit)choose(id)
          render()
        })
      }
      form.append(input,ok,btn('×',()=>render(),'pq-icon','Cancelar'))
      modes.replaceWith(form)
      input.focus()
    }
    modes.append(picker,btn('+ Nova',()=>nameForm(false)))
    panel.append(header,modes)
    if(message)panel.append(el('p','pq-warning',message))
    if(current || list){
      const actions=el('div','pq-line pq-actions')
      const label=el('label'), toggle=el('input')
      toggle.type='checkbox'
      toggle.checked=list?list.auto:get(auto)==='1'
      toggle.onchange=()=>run(async()=>{
        if(list)await save([{type:'auto',value:toggle.checked}])
        else put(auto,toggle.checked?'1':'0')
      })
      label.append(toggle,'Avanço automático')
      actions.append(label)
      if(list){
        actions.append(btn('Editar',()=>nameForm(true),'','Renomear playlist'),btn('Excluir',()=>{
          actions.replaceChildren(el('span','','Excluir só a playlist?'),btn('Excluir',()=>run(async()=>{
            const old=list.id
            await save([{type:'delete'}])
            if(active===old)choose('')
            resolve(current?'':lists[0]?.id);render()
          })),btn('Cancelar',()=>render()))
        }))
      }
      panel.append(actions)
    }
    function mutate(change,at){
      run(async()=>{
        await save([change])
        render('',false)
        dialog?.querySelectorAll('.pq-row')[Math.max(0,at)]?.scrollIntoView({block:'nearest'})
      })
    }
    function add(work,next=false){
      run(async()=>{
        const id=list?.id||uuid(), edits=[]
        if(!list){
          edits.push({type:'create',list:id,name:'Minha fila'})
          if(current)edits.push({type:'add',item:uuid(),list:id,work:current})
        }
        edits.push({type:'add',item:uuid(),list:id,work,before:next&&list?view.rows[view.idx+1]?.id:undefined})
        await save(edits)
        if(!current||view.rows[view.idx]?.work?.id===current.id)choose(id)
        render(next?'Adicionada a seguir.':'Adicionada ao fim.')
      })
    }
    function browse(){
      const search=el('input')
      search.type='search'
      search.placeholder='Buscar vídeo ou áudio'
      search.setAttribute('aria-label',search.placeholder)
      const top=el('div','pq-line')
      top.append(search,btn('Voltar',()=>render()))
      panel.replaceChildren(header,top,body)
      function results(){
        body.replaceChildren()
        const q=search.value.normalize('NFKC').toLowerCase().trim()
        const matches=works.filter(w=>w.title.normalize('NFKC').toLowerCase().includes(q))
        let offset=0
        const more=btn('Mostrar mais',append)
        function append(){
          more.remove()
          for(const work of matches.slice(offset,offset+50)){
            const row=el('div','pq-choice')
            const buttons=el('div','pq-line')
            buttons.append(btn('Tocar a seguir',()=>add(work,true)),btn('Adicionar ao fim',()=>add(work)))
            row.append(track(work,api.cover,()=>run(async()=>{
              if(!here(work)){close();api.transfer();return}
              if(list){
                const id=uuid()
                await save([{type:'add',item:id,work,before:view.rows[view.idx+1]?.id}])
                await launch(view.rows.find(r=>r.id===id))
              }else await launch({work})
            })),buttons)
            body.append(row)
          }
          offset+=50
          if(matches.length>offset)body.append(more)
        }
        append()
        if(!matches.length)body.append(el('p','','Nenhum vídeo ou áudio encontrado.'))
      }
      search.oninput=results
      results();search.focus()
    }
    const {rows,idx}=view
    if(rows.length){
      const label=idx>=0 ? (idx+1)+' / '+rows.length : String(rows.length)
      const locate=btn(label,()=>{
        const target=body.querySelector('[aria-current=true] .pq-track')
        target?.scrollIntoView({block:'center'})
        target?.focus({preventScroll:true})
      },'pq-count','Localizar na fila')
      locate.disabled=idx<0
      header.insertBefore(locate,header.lastChild)
    }
    if(list && rows[idx] && (!current||rows[idx].work?.id!==current.id)){
      const node=rows[idx]
      if(node.work)panel.append(btn(here(node.work)?'▶  Retomar playlist':'Obter pela rede local',()=>run(()=>launch(node)),'pq-primary'))
    }
    if(!rows.length)body.append(el('p','',works.length?'Escolha vídeos e áudios para montar sua playlist.':'Adicione um vídeo ou áudio à biblioteca.'))
    rows.forEach((row,i)=>{
      const line=el('div','pq-row')
      const w=row.work
      if(i===idx)line.setAttribute('aria-current','true')
      if(!list&&i&&row.part>rows[i-1].part+1&&rows[i-1].part)
        body.append(el('p','pq-gap','Falta a parte '+(rows[i-1].part+1)))
      if(i===idx||i===idx-1||i===idx+1)body.append(el('small','pq-kicker',i===idx?current&&current.id===w?.id?'Agora':'Retomar':i<idx?'Anterior':'A seguir'))
      const card=track(w,api.cover,()=>run(()=>launch(row)))
      if(w?.playback?.duration>0 && w.position>0){
        const meter=el('progress','pq-progress')
        meter.max=w.playback.duration
        meter.value=Math.min(w.position,meter.max)
        meter.setAttribute('aria-label','Progresso')
        card.querySelector('.pq-meta').append(meter)
      }
      if(!here(w)&&w)card.title='Obter pela rede local'
      if(row.ambiguous)card.querySelector('small').prepend((row.edition||'Conferir edição')+' · ')
      line.append(card)
      if(list){
        if(i)line.append(btn('↑',()=>mutate({type:'move',item:row.id,before:rows[i-1].id},i-1),'pq-icon','Subir'))
        if(i<rows.length-1)line.append(btn('↓',()=>mutate({type:'move',item:row.id,before:rows[i+2]?.id},i+1),'pq-icon','Descer'))
        line.append(btn('×',()=>mutate({type:'remove',item:row.id},i),'pq-icon','Retirar da fila'))
      }
      body.append(line)
    })
    panel.append(body)
    const foot=el('div','pq-line pq-foot')
    foot.append(btn('+ Adicionar',browse,'pq-primary','Adicionar à playlist'))
    if(current && (!list||rows[idx]?.work?.id===current.id)){
      for(const dir of [-1,1]){
        const step=btn(dir<0?'Anterior':'Próxima',()=>run(async()=>{
          const result=adjacent(view,dir)
          if(result.row)await launch(result.row)
          else render(result.reason)
        }))
        step.disabled=!rows[idx+dir]
        foot.append(step)
      }
    }
    panel.append(foot)
    dialog.replaceChildren(panel)
    if(focus || (current && idx>1))dialog.querySelector('[aria-current=true]')?.scrollIntoView({block:'center'})
  }
  function open(){cancel();api.pause?.();run(async()=>{await read();render()})}
  function skip(dir){
    cancel()
    run(async()=>{
      await read()
      if(disposed)return
      const result=adjacent(view,dir)
      if(!result.row){api.pause?.();render(result.reason)}
      else await launch(result.row)
    })
  }
  function ended(){
    if(disposed||dialog||toast||slept||sectionEnd||api.blocked())return
    cancel()
    const token=epoch
    run(async()=>{
      await read()
      if(token!==epoch||disposed||api.blocked())return
      const {row,reason,end,remote}=adjacent(view,1)
      if(end)return
      toast=el('div','pq-next')
      const label=el('small','','A seguir'), copy=el('div','pq-meta')
      copy.append(label,el('b','',row?.work?.title||reason))
      toast.append(copy,btn(row?'Reproduzir':remote?'Obter':'Ver fila',()=>{cancel();if(row)run(()=>launch(row));else if(remote)api.transfer();else render(reason)},'pq-primary'),btn('Cancelar',cancel))
      document.body.append(toast)
      stop=advanceClock({
        enabled:!!row&&(list?list.auto:get(auto)==='1'),
        blocked:()=>{if(disposed||api.blocked()){cancel();return true}return false},
        tick:n=>{label.textContent=!row?'Reprodução pausada':n?'A seguir em '+n+' s':'A seguir'},
        play:()=>run(()=>launch(row))
      })
    })
  }
  function sleep(value){
    clearTimeout(timer)
    slept=false
    sectionEnd=0
    until=value>0?Date.now()+value*60000:0
    if(value<0)sectionEnd=api.chapterEnd?.()||0
    else if(value>0)timer=setTimeout(()=>{cancel();api.pause();api.message('Timer concluído.')},value*60000)
    if(value<0&&!sectionEnd)api.message('Duração do capítulo indisponível.')
  }
  const check=()=>{if(sectionEnd && api.seconds()>=sectionEnd-.1){sectionEnd=0;slept=true;cancel();api.pause();api.message('Fim do capítulo.')}}
  const interval=current?.kind==='Escuta'?setInterval(check,250):null
  const keys=e=>{
    if(e.key==='Escape' && toast){cancel();e.preventDefault();return}
    if(!current||dialog||e.defaultPrevented||e.repeat||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||
      document.querySelector('[role=dialog],dialog[open],.minipop,#shade:not([hidden])')||
      e.target.closest?.('input,textarea,select,[contenteditable=true]'))return
    if(['PageUp','PageDown','MediaTrackNext','MediaTrackPrevious'].includes(e.key)){
      e.preventDefault()
      skip(['PageUp','MediaTrackPrevious'].includes(e.key)?-1:1)
    }
  }
  window.addEventListener('keydown',keys,true)
  return {open,skip,ended,cancel,resumed:()=>{slept=false;cancel()},sleep,remaining:()=>sectionEnd?-1:Math.max(0,until-Date.now()),visible:()=>!!dialog,
    dispose(){disposed=true;cancel();close();clearTimeout(timer);clearInterval(interval);window.removeEventListener('keydown',keys,true)}}
}
