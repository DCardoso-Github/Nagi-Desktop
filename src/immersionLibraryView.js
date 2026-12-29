import {pageWindow, pager} from './catalogWindow.js'
import {dayAt, totals} from './collectionV2.js'
import {mountCollection} from './collectionView.js'
import {storyIndex, resumeOf} from './franchises.js'
import {cached, identify, pack} from './dossier.js'
import {genreName, glyph} from './dossierView.js'
import {periodStart, recommendations, summarize, textMeter, vocabulary, weightedLevel, levelDistribution} from './immersionLibrary.js'

const esc = text => String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const number = n=>n.toLocaleString('pt-BR')
const duration = n=>n>=3600?Math.floor(n/3600)+' h '+Math.floor(n%3600/60)+' min':n>=60?Math.floor(n/60)+' min'+(n%60?' '+n%60+' s':''):n+' s'
const percent = x=>Math.round(100*x)+'%'
const local = w=>!!w.path && w.fileOnline!==0 && !w.remote
const metric = t=>[t.seconds && duration(t.seconds), t.pages && number(t.pages)+' pág.',t.chars && number(t.chars)+' car.'].filter(Boolean).join(' · ')
const labels = {queried:'Consultadas',saved:'Salvas',mastered:'Dominadas'}
const tabs = ['Visão geral','Estante','Diário','Calendário']
const modes = ['trend','grid','book','date']
const today = ()=>dayAt(Date.now())
const periodOptions = [[0,'Todo o período'],[7,'Últimos 7 dias'],[30,'Últimos 30 dias'],[90,'Últimos 90 dias'],[365,'Últimos 365 dias']]
function lookups(){
  try{return JSON.parse(localStorage.getItem('nagi.lookup.v1'))||{}}catch{return {}}
}
function genresOf(work,snapshot){
  const raw=pack(work,snapshot).data.genres
  return [...new Set(String(raw||'').split(/\s*[·,]\s*/).filter(Boolean).map(genreName))]
}
function levelLine(profile){
  if(!profile)return 'Sem texto suficiente'
  return (profile.level?'≈ '+profile.level+' · L'+profile.score:'Amostra insuficiente')+' · '+number(profile.found)+' ocorrências classificadas'
}
function weekly(days,goal,review){
  const week=Array.from({length:7},(_,i)=>{
    const id=periodStart(7-i)
    return {id,label:new Date(id+'T12:00').toLocaleDateString('pt-BR',{weekday:'short'}).replace('.',''),...days.get(id)}
  })
  const value=d=>review?d.reviews||0:d.seconds||0
  const peak=Math.max(1,review?0:goal*60,...week.map(value))
  return '<div class="im-week">'+week.map(d=>{
    const desc=d.id.split('-').reverse().join('/')+' · '+duration(d.seconds||0)+' · '+(d.reviews||0)+' revisões'
    return '<span title="'+desc+'" aria-label="'+desc+'" '+(d.id===today()?'aria-current="date"':'')+'><i><b style="height:'+percent(value(d)/peak)+'"></b></i>'+d.label+'</span>'
  }).join('')+'</div>'
}

export function mountImmersion(root, api, state={}){
  const {works, sessions}=api
  const byId=new Map(works.map(w=>[w.id,w]))
  const stories=storyIndex(works,api.settings)
  const profiles=new Map(), genres=new Map()
  const snapshot=new Map()
  for(const w of works)genres.set(w.id,genresOf(w))
  let dispose, ticket=0, meter, known, alive=true
  const poster=w=>{
    const src=api.cover(w)||api.catalogCover?.(w.personal?.cover)
    return '<span class="im-art" aria-hidden="true">'+esc(Array.from(w.title)[0])+(src?'<img loading="lazy" alt="" src="'+esc(src)+'">':'')+'</span>'
  }
  function draw(){
    dispose?.()
    const id=++ticket, live=()=>alive&&root.isConnected&&ticket===id
    const mode=state.mode||tabs[0],since=periodStart(state.days||0)
    const sub = ['Por obra','Perfil']
    const lens = mode===tabs[0] ? state.lens || 0 : -1
    root.innerHTML='<div class="im-tools"><nav aria-label="Imersão" class="im-tabs">'+
      tabs.map((name,i)=>'<button type="button" data-cv="tab'+(i-1)+'" '+(i?'':'data-lens="0" ')+
        'aria-pressed="'+(name===mode && lens<=0)+'">'+glyph(modes[i])+name+'</button>').join('')+
      sub.map((name,i)=>'<button type="button" data-lens="'+(i+1)+'" aria-pressed="'+(lens===i+1)+'">'+
        glyph(i?'spark':'film')+name+'</button>').join('')+
      '</nav><select aria-label="Período de imersão">'+periodOptions.map(([n,label])=>
        '<option value="'+n+'" '+(state.days===n?'selected':'')+'>'+label+'</option>').join('')+'</select></div>'+
      '<div class="im-body"></div>'
    const pane=root.querySelector('.im-body')
    const $=sel=>pane.querySelector(sel)
    root.querySelectorAll('.im-tabs button').forEach((b,i)=>b.onclick=()=>{
      state.mode=tabs[i]||tabs[0]
      state.lens=Number(b.dataset.lens)||0
      draw()
      root.querySelectorAll('.im-tabs button')[i].focus({preventScroll:true})
    })
    root.querySelector('.im-tools select').onchange=e=>{
      state.days=+e.target.value
      state.year=state.month=''
      state.pages={}
      state.chosenDay=''
      state.recentAt=0
      draw()
      root.querySelector('.im-tools select').focus({preventScroll:true})
    }
    if(mode!==tabs[0]){
      dispose=mountCollection(pane,{...api,stories,embedded:true,fromDay:since},state)
      return
    }
    const report=summarize(api,stories,genres,since)
    known??=api.known()
    const words=vocabulary({...api,known,lookups:lookups()},stories,since)
    const {recent,days}=report
    const first=recent[0], lead=first&&byId.get(first.last.work)
    const amount=(name,n)=>'<span><b>'+number(n)+'</b>'+name+'</span>'
    const title=(icon,name)=>'<h2>'+glyph(icon)+name+'</h2>'
    const strip=bank=>Object.entries(labels).map(([k,label])=>'<button type="button" data-words="'+k+'">'+
      '<b>'+number(bank?.[k]?.size||0)+'</b><span>'+label+glyph('right')+'</span></button>').join('')
    const todayStats=days.get(today())
    const min=Math.floor((todayStats?.seconds||0)/60)
    const goal=Number(api.goal)||30
    pane.innerHTML=
      '<div class="im-top" data-view="0"><section class="im-lead">'+
      (lead?poster(lead):'<span class="im-motif" aria-hidden="true">凪</span>')+
      '<div><small>'+glyph('clock')+(lead?'Última sessão · '+esc(first.story.format):'Sua jornada')+'</small>'+
      (lead?'<h2 lang="ja">'+esc(first.story.title)+'</h2><p>'+esc(lead.title===first.story.title?lead.progress:lead.title)+'</p>'+
        '<button type="button" data-open data-ng-default>'+glyph(local(lead)?'book':'grid')+(local(lead)&&!lead.archived?'Retomar':'Ver ficha')+'</button>'+
        '<button type="button" data-detail="0">Meu estudo '+glyph('right')+'</button>':
        '<h2>'+(since?'Sem sessões no período':'Sua primeira obra')+'</h2><p>Abra uma obra da biblioteca ou registre uma sessão na estante.</p>'+
        '<button type="button" data-shelf data-ng-default>'+glyph('plus')+' Registrar na estante</button>')+
      '</div></section><section class="im-card im-rhythm">'+title('trend','Últimos 7 dias')+
      '<div class="im-goal"></div><div class="im-week"></div></section></div>'+
      '<div class="im-totals" data-view="0">'+amount('Tempo de imersão',duration(report.seconds))+amount('Dias ativos',report.active)+amount('Revisões',report.reviews)+
      amount('Caracteres lidos',report.chars)+amount('Páginas de mangá',report.pages)+'</div>'+
      '<div class="im-pair" data-view="0"><section class="im-card">'+title('book','Vocabulário')+'<div class="im-words">'+strip(words)+'</div></section>'+
      '<section class="im-card">'+title('spark','Dificuldade média')+'<div class="im-level"></div></section></div>'+
      '<section class="im-list" data-view="1"><div class="im-row-head">'+title('clock','Obras recentes')+
        '<nav class="im-pager" aria-label="Páginas de obras"></nav></div><div class="im-recent"></div></section>'+
      '<div class="im-pair" data-view="2"><section class="im-card im-genres">'+title('film','Gêneros mais consumidos')+'<div></div></section>'+
        '<section class="im-card">'+title('trend','Tempo por nível')+'<div class="im-distribution"></div></section></div>'+
      '<section class="im-list im-recs" data-view="2">'+title('spark','Para sua próxima sessão')+'<div></div></section>'+
      '<dialog role="dialog" aria-labelledby="im-dialog-heading" class="im-dialog"></dialog>'
    for(const panel of pane.querySelectorAll('[data-view]'))panel.hidden=+panel.dataset.view!==lens
    function week(){
      const reviews=!!state.reviewChart
      const sum=reviews?number(todayStats?.reviews||0)+' revisões':number(min)+' min'
      $('.im-goal').innerHTML='<b>'+sum+'</b><small>hoje'+(reviews?'':' · meta de '+number(goal)+' min')+'</small>'+
        '<button type="button" data-week aria-label="Ver '+(reviews?'minutos de imersão':'revisões da semana')+'">'+(reviews?'Tempo':'Revisões')+'</button>'
      $('.im-week').outerHTML=weekly(days,goal,reviews)
      $('[data-week]').onclick=()=>{
        state.reviewChart=!reviews
        week()
        $('[data-week]').focus({preventScroll:true})
      }
    }
    week()
    const modal=$('dialog')
    dispose=()=>{if(modal.open)modal.close()}
    function detail(row,selected='saved'){
      const group=row?.story
      const bank=group?words.byStory.get(group.key):words
      const entries=[...(bank?.[selected]?.values()||[])]
      const partIds=[...new Set(row?.rows.map(s=>s.work)||[])]
      modal.innerHTML='<div class="im-dialog-title"><h2 id="im-dialog-heading">'+esc(group?.title||'Vocabulário')+'</h2>'+
        '<button type="button" aria-label="Fechar" data-close>'+glyph('close')+'</button></div>'+
        '<div class="im-dialog-body">'+(row?'<p>'+esc(group.format)+' · '+(metric(totals(row.rows))||'Sem duração registrada')+'</p>':'')+
        '<div class="im-words">'+strip(bank)+'</div><p>'+({saved:'Termos únicos dos exemplos salvos no período.',queried:'Últimas consultas deste aparelho, enquanto o histórico estiver ativo.',mastered:'Termos salvos no período que você domina hoje.'})[selected]+'</p>'+
        '<div class="im-row-head"><input type="search" aria-label="Filtrar palavras" placeholder="Palavra ou leitura" maxlength="120">'+
        '<nav class="im-pager" aria-label="Páginas de palavras"></nav></div><div class="im-chips"></div>'+
        (group?'<div class="im-row-head"><h3>Partes estudadas</h3><nav class="im-pager" aria-label="Páginas de partes"></nav></div><div class="im-parts"></div>':'')+
        '<details><summary>Como estimamos o nível</summary><p>Estimativa local pelo vocabulário, com peso reduzido para repetições, densidade de kanji e extensão das frases. A escala segue faixas aproximadas do Natively (N5 até 12, N4 de 13 a 19, N3 de 20 a 26, N2 de 27 a 33 e N1 a partir de 34). São necessárias pelo menos 50 ocorrências e 15 palavras distintas, com cobertura mínima de 25% da amostra. '+
        'A cobertura pessoal indica a proporção do vocabulário que você já domina.</p></details></div>'
      const entriesPane=$('.im-chips')
      const search=modal.querySelector('input[type=search]')
      let matches=entries
      function fillWords(at=0){
        const view=pageWindow(matches.length,at,24)
        entriesPane.innerHTML=matches.slice(view.start,view.end).map(w=>'<span lang="ja">'+esc(w.term)+
          (w.reading&&w.reading!==w.term?'<small>'+esc(w.reading)+'</small>':'')+'</span>').join('')
        if(!matches.length)entriesPane.textContent=entries.length?'Nenhuma palavra corresponde à busca.':'Nenhuma palavra neste grupo.'
        pager(modal.querySelector('.im-pager'),view,fillWords)
      }
      search.hidden=!entries.length
      search.oninput=()=>{
        const term=search.value.normalize('NFKC').trim()
        matches=term?entries.filter(w=>[w.term,w.reading].some(t=>t?.normalize('NFKC').includes(term))):entries
        fillWords()
      }
      fillWords()
      function fillParts(at=0){
        const view=pageWindow(partIds.length,at,5)
        const parts=modal.querySelector('.im-parts')
        parts.innerHTML=partIds.slice(view.start,view.end).map((id,i)=>'<button type="button" data-part="'+(view.start+i)+'"><strong lang="ja">'+esc(byId.get(id).title)+'</strong><small></small></button>').join('')
        parts.querySelectorAll('[data-part]').forEach(b=>{
          const id=partIds[+b.dataset.part]
          b.dataset.work=id
          b.onclick=()=>{modal.close();api.open(byId.get(id))}
        })
        pager(parts.previousElementSibling.querySelector('nav'),view,fillParts)
        updateParts()
      }
      if(group)fillParts()
      modal.querySelectorAll('[data-words]').forEach(b=>{
        b.setAttribute('aria-pressed',String(b.dataset.words===selected))
        b.onclick=()=>detail(row,b.dataset.words)
      })
      modal.querySelector('[data-close]').onclick=()=>modal.close()
      if(!modal.open)modal.showModal()
      else modal.querySelector('[aria-pressed=true]').focus()
      updateParts()
    }
    function updateParts(){
      if(!modal.open)return
      modal.querySelectorAll('[data-part]').forEach(b=>{
        const p=profiles.get(b.dataset.work)
        b.querySelector('small').textContent=profiles.has(b.dataset.work)?levelLine(p)+(p?' · Cobertura pessoal '+percent(p.rate):''):'Analisando…'
      })
    }
    $('.im-words').querySelectorAll('[data-words]').forEach(b=>b.onclick=()=>detail(null,b.dataset.words))
    if(lead){
      $('[data-open]').onclick=()=>local(lead)&&!lead.archived?api.resume(lead):api.open(lead)
      $('[data-detail]').onclick=()=>detail(first)
    }else $('[data-shelf]').onclick=()=>{state.mode='Estante';draw()}
    function fillRecent(){
      const view=pageWindow(recent.length,state.recentAt,5)
      state.recentAt=view.start
      const target=$('.im-recent')
      target.innerHTML=recent.slice(view.start,view.end).map(({story,rows,last},i)=>{
        const count=words.byStory.get(story.key)?.saved.size||0
        const time=totals(rows)
        const part=story.parts.find(p=>p.work.id===last.work)
        const season=part?.season?' · T'+part.season:''
        const units=[time.pages && number(time.pages)+' pág.',time.chars && number(time.chars)+' car.'].filter(Boolean)
        const saved=count===1?'1 palavra salva':number(count)+' palavras salvas'
        return '<button type="button" data-detail="'+(view.start+i)+'">'+poster(byId.get(last.work))+
          '<span class="im-caption"><small>'+esc(story.format+season)+'</small><strong lang="ja">'+esc(story.title)+'</strong>'+
          '<span class="im-consumption">'+esc(time.seconds?duration(time.seconds):units.shift()||'Sem duração')+'</span>'+
          '<small>'+esc([...units,saved].join(' · '))+'</small></span><b></b></button>'
      }).join('')
      if(!recent.length)target.textContent='As obras aparecem aqui após a primeira sessão.'
      target.querySelectorAll('[data-detail]').forEach(b=>b.onclick=()=>detail(recent[+b.dataset.detail]))
      pager($('.im-list .im-pager'),view,at=>{state.recentAt=at;fillRecent();levels()})
    }
    function levels(){
      const {mean,duration:seconds,total}=weightedLevel(report.consumed,profiles)
      const status=mean?'≈ N'+Math.round(mean):pending?'Analisando…':'Sem estimativa'
      $('.im-level').innerHTML='<strong>'+status+'</strong><small>'+(seconds?percent(seconds/total)+' do tempo com nível estimado · '+duration(seconds):
        pending?'Lendo amostras locais':'Falta tempo registrado com texto suficiente.')+'</small>'+
        '<small>Média das obras ponderada pelo tempo de cada parte. Não mede sua proficiência.</small>'
      const distribution=levelDistribution(report.consumed,profiles)
      $('.im-distribution').innerHTML=seconds ? distribution.map(([level,value])=>
        '<div><b>'+level+'</b><progress value="'+value+'" max="'+total+'"></progress><small>'+duration(value)+'</small></div>').join('')+
        '<small>'+percent(seconds/total)+' do tempo classificado. Veja a amostra em Por obra.</small>' :
        pending?'Analisando amostras…':'Não há tempo com texto suficiente para classificar.'
      $('.im-recent').querySelectorAll('[data-detail]').forEach(b=>{
        const row=recent[+b.dataset.detail], p=profiles.get(row.last.work)
        const estimate=weightedLevel(row.rows,profiles)
        const level=estimate.mean?'N'+Math.round(estimate.mean):p?.level
        b.querySelector('b').title='Dificuldade estimada a partir do texto local'
        b.querySelector('b').textContent=level?'≈ '+level:profiles.has(row.last.work)?'Sem amostra':'…'
      })
      updateParts()
    }
    const candidates=[]
    for(const story of new Set(stories.values())){
      const available=story.items.filter(w=>local(w)&&!w.archived&&!['Concluída','Abandonada','Pausada'].includes(w.status))
      if(!available.length || story===first?.story)continue
      const work=resumeOf(available)
      candidates.push({work,story,genres:genres.get(work.id)||[]})
    }
    function choices(){
      const lines=$('.im-genres > div')
      lines.innerHTML=report.ranking.slice(0,5).map(([genre,seconds])=>'<div><span>'+esc(genre)+'</span><small>'+duration(seconds)+'</small>'+
        '<progress value="'+seconds+'" max="'+report.ranking[0][1]+'"></progress></div>').join('')
      if(!report.ranking.length)lines.textContent='Registre tempo em obras com gêneros identificados para ver suas preferências.'
      const target=$('.im-recs > div')
      const list=recommendations(candidates,report.ranking,profiles,lead?.id).slice(0,3)
      // A suggestion must not move while the user is about to open it.
      if(target.contains(document.activeElement)){
        target.onfocusout=()=>queueMicrotask(()=>{if(live()&&!target.contains(document.activeElement))choices()})
        return list
      }
      target.innerHTML=list.map(({work,story,reason})=>{
        const p=profiles.get(work.id)
        const note=[reason,p?.level?'≈ '+p.level:''].filter(Boolean).join(' · ')
        return '<button type="button">'+poster(work)+'<span><strong lang="ja">'+esc(story.title)+'</strong><small>'+esc(note)+'</small></span></button>'
      }).join('')
      if(!list.length)target.textContent='Adicione outra obra à biblioteca para receber sugestões.'
      target.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>api.open(list[i].work))
      return list
    }
    const queue=new Set(report.consumed.map(s=>byId.get(s.work)))
    choices()
    let pending=true
    fillRecent()
    levels()
    async function measure(){
      // Pull cached metadata first so even a long queue of novels won't delay
      // genre rankings. Limit lookups to one per identity, in small batches.
      const catalog=new Map()
      for(const w of [...queue,...candidates.map(c=>c.work)]){
        const key=identify(w).key
        if(!key)continue
        if(!catalog.has(key))catalog.set(key,[])
        catalog.get(key).push(w)
      }
      const keys=[...catalog.keys()]
      for(let i=0;i<keys.length;i+=8){
        if(!live())return
        await Promise.all(keys.slice(i,i+8).map(async key=>{
          if(!snapshot.has(key))snapshot.set(key,await cached(key))
          for(const w of catalog.get(key))genres.set(w.id,genresOf(w,snapshot.get(key)))
        }))
      }
      if(!live())return
      for(const c of candidates)c.genres=genres.get(c.work.id)
      report.ranking=summarize(api,stories,genres,since).ranking
      for(const {work} of choices())queue.add(work)
      let last=0
      for(const w of queue){
        if(!live())return
        if(profiles.has(w.id))continue
        let p=null
        if(local(w))try{
          const sample=await api.sample(w,live)
          if(!live())return
          if(sample){
            meter??=textMeter(api.reference(),known)
            p=await meter(sample,live)
          }
        }catch{/* Offline files and unfinished indexes are unclassified. */}
        if(!live())return
        profiles.set(w.id,p)
        if(performance.now()-last>350){levels();last=performance.now()}
      }
      if(!live())return
      pending=false
      levels()
      choices()
    }
    void measure()
  }
  root.classList.add('im-library')
  draw()
  return ()=>{alive=false;dispose?.();root.replaceChildren()}
}
