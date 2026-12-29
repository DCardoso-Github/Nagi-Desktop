import {get,put,skills,drills,evidenceMap,projection,preparation,ignoredTerms,forecast,suggestions} from './studyPlan.js'

const n=v=>v.toLocaleString('pt-BR')
const pct=v=>(100*v).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%'
function el(root,tag,text,style){
  const node=document.createElement(tag)
  if(text!=null)node.textContent=text
  if(style)node.className=style
  root.append(node)
  return node
}
function button(root,text,fn,style){
  const b=el(root,'button',text,style)
  b.type='button'
  b.onclick=fn
  return b
}
function choose(root,label,items,value,fn){
  const field=el(root,'label',label,'plan-field')
  const node=el(field,'select')
  for(const [key,text] of items)el(node,'option',text).value=key
  node.value=value
  node.onchange=()=>fn(node.value)
  return node
}
function option(root,label,value,fn){
  const field=el(root,'label',null,'plan-check')
  const input=el(field,'input')
  input.type='checkbox'
  input.checked=value
  input.onchange=()=>fn(input.checked)
  field.append(label)
  return input
}
function panel(root,label,subtitle,open=false){
  root.replaceChildren()
  const d=el(root,'details',null,'n-plan')
  const h=el(d,'summary')
  el(h,'b',label)
  el(h,'small',subtitle)
  d.open=open
  return el(d,'div',null,'plan-body')
}

export function askSkill(term){
  if(!get('skill.ask',true))return Promise.resolve('')
  return new Promise(resolve=>{
    const dialog=el(document.body,'dialog',null,'n-plan plan-question')
    dialog.setAttribute('role','dialog')
    dialog.setAttribute('aria-label','Motivo do erro')
    const content=el(dialog,'div',null,'plan-body')
    el(content,'small','Opcional · '+term)
    el(content,'strong','O que faltou lembrar?')
    const actions=el(content,'div',null,'plan-metrics')
    function finish(value){
      dialog.remove()
      resolve(value)
    }
    for(const [id,label] of Object.entries(skills))button(actions,label,()=>finish(id))
    const skip=button(content,'Pular',()=>finish(''),'plan-subtle')
    dialog.oncancel=e=>{e.preventDefault();finish('')}
    dialog.onkeydown=e=>e.stopPropagation()
    if(dialog.showModal)dialog.showModal()
    else dialog.setAttribute('open','')
    skip.focus()
  })
}

export function reviewPanel(root,{cards,examples,reviews,now,eligible,audio}){
  const practice=drills(cards,examples,reviews)
  const body=panel(root,'Planejar a semana','7 dias · Simular novos cartões'+(practice.length?' · Treino por habilidade':''))
  const fields=el(body,'div',null,'plan-row')
  const extra=el(el(fields,'label','Novos hoje (simulação)','plan-field'),'input')
  extra.type='number';extra.min='0';extra.max='999';extra.value='0'
  const light=option(fields,'Semana leve',get('week.light',false),v=>{put('week.light',v);draw()})
  const calendar=el(body,'div',null,'plan-calendar')
  const note=el(body,'small')
  note.setAttribute('role','status')
  function draw(){
    extra.disabled=light.checked
    const {days,goal,fresh,median}=forecast(cards,reviews,now,light.checked?0:+extra.value,light.checked,eligible)
    calendar.replaceChildren()
    const peak=Math.max(1,...days.map(day=>day.reviews+day.added))
    for(const [i,day] of days.entries()){
      const cell=el(calendar,'div')
      const total=day.reviews+day.added
      el(cell,'small',i?day.date.toLocaleDateString('pt-BR',{weekday:'short',day:'numeric'}):'Hoje')
      el(cell,'strong',n(total))
      const bar=el(cell,'progress')
      bar.max=peak;bar.value=total;bar.setAttribute('aria-label',n(day.reviews)+' revisões e '+day.added+' novos')
      if(median)el(cell,'small',Math.ceil(median*total/60000)+' min')
    }
    note.textContent=(light.checked?'Plano leve · '+goal+' revisões hoje, sem novos. ':('Hoje · '+days[0].reviews+' revisões + '+days[0].added+' novos simulados. '))+
      fresh+' cartões ainda sem revisão. '+(median?'Estimativa pela mediana pessoal de '+(median/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' s. ':'Faltam dados de tempo (mínimo de 5 respostas recentes). ')+
      'Só o próximo vencimento entra na previsão. Limites do baralho e respostas futuras podem mudar a fila. A simulação preserva as datas.'
  }
  extra.oninput=draw
  draw()
  option(body,'Mostrar sugestões de estudo',get('guide.on',true),v=>put('guide.on',v))
  option(body,'Perguntar o motivo ao marcar Errei',get('skill.ask',true),v=>put('skill.ask',v))
  if(!practice.length)return
  const start=el(body,'div',null,'plan-row')
  el(start,'b','Treino por habilidade')
  const select=choose(start,'Filtrar',[['','Todos'],...Object.entries(skills)],'',()=>show(0))
  const task=el(body,'div',null,'plan-task')
  function show(i){
    task.querySelector('audio')?.pause()
    task.replaceChildren()
    const list=practice.filter(x=>!select.value||select.value===x.skill)
    if(!list.length){el(task,'small','Nenhuma falha registrada nesta habilidade.');return}
    const {card,skill,count,clip,other}=list[i]
    const sound=skill==='listening'&&clip&&audio(clip)
    const line=el(task,'div',null,'plan-row')
    el(line,'small',skills[skill]+' · '+count+(count===1?' erro':' erros')+' · '+(i+1)+' de '+list.length)
    if(list.length>1)button(line,'Próximo',()=>show((i+1)%list.length))
    if(sound){
      el(task,'b','Ouça e tente reconhecer a expressão.')
      const player=el(task,'audio')
      player.controls=true
      player.preload='none'
      player.src=sound
      player.onerror=()=>el(task,'small','Gravação indisponível. Sincronize as mídias.')
    }else {
      if(skill==='listening')el(task,'small','Sem gravação local. Confira os exemplos do cartão.')
      el(task,'strong',card.term,'plan-ja')
      if(clip)el(task,'span',clip.sentence,'plan-ja')
    }
    el(task,'small',(other?'Outro exemplo salvo. ':'Sem outro exemplo disponível. ')+'Prática sem nota.')
    button(task,skill==='reading'?'Revelar leitura':skill==='grammar'?'Conferir construção':'Revelar resposta',e=>{
      e.currentTarget.remove()
      const kana=(card.reading||'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
      el(task,'strong',card.term+(kana?' · '+kana:''))
      if(sound)el(task,'span',clip.sentence,'plan-ja')
      el(task,'span',card.definition)
    },'plan-primary')
  }
  body.parentElement.addEventListener('toggle',()=>{if(!body.parentElement.open)task.querySelector('audio')?.pause()})
  show(0)
}

export function dailyPlan(root,{cards,reviews,now,due,goal,minutes,review,study}){
  root.replaceChildren()
  if(!get('guide.on',true))return
  const light=get('week.light',false)
  const info=forecast(cards,reviews,now,0,light)
  const take=light?Math.min(due,info.goal):due
  const row=el(root,'div',null,'n-plan plan-day')
  const label=el(row,'div')
  el(label,'b',light?'Hoje · Plano leve':'Próximo passo')
  const remaining=Math.max(0,goal-minutes)
  el(label,'small',(take?take+(take===1?' cartão':' cartões')+(info.median?' · cerca de '+Math.ceil(take*info.median/60000)+' min':' · duração ainda desconhecida'):(due?'Sem revisões previstas no plano leve':'Fila em dia'))+
    ' · '+(remaining?remaining+' min para a meta de imersão':'Meta de imersão atingida'))
  button(row,take?'Revisar':'Missão JLPT',take?review:study,'plan-primary')
}

export function progressPanel(root,{data,groups,selected,visit,lookup}){
  root.replaceChildren()
  const active=groups.find(g=>g.name===selected)
  if(!active)return
  const report=evidenceMap(data())
  const {counts,mission}=report.summary(active.items)
  const nav=el(root,'div',null,'report-nav')
  const body=el(root,'div',null,'report-content')
  const views=['Etapas','Fora da referência · '+n(report.outside.length),'Sentidos salvos · '+n(report.missing.length)]
  const tabs=views.map((name,i)=>button(nav,name,()=>change(i)))
  function change(i){
    tabs.forEach((b,k)=>b.setAttribute('aria-pressed',String(i===k)))
    body.replaceChildren()
    if(!i){
      const labels=['Encontrados em obras','Consultados','Estudados em revisões','Dominados']
      el(body,'p','Cada linha conta os itens de '+active.name+' de forma independente. Um item pode aparecer em mais de uma etapa.')
      for(const [index,value] of counts.entries()){
        const row=el(body,'div',null,'report-stat')
        el(row,'span',labels[index])
        const bar=el(row,'progress')
        bar.max=active.items.length||1
        bar.value=value
        bar.setAttribute('aria-label',labels[index])
        el(row,'b',n(value)+' / '+n(active.items.length))
      }
      if(mission.length){
        el(body,'h3','Sugestões para estudar')
        const picks=el(body,'div',null,'report-picks')
        for(const t of mission){
          const b=button(picks,t.term,()=>visit(t),'secondary')
          b.lang='ja'
          if(t.reading&&t.term!==t.reading)el(b,'small',t.reading)
        }
      }
      return
    }
    const values=i===1?report.outside:report.missing
    el(body,'p',i===1?'Termos da coleção sem correspondência ou leitura confirmada na lista. Clique em um termo para consultar o dicionário.':
      'Definições de cartões ainda em estudo quando há outros sentidos ou o termo já aparece como dominado. Clique para comparar no dicionário.')
    if(!values.length){el(body,'small','Nenhum item nesta categoria.');return}
    const tools=el(body,'div',null,'report-tools')
    const query=el(tools,'input')
    query.type='search'
    query.placeholder=i===1?'Buscar termo ou leitura':'Buscar termo, leitura ou definição'
    query.setAttribute('aria-label',query.placeholder)
    let offset=0
    const prev=button(tools,'‹',()=>{offset-=6;draw()},'secondary')
    prev.setAttribute('aria-label','Página anterior')
    const indicator=el(tools,'small')
    const next=button(tools,'›',()=>{offset+=6;draw()},'secondary')
    next.setAttribute('aria-label','Próxima página')
    const list=el(body,'div',null,'report-list')
    const norm=s=>s.normalize('NFKC').toLowerCase().trim()
    let rows=values
    function draw(){
      list.replaceChildren()
      prev.disabled=!offset
      next.disabled=offset+6>=rows.length
      indicator.textContent=rows.length?(1+offset/6)+' / '+Math.ceil(rows.length/6):'0'
      if(!rows.length)el(list,'small','Nenhum termo encontrado.')
      for(const v of rows.slice(offset,offset+6)){
        const entry=el(list,'article')
        const term=button(entry,v.term,()=>lookup(v.term))
        term.lang='ja'
        term.title='Consultar '+v.term+' no dicionário'
        if(v.reading&&v.reading!==v.term)el(term,'small',v.reading)
        const info=el(entry,'div')
        if(!v.meaning)el(info,'small',n(v.count)+' ocorrências · '+n(v.queries)+' consultas')
        const samples=v.meaning?[v.meaning]:v.samples
        if(samples.length) {
          const details=el(info,'details')
          el(details,'summary',samples[0])
          for(const sample of samples.slice(1))el(details,'span',sample)
        }
      }
      list.scrollTop=0
    }
    query.oninput=()=>{
      const term=norm(query.value)
      rows=values.filter(v=>norm([v.term,v.reading,v.meaning].join(' ')).includes(term))
      offset=0
      draw()
    }
    draw()
  }
  change(0)
}

export function prepPanel(root,w,p){
  const ignore=ignoredTerms(w.id)
  const rows=preparation(p,ignore)
  const key='preview.'+w.id
  const pref=get(key,{})
  const body=panel(root,'Antes de começar',pref.skip?'Pacote dispensado':'Simule o ganho de até cinco termos',!pref.skip&&get('guide.on',true))
  if(!rows.length){el(body,'small','Nenhum termo novo com identificação suficiente nesta amostra.');return}
  const selected=new Set(pref.terms||rows.map(x=>x[0]))
  const grid=el(body,'div',null,'plan-row')
  const result=el(body,'strong')
  const explanation=el(body,'small')
  const controls=el(body,'div',null,'plan-row')
  const status=el(body,'small')
  status.setAttribute('role','status')
  function draw(){
    grid.replaceChildren()
    for(const [term,count] of rows){
      const btn=button(grid,term+' · '+n(count)+'×',()=>{
        if(!selected.delete(term))selected.add(term)
        status.textContent=''
        draw()
      },'plan-word')
      btn.setAttribute('aria-pressed',String(selected.has(term)))
    }
    const {additional,rate}=projection(p,selected,ignore)
    result.textContent=pct(p.rate)+' → '+pct(rate)+' de cobertura'
    explanation.textContent='Ganho estimado de '+n(additional)+' em '+n(p.occurrences)+' ocorrências da amostra. Simular não altera o domínio nem cria cartões.'
  }
  draw()
  button(controls,'Guardar seleção',()=>{
    const chosen=rows.map(x=>x[0]).filter(t=>selected.has(t))
    if(!chosen.length){status.textContent='Selecione ao menos um termo.';return}
    status.textContent=put(key,{terms:chosen})?'Seleção guardada nesta obra.':'Sem espaço para guardar a seleção.'
    body.parentElement.querySelector('summary small').textContent='Seleção de estudo'
  },'plan-primary')
  button(controls,'Dispensar pacote',()=>{
    put(key,{skip:true})
    selected.clear()
    draw()
    body.parentElement.querySelector('summary small').textContent='Pacote dispensado'
    body.parentElement.open=false
  })
  if(p.snippets){
    const preview=el(body,'div',null,'plan-list')
    option(body,'Permitir exemplos de partes ainda não vistas',yes=>{
      preview.replaceChildren()
      if(yes)for(const [term] of rows){
        const snippet=p.snippets.get(term)
        if(snippet){
          const row=el(preview,'div')
          el(row,'b',term)
          el(row,'span',snippet)
        }
      }
    })
  }
}

export function guidePanel(root,rows,open){
  root.replaceChildren()
  const pane=el(root,'section',null,'n-plan plan-body')
  const pref=get('guide.filters',{})
  const feedback=get('guide.feedback',{})
  const active=option(pane,'Mostrar sugestões de estudo',get('guide.on',true),v=>{put('guide.on',v);draw()})
  const fields=el(pane,'div',null,'plan-row')
  function update(key,value){pref[key]=value;put('guide.filters',pref);draw()}
  choose(fields,'Objetivo',[['ease','Acompanhar com conforto'],['grow','Ampliar vocabulário'],['listen','Praticar escuta']],pref.goal||'ease',v=>update('goal',v))
  choose(fields,'Tempo disponível',[[0,'Livre'],[5,'5 min'],[15,'15 min'],[30,'30 min'],[60,'1 hora']],pref.minutes||0,v=>update('minutes',+v))
  const topic=el(el(fields,'label','Tema','plan-field'),'input')
  topic.type='search'
  topic.placeholder='Título, tipo ou coleção'
  topic.value=pref.topic||''
  topic.oninput=()=>update('topic',topic.value)
  const result=el(pane,'div',null,'plan-routes')
  const note=el(pane,'small')
  const restore=button(pane,'Limpar avaliações e recusas',()=>{
    for(const id of Object.keys(feedback))delete feedback[id]
    put('guide.feedback',feedback);draw()
  },'plan-subtle')
  function draw(){
    const {ranked,remote,insufficient}=suggestions(rows,{...pref,feedback})
    fields.hidden=result.hidden=note.hidden=!active.checked
    restore.hidden=!active.checked||!Object.keys(feedback).length
    result.replaceChildren()
    if(!active.checked)return
    for(const [i,row] of ranked.slice(0,2).entries()){
      const {work:w,profile:p,remain,density,prepared,liked}=row
      const card=el(result,'div',null,'plan-task')
      const b=button(card,'',()=>open(w),'route-choice')
      el(b,'small',i?'Outra opção':pref.goal==='grow'?'Para avançar':pref.goal==='listen'?'Para treinar escuta':'Para acompanhar agora')
      el(b,'b',w.title,'plan-ja')
      el(b,'span',pct(p.rate)+' de cobertura · '+pct(density)+' de trechos difíceis')
      el(b,'small',p.confidence+(p.density?' · '+n(p.density)+' caracteres/min de legenda':''))
      el(b,'small',remain?'Cerca de '+remain+' min de texto restante'+(pref.minutes&&remain>pref.minutes?' · faça em partes':''):'Sem duração confiável')
      if(pref.goal==='grow')el(b,'small','Com até cinco termos · '+pct(prepared)+' de cobertura estimada')
      if(liked)el(b,'small','Priorizada pela sua avaliação')
      const buttons=el(card,'div',null,'plan-row')
      function vote(value){
        if(feedback[w.id]===value)delete feedback[w.id]
        else feedback[w.id]=value
        put('guide.feedback',feedback)
        draw()
      }
      button(buttons,liked?'✓ Útil':'Útil',()=>vote('like')).setAttribute('aria-pressed',String(!!liked))
      button(buttons,'Não sugerir',()=>vote('skip'))
    }
    if(remote.length){
      const other=el(result,'details')
      el(other,'summary','A receber pela rede local · '+remote.length)
      for(const w of remote)button(other,w.title,()=>open(w),'plan-word')
    }
    note.textContent=(ranked.length?
      'A ordem considera o objetivo, o tempo informado e a densidade de trechos difíceis (30% ou mais de termos novos por bloco de até 20). '+
        (pref.goal==='grow'?'A meta de comparação é 85% de cobertura. ':''):
      'Sem texto suficiente para recomendar com estes filtros. Confira a seleção, as legendas ou o OCR. ')+
      (insufficient?'Falta texto em '+insufficient+' parte(s).':'')
  }
  draw()
}
