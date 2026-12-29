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
      '<div class="cv-seasons"></div><div class="cv-heading"><div class="cv-summary" role="status"></div><nav class="im-pager" aria-label="Páginas da coleção"></nav></div><div class="cv-content"></div>'
    on(section,'new',()=>entry())
    on(section,'filters',()=>{state.filters=!state.filters;render()})
    tabNames.forEach((t,i)=>on(section,'tab'+i,()=>{state.mode=t;render()}))
    for(const field of section.querySelectorAll('input,select'))field.onchange=field.oninput=()=>{state[field.name]=field.value;state.pages={};state.chosenDay='';draw()}
    draw()
  }
  function draw(){
    const content=el('.cv-content'),mode=state.mode||'Estante'
    const dated=sessions.filter(s=>(!api.fromDay||s.day>=api.fromDay)&&(!state.year||s.day.startsWith(state.year))&&(!state.month||s.day.slice(5,7)===state.month))
    const ids=new Set(dated.map(s=>s.work))
    const filtered=works.filter(w=>{
      const p=w.personal
      return (!state.search||[w.title,p.tags,p.notes,p.lists].join(' ').toLowerCase().includes(state.search.trim().toLowerCase()))
        && (!state.status||w.status===state.status) && (!state.kind||w.kind===state.kind)
        && (!state.level||p.level===state.level) && ((!state.year&&!state.month&&!api.fromDay)||ids.has(w.id))
        && (!state.list || (state.list==='*'?p.favorite:state.list==='!'?w.archived:state.list==='?'?conflict(w)||w.personal.linkTo:split(p.lists).includes(state.list)))
    }).sort((a,b)=>(b.lastDay||'').localeCompare(a.lastDay||'')||b.changed-a.changed)
    const shown=new Set(filtered.map(w=>w.id))
    const rows=dated.filter(s=>shown.has(s.work))
    el('.cv-summary').textContent=filtered.length+' na coleção  ·  '+rows.length+' registros  ·  '+metric(totals(rows))
    const milestones=el('.cv-seasons')
    if(mode==='Estante' && api.stories){
      const seasons=new Map()
      for(const w of filtered){
        const story=api.stories.get(w.id)
        if(!story || seasons.has(story) || story.format!=='Anime')continue
        const bins=new Map()
        for(const {season,work} of story.parts){
          const n=season||1
          if(!bins.has(n))bins.set(n,[])
          bins.get(n).push(work)
        }
        seasons.set(story,bins)
      }
      const highlights=[]
      const hasRecord=new Set(sessions.map(s=>s.work))
      for(const [story,bins] of seasons)for(const [n,episodes] of bins){
        if(episodes.length<2)continue
        const started=episodes.filter(w=>w.status==='Concluída'||w.position>0||hasRecord.has(w.id))
        if(!started.length)continue
        const pending=episodes.filter(w=>w.status!=='Concluída')
        const seen=episodes.length-pending.length
        const estimated=episodes.filter(w=>w.estimatedFinish).length
        const label=!pending.length?'Concluídos na coleção':'Em andamento'
        const last=started.reduce((a,w)=>w.lastDay>a?w.lastDay:a,'')
        highlights.push({story,n,episodes,pending,seen,estimated,started:started.length,label,last})
      }
      highlights.sort((a,b)=>b.last.localeCompare(a.last))
      milestones.innerHTML=highlights.map(({story,n,episodes,pending,seen,estimated,started,label},i)=>
        '<article><button type="button" data-season="'+i+'">'+poster(episodes[0])+'<span><small>'+label+' · T'+escape(n)+'</small><strong lang="ja">'+escape(story.title)+'</strong><small>'+
        (pending.length?started+' de '+episodes.length+' episódios iniciados · '+seen+' concluídos':'✓ '+episodes.length+' episódios')+(estimated?' · '+estimated+' por estimativa':'')+'</small></span></button>'+
        (pending.length && api.save?'<button type="button" class="cv-finish" data-confirm-season="'+i+'">Concluir temporada</button>':'')+'</article>').join('')
      milestones.querySelectorAll('[data-season]').forEach((b,i)=>b.onclick=()=>api.open?.(highlights[i].episodes[0]))
      milestones.querySelectorAll('[data-confirm-season]').forEach(b=>b.onclick=()=>{
        const {story,n,pending,episodes}=highlights[b.dataset.confirmSeason]
        modal('Concluir temporada','<b lang="ja">'+escape(story.title)+'</b><p>Temporada '+escape(n)+' · '+episodes.length+
          ' episódios na coleção</p><p>'+(pending.length===1?'Marcar o episódio pendente como concluído?':'Marcar os '+pending.length+' episódios pendentes como concluídos?')+' As posições, as datas e o tempo de imersão serão preservados.</p>'+
          '<details><summary>Conferir episódios</summary>'+pending.map(w=>'<p lang="ja">'+escape(w.title)+'</p>').join('')+'</details>',
          'Confirmar conclusão',()=>save(pending.map(w=>op(w,'personal',{status:'Concluída',data:{}}))))
      })
    }
    const card=(w,i)=>{
      const p=w.personal
      const rating=p.score!==''&&p.score!=null?p.score:w.rating||null
      const meta=[w.kind,w.archived?'Arquivada':w.path?'Local':'Sem arquivo',p.level].filter(Boolean)
      const personal=[rating!=null?rating+'/10':'',p.effort,w.lastPart||w.progress].filter(Boolean)
      const dates=[w.firstDay&&'Início '+date(w.firstDay),w.lastDay&&(w.completed?'Conclusão ':'Última atividade ')+date(w.completed||w.lastDay)].filter(Boolean)
      return '<button type="button" class="cv-card" data-index="'+i+'">'+poster(w)+'<span><small>'+escape(meta.join(' · '))+'</small><strong lang="ja">'+escape(w.title)+'</strong><em>'+
        escape((p.favorite?'★ ':'')+stateName(w)+(p.linkTo?' · Vinculada':''))+'</em><small>'+escape(personal.join(' · '))+'</small><small>'+escape(dates.join(' · '))+'</small>'+
        (p.notes?'<small class="cv-notes">'+escape(p.notes)+'</small>':'')+'</span></button>'
    }
    const line=(s,i)=>'<button type="button" class="cv-entry" data-log="'+i+'"><small>'+(s.approx?'≈ ':'')+date(s.day)+'</small><span><strong lang="ja">'+escape(byId.get(s.work)?.title)+'</strong><small>'+escape([s.part,s.note,s.complete?'Concluída':''].filter(Boolean).join(' · '))+'</small></span><em>'+escape(metric(s))+'</em></button>'
    content.className='cv-content '+(mode==='Estante'?'cv-shelf':'cv-journal')
    state.pages??={}
    const range=(count,size)=>{
      const view=pageWindow(count,state.pages[mode],size)
      state.pages[mode]=view.start
      pager(el('.im-pager'),view,at=>{state.pages[mode]=at;draw()})
      return view
    }
    if(mode==='Calendário'){
      const months=new Map()
      rows.forEach((s,i)=>{
        const m=s.day.slice(0,7)
        if(!months.has(m))months.set(m,new Map())
        const days=months.get(m),d=+s.day.slice(8)
        if(!days.has(d))days.set(d,[])
        days.get(d).push(i)
      })
      const {start,end}=range(months.size,1)
      content.innerHTML=[...months].sort(([a],[b])=>b.localeCompare(a)).slice(start,end).map(([m,days])=>{
        const [y,n]=m.split('-').map(Number)
        const month=new Date(y,n-1,1)
        const day=state.chosenDay?.startsWith(m+'-') ? Number(state.chosenDay.slice(8)) : 0
        const latest=days.has(day) ? day : Math.max(...days.keys())
        const title=month.toLocaleString('pt-BR',{month:'long',year:'numeric'})
        const summary=metric(totals([...days.values()].flat().map(i=>rows[i])))
        const grid=Array.from({length:new Date(y,n,0).getDate()},(_,i)=>{
          const d=i+1, ids=days.get(d)
          if(!ids)return '<span>'+d+'</span>'
          const label='Dia '+d+' · '+ids.length+(ids.length===1?' registro':' registros')+' · '+metric(totals(ids.map(j=>rows[j])))
          return '<button type="button" title="'+label+'" aria-label="'+label+'" aria-pressed="'+(d===latest)+'" data-day="'+ids.join(',')+'">'+d+'</button>'
        }).join('')
        return '<article><h3>'+title+'</h3><small>'+days.size+(days.size===1?' dia':' dias')+' · '+summary+'</small><div class="cv-days">'+
          [...'DSTQQSS'].map(d=>'<small>'+d+'</small>').join('')+'<span></span>'.repeat(month.getDay())+grid+'</div>'+
          '<div class="cv-date-rows" aria-live="polite">'+days.get(latest).map(i=>line(rows[i],i)).join('')+'</div></article>'
      }).join('')
    }else{
      const shelf=mode==='Estante'
      const list=shelf?filtered:rows
      const {start,end}=range(list.length,section.clientWidth<600?4:shelf?8:7)
      const renderRow=shelf?card:line
      content.innerHTML=list.slice(start,end).map((item,i)=>renderRow(item,start+i)).join('')
    }
    if(!content.children.length)content.innerHTML='<div class="cv-empty"><b>'+(!works.length?'Sua estante começa aqui':'Nenhum registro para exibir')+'</b><small>Registre uma obra sem arquivo ou ajuste os filtros da coleção.</small></div>'
    content.onclick=e=>{
      const b=e.target.closest('button')
      if(!b)return
      const {index,log,day}=b.dataset
      if(index!=null)profile(filtered[index])
      if(log!=null)entry(byId.get(rows[log].work),rows[log])
      if(day){
        state.chosenDay=rows[day.split(',')[0]].day
        const month=b.closest('article')
        month.querySelectorAll('[data-day]').forEach(d=>d.setAttribute('aria-pressed',String(d===b)))
        el('.cv-date-rows',month).innerHTML=day.split(',').map(i=>line(rows[i],i)).join('')
      }
    }
  }
  if(api.edit)entry(byId.get(api.edit.work),api.edit)
  else {
    render()
    if(state.showProfile && byId.has(state.showProfile))profile(byId.get(state.showProfile))
    delete state.showProfile
  }
  return ()=>{dialog.close();root.replaceChildren()}
}
