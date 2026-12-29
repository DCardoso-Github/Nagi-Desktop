import { glyph } from './dossierView.js'
import { pageWindow, pager } from './catalogWindow.js'
import { dayAt, project, totals, uuid, sessionDay } from './collectionV2.js'

const escape = x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const opts=(rows,current)=>rows.map(v=>{
  const [k,label]=Array.isArray(v)?v:[v,v]
  return '<option value="'+escape(k)+'"'+(k===current?' selected':'')+'>'+escape(label)+'</option>'
}).join('')
const statuses=[['Planejada','Quero começar'],'Em andamento','Concluída','Pausada','Abandonada']
const types=['Vídeo','Novel','Mangá','Escuta']
const stateName=w=>w.status==='Planejada'?'Quero começar':w.estimatedFinish?'Concluída (estimativa)':w.status
const date=d=>d?d.split('-').reverse().join('/'):''
const fmt=n=>Math.round(n).toLocaleString('pt-BR')
const length=s=>s>=3600?Math.floor(s/3600)+' h '+Math.floor(s/60%60)+' min':s>=60?Math.floor(s/60)+' min '+s%60+' s':s+' s'
const metric=t=>[t.seconds && length(t.seconds), t.pages && fmt(t.pages)+' pág.',t.chars && fmt(t.chars)+' car.'].filter(Boolean).join(' · ') || 'Sem consumo medido'
const action=(a,t,style='')=>'<button type="button" class="'+style+'" data-cv="'+a+'">'+escape(t)+'</button>'
const split=t=>String(t||'').split(',').map(x=>x.trim()).filter(Boolean)
const group=w=>w.personal.group||w.adaptationId||w.details?.identity?.result?.key||w.identityKey||w.editionId||w.id
const input=(name,label,value='',attr='')=>'<label>'+label+'<input name="'+name+'" value="'+escape(value)+'" '+attr+'></label>'
const select=(name,label,values,value)=>'<label>'+label+'<select name="'+name+'">'+opts(values,value)+'</select></label>'
const check=(name,label,on)=>'<label class="cv-check"><input type="checkbox" name="'+name+'" '+(on?'checked':'')+'>'+label+'</label>'
const note=(k,v)=>'<label>Notas privadas<textarea rows="3" name="'+k+'" maxlength="5000">'+escape(v)+'</textarea></label>'
const statusOptions=[['','Todas as situações'],...statuses]
export const scopes=[['ready','Prontas'],['continue','Continuar'],['preparing','Preparando'],['remote','Em outro dispositivo']]
export function mountCollection(root,api,state={}){
  const works=api.works.map(w=>({...w,personal:w.personal||{},versions:w.versions||[]}))
  const sessions=api.sessions.flatMap(s=>{
    const day=sessionDay(s)
    return day ? [{...s,day}] : []
  })
  const byId=new Map(works.map(w=>[w.id,w]))
  const sessionsOf=w=>sessions.filter(s=>s.work===w.id)
  const today=dayAt(Date.now())
  const save=(ops,create=[])=>api.save({ops,create})
  let clock=Date.now()
  const op=(w,kind,data)=>({v:2,kind,work:w.id,id:uuid(),gen:w.generation||'',at:clock++,...data})
  const sameName=new Map()
  for(const w of works){
    const title=w.title.normalize('NFKC').trim()
    sameName.set(title,(sameName.get(title)||0)+1)
  }
  const conflict=w=>sameName.get(w.title.normalize('NFKC').trim())>1
  const dialog=document.createElement('dialog')
  dialog.className='cv cv-dialog'
  dialog.setAttribute('role','dialog')
  root.classList.add('cv')
  root.append(dialog)
  const section=document.createElement('section')
  root.append(section)
  const el=(sel,ctx=section)=>ctx.querySelector(sel)
  const on=(ctx,key,fn)=>{const b=el('[data-cv="'+key+'"]',ctx); if(b)b.onclick=fn}
  const close=()=>{dialog.close();api.close?.()}
  dialog.oncancel=e=>{e.preventDefault();close()}
  const poster=w=>{
    const url=api.cover(w) || api.catalogCover?.(w.personal?.cover)
    return '<span class="cv-art" aria-hidden="true">'+escape([...w.title][0])+(url?'<img loading="lazy" alt="" src="'+escape(url)+'">':'')+'</span>'
  }
  function modal(title,body,button,submit){
    dialog.innerHTML='<form><header><h2>'+escape(title)+'</h2><button type="button" aria-label="Fechar" data-cv="close">×</button></header><div class="cv-body">'+body+
      '</div><p role="alert"></p><footer>'+action('cancel','Cancelar')+'<button class="cv-main" type="submit">'+escape(button)+'</button></footer></form>'
    on(dialog,'cancel',close);on(dialog,'close',close)
    const form=el('form',dialog)
    form.onsubmit=async e=>{
      e.preventDefault()
      const button=el('[type=submit]',form)
      if(button.disabled)return
      button.disabled=true
      try {
        await submit(Object.fromEntries(new FormData(form)))
        close()
      }catch(error){
        el('[role=alert]',form).textContent=error.message||String(error)
      }finally{button.disabled=false}
    }
    if(!dialog.open)dialog.showModal()
    return form
  }
  function confirm(w,act,ids=[w.id]){
    const rows=sessions.filter(s=>ids.includes(s.work))
    const [title,info]={
      reset:['Zerar progresso',ids.length+' parte(s) · '+rows.length+' registro(s) · '+metric(totals(rows))+'. A posição, a conclusão e todo o consumo serão zerados em todos os dispositivos.'],
      archive:[w.archived?'Restaurar na coleção':'Retirar da coleção',w.archived?'A ficha voltará à biblioteca.':'O arquivo e o diário serão mantidos. A ficha ficará arquivada em Meu histórico.'],
      release:['Liberar espaço','Somente a cópia local será removida deste dispositivo. Você poderá importar o mesmo arquivo novamente.']
    }[act]
    modal(title,'<b>'+escape(w.title)+'</b><p>'+escape(info)+'</p><small>Os cartões, as revisões e os originais externos serão preservados.</small>',title,
      ()=>act==='release'?api.release(w):save([op(w,act,act==='archive'?{value:!w.archived}:{ids})]))
  }
  function profile(w){
    const p=w.personal,rows=sessionsOf(w),all=works.filter(a=>group(a)===group(w))
    const candidates=works.filter(a=>a!==w && a.kind===w.kind && !a.personal.linkTo && a.title.normalize('NFKC').trim()===w.title.normalize('NFKC').trim())
    const linkable=!works.some(a=>a.personal.linkTo===w.id)
    const link=linkable && (candidates.length||p.linkTo)?'<details><summary>Revisar vínculos</summary><small>Una apenas cópias da mesma parte e edição, com os mesmos tempos ou páginas. Os arquivos e registros originais serão mantidos. Para desfazer, escolha “Manter separada”.</small>'+
      select('linkTo','Compartilhar contagem de trechos',[['','Manter separada'],...candidates.map(a=>[a.id,[a.title,a.path?'Local':'Sem arquivo',a.edition,a.lastDay,a.id.slice(0,6)].filter(Boolean).join(' · ')])],p.linkTo)+
      '<output id="cv-merge"></output></details>':''
    const list=rows.map((s,i)=>action('edit'+i,(s.approx?'≈ ':'')+date(s.day)+' · '+(s.part||'')+' '+metric(s),'cv-entry')).join('')
    const form=modal('Minha coleção','<div class="cv-line">'+poster(w)+'<div><b lang="ja">'+escape(w.title)+'</b><small>'+escape(w.kind+' · '+(w.path?'Neste dispositivo':'Sem cópia local'))+'</small><small>'+escape(metric(totals(rows)))+'</small></div></div>'+
      '<div class="cv-fields">'+select('status','Situação',statuses,w.status)+select('effort','Esforço',['','Tranquilo','Adequado','Difícil'],p.effort)+
      input('score','Nota pessoal',p.score??w.rating??'','type="number" min="0" max="10" step="0.1" placeholder="0 a 10"')+input('level','Nível',p.level,'maxlength="40" placeholder="Ex. N2"')+
      input('lists','Listas',p.lists,'maxlength="300" placeholder="Separe por vírgula"')+input('tags','Etiquetas',p.tags,'maxlength="300" placeholder="Separe por vírgula"')+'</div>'+
      check('favorite','Favorita',p.favorite)+note('notes',p.notes??w.notes??'')+
      (w.versions.length?'<details><summary>Notas anteriores</summary>'+w.versions.map(t=>'<p>'+escape(t)+'</p>').join('')+'</details>':'')+
      '<div class="cv-row">'+action('record','Registrar progresso')+(api.open?action('open','Ver ficha'):'')+'</div>'+
      link+(list?'<details><summary>Diário · '+rows.length+'</summary>'+list+'</details>':'')+
      '<details><summary>Gerenciar obra</summary><div class="cv-row">'+action('archive',w.archived?'Restaurar na coleção':'Retirar da coleção')+
      (api.canRelease(w)?action('release','Liberar espaço'):'')+action('reset',all.length>1?'Zerar esta parte':'Zerar progresso','cv-danger')+
      (all.length>1?action('all','Zerar obra completa ('+all.length+')','cv-danger'):'')+'</div></details>',
      'Salvar alterações',({status,effort,score,level,lists,tags,favorite,notes,linkTo})=>save([op(w,'personal',{status,data:{effort,score,level,lists,tags,favorite:!!favorite,notes,...(linkTo!=null?{linkTo}:{})}})]))
    if(link){
      const choice=el('[name=linkTo]',form)
      choice.onchange=()=>{
        const selected=byId.get(choice.value)
        const all=selected?[...rows,...sessionsOf(selected)]:rows
        const projected=project([{id:w.id}],all.map(r=>({...r,work:w.id,gen:''})),{}).sessions
        el('#cv-merge',form).textContent=selected?'Juntas · '+metric(totals(projected)):'Contagem independente'
      }
      choice.onchange()
    }
    on(form,'open',()=>{close();api.open(w)})
    on(form,'record',()=>entry(w))
    for(const k of ['archive','reset','release'])on(form,k,()=>confirm(w,k))
    on(form,'all',()=>confirm(w,'reset',all.map(a=>a.id)))
    rows.forEach((s,i)=>on(form,'edit'+i,()=>entry(w,s)))
  }
  function entry(work,old){
    const before=work?sessionsOf(work):[]
    const range=old?.ranges?.[0]
    const original=old?.pageRange
    let chosen
    const details=old?'<small>Antes · '+escape([date(old.day),old.part,metric(old),old.note].filter(Boolean).join(' · '))+'</small>':''
    const field=old?.legacy?input('seconds','Duração registrada em segundos',old.seconds??'','type="number" min="0" max="86400"'):
      '<div class="cv-fields">'+input('from','De',original?original[0]+1:range?range[0]/1000:'','type="number" min="0" step="0.001" max="864000"')+
      input('to','Até',original?original[1]:range?range[1]/1000:'','type="number" min="0" step="0.001" max="864000"')+'</div><small id="cv-units"></small>'
    function changes(v){
      const pages=(work?.kind||v.format)==='Mangá'
      const stamp=old&&v.day===old.day?old.stamp:new Date(v.day+'T12:00:00').getTime()
      const patch={stamp,offset:old&&stamp===old.stamp?old.offset:new Date(stamp).getTimezoneOffset(),part:v.part.trim(),note:v.note,approx:!!v.approx,complete:!!v.complete}
      if(old?.legacy){
        patch.seconds=v.seconds===''?null:+v.seconds
        if(old.listening!=null)patch.listening=Math.min(old.listening,patch.seconds||0)
      }else{
        const a=+v.from,b=+v.to
        if(v.from!==''||v.to!==''){
          if(v.to===''||b<a||(!pages&&b===a)||(pages&&(!Number.isInteger(a)||!Number.isInteger(b)||a<1)))throw Error('Confira os limites do intervalo.')
          if(pages)patch.pageRange=[a-1,b]
          else patch.ranges=[[Math.round(a*1000),Math.round(b*1000)],...(old?.ranges?.slice(1)||[])]
        }else {patch.ranges=old?.ranges?.slice(1)||[];patch.pageRange=null}
      }
      return patch
    }
    const form=modal(old?'Editar registro':work?'Registrar progresso':'Registrar sem arquivo',
      (work?'<b lang="ja">'+escape(work.title)+'</b>':select('format','Formato',types,'Vídeo')+
        '<div class="cv-search">'+input('title','Título','','required maxlength="250"')+action('search','Buscar')+'</div><div class="cv-results" role="status"></div>'+
        '<div class="cv-fields">'+select('unit','Parte',['Obra completa','Temporada','Episódio','Volume'])+input('numbers','Número ou intervalo','','placeholder="Ex. 1–12" maxlength="12"')+'</div>'+
        select('status','Situação',statuses,'Planejada'))+
      details+'<div class="cv-fields">'+input('day','Data',old?.day||today,'required type="date" min="1900-01-01" max="'+today+'"')+
      input('part','Parte ou trecho',old?.part,'maxlength="120" placeholder="Opcional"')+'</div>'+
      '<div class="cv-row">'+check('approx','Data aproximada',old?.approx)+check('complete','Concluída',old?.complete)+'</div>'+
      field+note('note',old?.note)+'<output></output>'+(old?action('remove','Remover do histórico','cv-danger'):''),
      old?'Salvar registro':'Registrar',async v=>{
        const patch=changes(v)
        if(work)return save([old?op(work,'edit',{target:old.id,patch}):op(work,'entry',patch)])
        const title=v.title.trim()
        if(!title)throw Error('Informe um título.')
        const create=[],ops=[],unit={Temporada:'期',Episódio:'話',Volume:'巻'}[v.unit]
        const match=v.numbers.trim().match(/^(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?$/)
        if(unit&&!match)throw Error('Informe uma parte ou um intervalo.')
        const start=unit?+match[1]:1,end=unit?+(match[2]||match[1]):1
        if(end<start||end-start>499)throw Error('Confira o intervalo de até 500 partes.')
        const catalog=chosen?.key?String(chosen.provider)+'-'+String(chosen.key):''
        const series=catalog||uuid()
        for(let n=start;n<=end;n++){
          const name=title+(unit?' 第'+n+unit:'')
          const existing=catalog&&works.find(w=>w.personal.group===series && w.title===name && w.kind===v.format)
          const w=existing||{id:uuid(),title:name,kind:v.format}
          if(!existing)create.push(w)
          const status=patch.complete?'Concluída':v.status
          ops.push(op(w,'personal',{status,data:{group:series,catalog,cover:chosen?.cover||'',registered:v.day}}))
          if(status!=='Planejada')ops.push(op(w,'entry',{...patch,complete:status==='Concluída'}))
        }
        return save(ops,create)
      })
    const after=patch=>{
      const rows=before.filter(s=>s!==old)
      if(patch)rows.push({...old,...patch,id:old?.id||'preview',work:work?.id||'preview'})
      return metric(totals(project([{id:work?.id||'preview'}],rows.map(r=>({...r,gen:''})),{}).sessions))
    }
    const preview=()=>{
      const v=Object.fromEntries(new FormData(form))
      if(!old?.legacy)el('#cv-units',form).textContent=(work?.kind||v.format)==='Mangá'?'Páginas, incluindo a última.':'Segundos na linha do tempo. Deixe em branco se não souber.'+(old?.ranges?.length>1?' Editando o primeiro intervalo. Os demais serão preservados.':'')
      try{el('output',form).textContent=!work&&v.status==='Planejada'&&!v.complete?'Sem consumo enquanto estiver planejada.':'Após salvar · '+date(v.day)+' · '+after(changes(v))}
      catch(e){el('output',form).textContent=e.message}
    }
    if(!work){
      const box=el('.cv-results',form),title=el('[name=title]',form),format=el('[name=format]',form)
      let serial=0
      title.oninput=format.onchange=()=>{serial++;chosen=null;box.replaceChildren()}
      on(form,'search',async()=>{
        const ticket=++serial
        if(!title.value.trim())return title.focus()
        box.textContent='Buscando…'
        try{
          const matches=await api.search(title.value.trim(),format.value)
          if(ticket!==serial)return
          box.textContent=matches.length?'':'Nenhum resultado. Você pode registrar manualmente.'
          for(const item of matches.slice(0,12)){
            const b=document.createElement('button')
            b.type='button'
            b.textContent=[item.title,item.year,item.provider].filter(Boolean).join(' · ')
            const url=api.catalogCover?.(item.cover)
            if(url){
              const img=document.createElement('img')
              img.src=url;img.alt='';img.width=40;img.loading='lazy';b.prepend(img)
            }
            b.onclick=()=>{title.value=item.title;chosen=item;box.textContent=b.textContent}
            box.append(b)
          }
        }catch{if(ticket===serial)box.textContent='Catálogo indisponível. Você pode registrar manualmente.'}
      })
    }
    form.oninput=preview
    preview()
    on(form,'remove',()=>modal('Remover do histórico','<b>'+escape(work.title)+'</b><p>'+date(old.day)+' · '+escape(metric(old))+'</p><small>Após remover · '+escape(after(null))+'</small>','Confirmar remoção',()=>save([op(work,'remove',{target:old.id})])))
  }
  function render(){
    const mode=state.mode||'Estante'
    const listKeys=[...new Set(works.flatMap(w=>split(w.personal.lists)))]
    const tabNames=api.embedded?[]:['Estante','Diário','Calendário']
    section.innerHTML='<div class="cv-row cv-between"><div class="cv-tabs">'+tabNames.map((t,i)=>action('tab'+i,t,mode===t?'is-current':'')).join('')+'</div>'+
      '</div>'+
      '<div class="cv-filterbar">'+input('search','Buscar',state.search,'type="search" placeholder="Título, etiqueta ou nota"')+
      select('status','Situação',statusOptions,state.status)+action('filters',state.filters?'Menos filtros':'Mais filtros',(state.kind||state.list||state.level||state.year||state.month)?'is-current':'')+action('new','＋ Registrar sem arquivo','cv-main')+'</div><div class="cv-filters" '+(state.filters?'':'hidden')+'>'+select('kind','Formato',[['','Todos'],...new Set(works.map(w=>w.kind))],state.kind)+
      select('list','Coleção',[['','Todas'],['*','Favoritas'],['!','Arquivadas'],['?','Revisar vínculos'],...listKeys],state.list)+
      select('level','Nível',[['','Todos'],...new Set(works.map(w=>w.personal.level).filter(Boolean))],state.level)+
      select('year','Ano',[['','Todos'],...new Set(sessions.map(s=>s.day.slice(0,4)))],state.year)+
      select('month','Mês',[['','Todos'],...Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),new Date(2020,i,1).toLocaleString('pt-BR',{month:'short'})])],state.month)+'</div>'+
      '<div class="cv-heading"><div class="cv-summary" role="status"></div><nav class="im-pager" aria-label="Páginas da coleção"></nav></div><div class="cv-content"></div>'
    on(section,'new',()=>entry())
    on(section,'filters',()=>{state.filters=!state.filters;render()})
    tabNames.forEach((t,i)=>on(section,'tab'+i,()=>{state.mode=t;render()}))
    for(const field of section.querySelectorAll('input,select'))field.onchange=field.oninput=()=>{state[field.name]=field.value;delete state.story;state.pages={};state.chosenDay='';draw()}
    draw()
  }
  const columns=()=>Math.max(2,Math.min(8,Math.floor((section.clientWidth+20)/193)))
  let cols=columns()
  function draw(){
    const content=el('.cv-content'),mode=state.mode||'Estante'
    const dated=sessions.filter(s=>(!api.fromDay||s.day>=api.fromDay)&&(!state.year||s.day.startsWith(state.year))&&(!state.month||s.day.slice(5,7)===state.month))
    const ids=new Set(dated.map(s=>s.work))
    const filtered=works.filter(w=>{
      const p=w.personal
      return (!state.search||[w.title,api.stories?.get(w.id)?.title,p.tags,p.notes,p.lists].join(' ').toLowerCase().includes(state.search.trim().toLowerCase()))
        && (!state.status||w.status===state.status) && (!state.kind||w.kind===state.kind)
        && (!state.level||p.level===state.level) && ((!state.year&&!state.month&&!api.fromDay)||ids.has(w.id))
        && (!state.list || (state.list==='*'?p.favorite:state.list==='!'?w.archived:state.list==='?'?conflict(w)||w.personal.linkTo:split(p.lists).includes(state.list)))
    }).sort((a,b)=>(b.lastDay||'').localeCompare(a.lastDay||'')||b.changed-a.changed)
    const shown=new Set(filtered.map(w=>w.id))
    const rows=dated.filter(s=>shown.has(s.work))
    const summary=el('.cv-summary')
    const shelf=mode==='Estante'
    const calendar=mode==='Calendário'
    const titleDay=key=>new Date(key+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric'})
    const byDay=new Map()
    rows.forEach((s,i)=>{
      if(!byDay.has(s.day))byDay.set(s.day,[])
      byDay.get(s.day).push(i)
    })
    const plural=(n,one,many=one+'s')=>fmt(n)+' '+(n===1?one:many)
    const rollup=indices=>metric(totals(indices.map(i=>rows[i])))
    const dayInfo=key=>'<div class="cv-day-info"><b>'+titleDay(key)+'</b><small>'+plural(byDay.get(key).length,'registro')+' · '+rollup(byDay.get(key))+'</small></div>'
    const sessionLine=i=>{
      const s=rows[i],w=byId.get(s.work)
      const time=new Date(s.stamp-(s.offset??new Date(s.stamp).getTimezoneOffset())*60000).toISOString().slice(11,16)
      const hint=[s.manual?'Registro manual':time,w?.kind,s.part,s.note!=='Imersão no aplicativo'&&s.note].filter(Boolean).join(' · ')
      return '<button type="button" class="cv-record" data-log="'+i+'" title="Editar registro">'+(w?poster(w):'')+
        '<span><strong lang="ja">'+escape(w?.title||s.title)+'</strong><small>'+escape(hint)+'</small></span>'+
        '<b>'+(s.approx?'≈ ':'')+metric(s)+'</b>'+glyph('right')+'</button>'
    }
    content.className='cv-content '+(shelf?'cv-rack':calendar?'cv-journal cv-month':'cv-timeline')
    content.innerHTML=''
    summary.textContent=plural(byDay.size,'dia ativo','dias ativos')+' · '+plural(rows.length,'registro')+' · '+metric(totals(rows))
    state.pages??={}
    function range(count,size,key=mode){
      const view=pageWindow(count,state.pages[key],size)
      state.pages[key]=view.start
      pager(el('.im-pager'),view,at=>{state.pages[key]=at;draw()})
      return view
    }
    if(calendar){
      const keys=[...byDay.keys()].sort().reverse()
      const months=[...new Set(keys.map(d=>d.slice(0,7)))]
      const month=months[range(months.length,1).start]
      if(month){
        const days=keys.filter(key=>key.startsWith(month))
        const selected=days.includes(state.chosenDay)?state.chosenDay:days[0]
        const first=new Date(month+'-01T12:00:00')
        const last=new Date(first.getFullYear(),first.getMonth()+1,0).getDate()
        const peak=Math.max(1,...days.map(k=>totals(byDay.get(k).map(i=>rows[i])).seconds))
        let grid=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(d=>'<small>'+d+'</small>').join('')+'<span></span>'.repeat(first.getDay())
        for(let d=1;d<=last;d++){
          const key=month+'-'+String(d).padStart(2,'0'),indices=byDay.get(key)
          if(!indices){grid+='<span>'+d+'</span>';continue}
          const label=titleDay(key)+' · '+rollup(indices)
          const ratio=totals(indices.map(i=>rows[i])).seconds/peak
          grid+='<button type="button" data-day="'+key+'" style="--density:'+Math.round(11+ratio*28)+'%" aria-pressed="'+(key===selected)+'" aria-label="'+label+'" title="'+label+'">'+d+'</button>'
        }
        content.innerHTML='<article><div class="cv-month-grid"><h3>'+first.toLocaleDateString('pt-BR',{month:'long',year:'numeric'})+'</h3>'+
          '<small>'+plural(days.length,'dia ativo','dias ativos')+' · '+rollup(days.flatMap(k=>byDay.get(k)))+'</small><div class="cv-days">'+grid+'</div></div>'+
          '<div class="cv-day-panel"><div aria-live="polite"></div><div class="cv-date-rows" tabindex="0" aria-label="Registros do dia"></div></div></article>'
        const displayDay=key=>{
          state.chosenDay=key
          el('.cv-day-panel > div').innerHTML=dayInfo(key)
          const list=el('.cv-date-rows')
          list.innerHTML=byDay.get(key).map(sessionLine).join('')
          list.scrollTop=0
          content.querySelectorAll('[data-day]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===key)))
        }
        displayDay(selected)
        el('.cv-days').onclick=e=>{
          const day=e.target.closest('[data-day]')?.dataset.day
          if(day)displayDay(day)
        }
      }
    } else if(!shelf){
      const {start,end}=range(rows.length,7)
      // A day can continue on the next page. Keep its totals independent of pagination.
      for(const [key,indices] of byDay){
        const visible=indices.filter(i=>i>=start&&i<end)
        if(!visible.length)continue
        content.insertAdjacentHTML('beforeend','<section class="cv-day-block">'+dayInfo(key)+'<div>'+visible.map(sessionLine).join('')+'</div></section>')
      }
    } else {
      // A single poster per story. The filter narrows the visible parts, never the
      // scope of the season completion action.
      const groups=new Map()
      for(const w of filtered){
        const story=api.stories?.get(w.id)
        const key=story?.key??w.id
        if(groups.has(key))continue
        const parts=story?.parts??[{work:w}]
        const matching=parts.filter(p=>shown.has(p.work.id))
        groups.set(key,{story,parts,matching,w,key})
      }
      const current=groups.get(state.story)
      const cards=[...groups.values()]
      cols=columns()
      content.style.setProperty('--columns',cols)
      const unit=story=>story?.format==='Anime'?'episódio':story?.format==='Filmes'?'filme':
        story?.axis==='chapter'||story?.format==='Escuta'?'capítulo':['Mangá','Novel'].includes(story?.format)?'volume':'parte'
      const rack=el('.cv-rack')
      const artwork=(work,badge,title,hint,percent,attrs)=>{
        const label=escape(title)
        return '<button type="button" class="cv-card" '+attrs+' title="'+label+'"><span class="cv-visual">'+poster(work)+
          '<span class="cv-format">'+escape(badge)+'</span>'+(percent===100?'<i>'+glyph('check')+'</i>':'')+
          (percent?'<span class="cv-fraction" style="width:'+percent+'%"></span>':'')+'</span><strong lang="ja">'+label+'</strong><small>'+escape(hint)+'</small></button>'
      }
      const fraction=w=>w.status==='Concluída'?100:w.position>0&&w.playback?.duration>0?Math.min(99,100*w.position/w.playback.duration):0
      const single=w=>artwork(w,w.kind,w.title,[stateName(w),w.status!=='Concluída'&&w.progress].filter(Boolean).join(' · '),fraction(w),'data-item="'+escape(w.id)+'"')
      if(!current){
        summary.textContent=plural(cards.length,'obra')+' · '+plural(rows.length,'registro')+' · '+metric(totals(rows))
        const {start,end}=range(cards.length,cols*2)
        rack.innerHTML=cards.slice(start,end).map(({story,w,matching,parts},i)=>{
          if(parts.length===1)return single(w)
          const done=matching.filter(p=>p.work.status==='Concluída').length
          const seasons=new Set(matching.map(p=>p.season||1))
          const badge=story.format==='Anime'&&seasons.size>1?plural(seasons.size,'temporada'):story.format
          const label=done+' de '+plural(matching.length,unit(story))
          const art=matching.find(p=>api.cover(p.work))?.work||w
          return artwork(art,badge,story.title,label,done*100/matching.length,'data-story="'+(start+i)+'"')
        }).join('')
        rack.querySelectorAll('[data-story]').forEach(b=>b.onclick=()=>{
          const {key,w,matching}=cards[b.dataset.story]
          state.story=key
          state.season=matching.find(p=>p.work.id===w.id)?.season||1
          state.pages.parts=0
          draw()
          el('[data-cv=up]')?.focus({preventScroll:true})
        })
      }else{
        const {story,parts,matching}=current
        const anime=story.format==='Anime'
        const seasons=[...new Set(matching.map(p=>p.season||1))]
        const n=seasons.includes(state.season)?state.season:seasons[0]
        const inSeason=p=>!anime||(p.season||1)===n
        const list=matching.filter(inSeason)
        const episodes=parts.filter(inSeason).map(p=>p.work)
        const pending=episodes.filter(w=>w.status!=='Concluída')
        const estimated=episodes.filter(w=>w.estimatedFinish).length
        const counter=episodes.length-pending.length+' de '+plural(episodes.length,unit(story))+(estimated?' · '+estimated+' por estimativa':'')
        const visibleIds=new Set(list.map(p=>p.work.id))
        const activity=rows.filter(s=>visibleIds.has(s.work))
        summary.textContent=plural(list.length,unit(story))+' · '+plural(activity.length,'registro')+' · '+metric(totals(activity))
        const {start,end}=range(list.length,cols*2,'parts')
        const show=byId.get(list[0].work.id)
        rack.innerHTML='<div class="cv-collection-head">'+action('up','‹ Estante')+
          '<span><b lang="ja">'+escape(story.title)+'</b><small>'+counter+'</small></span>'+
          (anime?'<select aria-label="Temporada">'+opts(seasons.map(v=>[v,'Temporada '+v]),n)+'</select>':'')+
          (api.open?action('sheet','Ver ficha'):'')+
          (anime&&pending.length&&api.save?'<button type="button" class="cv-main" data-confirm-season>Concluir temporada</button>':'')+'</div>'+
          list.slice(start,end).map(({work,number})=>{
            const w=byId.get(work.id)
            const badge=number&&story.format!=='Filmes'?unit(story).replace(/^./,s=>s.toUpperCase())+' '+number:w.kind
            return artwork(w,badge,w.title,[stateName(w),w.status!=='Concluída'&&w.progress].filter(Boolean).join(' · '),fraction(w),'data-item="'+escape(w.id)+'"')
          }).join('')
        on(rack,'up',()=>{
          delete state.story
          draw()
          el('[data-story="'+cards.indexOf(current)+'"]')?.focus({preventScroll:true})
        })
        on(rack,'sheet',()=>api.open(show))
        const picker=el('.cv-collection-head select')
        if(picker)picker.onchange=()=>{state.season=+picker.value;state.pages.parts=0;draw();el('.cv-collection-head select').focus()}
        const finish=el('[data-confirm-season]')
        if(finish)finish.onclick=()=>modal('Concluir temporada','<b lang="ja">'+escape(story.title)+'</b><p>Temporada '+escape(n)+' · '+episodes.length+
          ' episódios na coleção</p><p>'+(pending.length===1?'Marcar o episódio pendente como concluído?':'Marcar os '+pending.length+' episódios pendentes como concluídos?')+' As posições, as datas e o tempo de imersão serão preservados.</p>'+
          '<details><summary>Conferir episódios</summary>'+pending.map(w=>'<p lang="ja">'+escape(w.title)+'</p>').join('')+'</details>',
          'Confirmar conclusão',()=>save(pending.map(w=>op(w,'personal',{status:'Concluída',data:{}}))))
      }
    }
    if(!content.children.length)content.innerHTML='<div class="cv-empty"><b>'+(!works.length?'Sua estante começa aqui':'Nenhum registro para exibir')+'</b><small>Registre uma obra sem arquivo ou ajuste os filtros da coleção.</small></div>'
    content.onclick=e=>{
      const b=e.target.closest('button')
      if(b?.dataset.item)profile(byId.get(b.dataset.item))
      if(b?.dataset.log!=null){
        const s=rows[b.dataset.log]
        entry(byId.get(s.work),s)
      }
    }
  }
  if(api.edit)entry(byId.get(api.edit.work),api.edit)
  else {
    render()
    if(state.showProfile && byId.has(state.showProfile))profile(byId.get(state.showProfile))
    delete state.showProfile
  }
  const resize=new ResizeObserver(()=>{
    if(section.isConnected && columns()!==cols && (state.mode||'Estante')==='Estante')draw()
  })
  if(!api.edit)resize.observe(section)
  return ()=>{resize.disconnect();dialog.close();root.replaceChildren()}
}
