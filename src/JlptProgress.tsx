import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Bookmark, BookMarked, Brain, CalendarRange, CheckCheck, ChevronRight, CircleHelp, GraduationCap, Grid3X3, Languages, Library, Search, Target, TrendingUp } from 'lucide-react'
import { call, num, notifyError, type Data } from './core'
import { areas, course, levels, setting, states, type Area, type Syllabus, type Topic } from './jlpt'
import { type Services } from './ui'
import { eligible } from './reviewQueue'

const status = (t:Topic) => t.status===states[2]?3:t.status===states[1]?2:t.cards?1:0
const statusNames=['Faltam','No baralho','Aprendendo','Dominados']
const legends=['Sem cartão','No baralho','Aprendendo','Dominado']
const icons=[BookMarked,Languages,Grid3X3]
const percent=(n:number,total:number)=>total?(100*n/total).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%':'—'
const norm=(v:string)=>v.normalize('NFKC').toLowerCase().trim()
function StudyStats({db}:{db:Data}) {
  const [period,range]=useState(30)
  const now=new Date()
  const midnight=(i:number)=>new Date(now.getFullYear(),now.getMonth(),now.getDate()+i).getTime()
  const from=midnight(1-period)
  const reviews=db.reviews.filter(r=>r.stamp>=from && r.stamp<=now.getTime())
  const correct=reviews.filter(r=>r.grade>1).length
  const due=db.cards.filter(c=>c.reps && !c.suspended)
  const future=Array.from({length:7},(_,i)=>({label:i?new Date(midnight(i)).toLocaleDateString('pt-BR',{weekday:'short'}):'Hoje',count:0,end:midnight(i+1)}))
  for(const c of due) {
    const i=future.findIndex(d=>d.end>c.due)
    if (i>=0) future[i].count++
  }
  const max=Math.max(1,...future.map(d=>d.count))
  const weak=new Map<string,number>()
  for(const r of reviews) if(r.grade===1) weak.set(r.card,(weak.get(r.card)||0)+1)
  const trouble=due.filter(c=>weak.has(c.id)).sort((a,b)=>weak.get(b.id)!-weak.get(a.id)!).slice(0,8)
  return <div className="study-metrics">
    <section className="panel">
      <header><h3><TrendingUp/> Respostas</h3><select aria-label="Período das respostas" value={period} onChange={e=>range(+e.target.value)}>
        {[7,30,90,365].map(v=><option key={v} value={v}>{v} dias</option>)}</select></header>
      <div className="study-score"><strong>{percent(correct,reviews.length)}</strong><small>{num(correct)} acertos em {num(reviews.length)} respostas</small></div>
      <div className="grade-counts">{['Errei','Difícil','Bom','Fácil'].map((g,i)=><div key={g}><small>{g}</small><b>{num(reviews.filter(r=>r.grade===i+1).length)}</b></div>)}</div>
      {trouble.length>0 && <div className="struggle"><small>Mais erros</small>{trouble.map(c=><b key={c.id} title={c.reading}>{c.term} ×{weak.get(c.id)}</b>)}</div>}
    </section>
    <section className="panel">
      <header><h3><CalendarRange/> Próximos 7 dias</h3><small>{num(due.filter(c=>eligible(c,db.instant,now.getTime())).length)} para revisar agora</small></header>
      <div className="forecast">{future.map((d,i)=><div key={i}><b>{num(d.count)}</b><i style={{height:(d.count/max*55+3)+'px'}}/><small>{d.label}</small></div>)}</div>
      <small>Previsão do FSRS com atrasados em hoje. A fila pode mudar com o Instant.</small>
    </section>
  </div>
}

export function JlptProgress({api}:{api:Services}) {
  const {db}=api
  const [index,setIndex]=useState<Syllabus>()
  const [error,fail]=useState('')
  const [area,choose]=useState<Area>('Vocabulário')
  const [level,select]=useState(()=>levels.includes(setting(db,'jlpt.target'))?setting(db,'jlpt.target'):'N1')
  const [filter,by]=useState(-1)
  const [q,search]=useState('')
  const [page,turn]=useState(0)
  const saved=setting(db,'jlpt.saved','[]')
  const pinned=useMemo(()=>{
    try {const values:unknown=JSON.parse(saved); if(Array.isArray(values))return new Set<string>(values.filter(v=>typeof v==='string'))}catch{}
    return new Set<string>()
  },[saved])
  const [favorites,prioritize]=useState(false)
  const [key,open]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{let alive=true;void call<Syllabus>('jlpt').then(data=>{if(alive)setIndex(data)}).catch(e=>{if(alive)fail(notifyError(e))});return ()=>{alive=false}},[])
  const topics=useMemo(()=>index?course(db,index):[],[db,index])
  const groups=useMemo(()=>levels.map(n=>{
    const items=topics.filter(t=>t.level===n && t.area===area)
    const counts=statusNames.map((_,i)=>items.filter(t=>status(t)===i).length)
    return {n,items,counts}
  }),[topics,area])
  const {items,counts}=groups.find(g=>g.n===level)!
  const priority=useMemo(()=>topics.filter(t=>pinned.has(t.key)),[topics,pinned])
  const sample=useMemo(()=>favorites?priority.filter(t=>t.area===area):items,[favorites,priority,area,items])
  const corpus=useMemo(()=>db.examples.map(e=>e.sentence).join('\n'),[db])
  const sightings=useMemo(()=>{
    const found=new Set<string>()
    if(area==='Gramática') for(const t of sample){
      const phrase=t.term.replace(/[〜～~…]/gu,'').trim()
      if(phrase.length>=2 && corpus.includes(phrase)) found.add(t.key)
    }
    return found
  },[corpus,area,sample])
  const query=norm(q)
  const list=useMemo(()=>sample.filter(t=>(filter===-1 || (filter===4?sightings.has(t.key):status(t)===filter)) &&
    (!query||norm([t.term,t.reading,...(t.related||[])].join(' ')).includes(query))),[sample,query,filter,sightings])
  const kanji=area==='Kanji'
  const size=kanji?144:36
  const current=Math.min(page,Math.max(0,Math.ceil(list.length/size)-1))
  const visible=list.slice(current*size,(current+1)*size)
  const active=visible.find(t=>t.key===key)??visible[0]
  const examples=useMemo(()=>{
    const phrase=active?.term.replace(/[〜～~…]/gu,'').trim()
    return phrase?db.examples.filter(e=>e.sentence.includes(phrase)):[]
  },[active,db])
  function reset() {turn(0);open('')}
  function clear(){reset();by(-1);search('')}
  async function persist(key:string,value:string) {
    wait(true)
    try {await call('setting',{key,value});await api.refresh()}catch(e){api.msg(notifyError(e))}finally{wait(false)}
  }
  const target=setting(db,'jlpt.target','N1')
  if(!index)return <section className="panel">{error||'Cruzando os cartões com as listas do JLPT…'}</section>
  return <div className="jlpt-dash stack">
    <section className="jlpt-overview panel">
      <div className="study-goal">
        <header><h3><GraduationCap/> Preparação para o JLPT</h3>
          <button className="textbtn" disabled={busy||level===target} onClick={()=>void persist('jlpt.target',level)}><Target/>{target===level?'Minha meta':'Definir como meta'}</button>
        </header>
        <div className="study-big"><strong>{level}</strong><div><b>{num(counts[3])} de {num(items.length)}</b><small>{area} · domínio estimado</small></div>
          <span>{percent(counts[3],items.length)}</span></div>
        <div className="study-areas">{areas.map((a,i)=>{
          const Icon=icons[i]
          return <button key={a} aria-pressed={a===area} onClick={()=>{choose(a);clear()}}><Icon/>{a}<small>{num(topics.filter(t=>t.level===level && t.area===a).length)}</small></button>
        })}</div>
        <div className="study-counts">{statusNames.map((name,i)=>
          <button key={name} aria-pressed={filter===i} data-step={i} onClick={()=>{prioritize(false);by(i===filter?-1:i);reset()}}>
            <small><i/>{name}</small><b>{num(counts[i])}</b></button>)}</div>
      </div>
      <div className="study-levels">
        <header><h3><Library/> Cobertura por nível</h3><small>Domínio</small></header>
        {groups.map(({n,counts,items})=><button key={n} onClick={()=>{select(n);prioritize(false);clear()}} aria-pressed={n===level}>
          <b>{n}{target===n && <Target/>}</b>
          <span className="level-track">{[3,2,1,0].map(i=><i key={i} data-step={i} title={num(counts[i])+' · '+statusNames[i]} style={{flex:counts[i]}}/>)}</span>
          <small>{num(counts[3])} / {num(items.length)}</small><b>{percent(counts[3],items.length)}</b><ChevronRight/>
        </button>)}
      </div>
    </section>
    <section className="study-explorer panel">
      <div className="study-bookmarks">
        <button aria-pressed={favorites} onClick={()=>{prioritize(!favorites);clear()}}>
          <Bookmark/> Prioridades · {num(priority.length)}
        </button>
        {!!priority.length && <><progress aria-label="Domínio das prioridades" max={priority.length} value={priority.filter(t=>status(t)===3).length}/><small>{num(priority.filter(t=>status(t)===3).length)} de {num(priority.length)} em domínio</small></>}
        {!priority.length && <small>Selecione um item e marque o que quer estudar a seguir.</small>}
        {area==='Gramática' && <button aria-pressed={filter===4} onClick={()=>{by(filter===4?-1:4);reset()}}>Nos exemplos · {num(sightings.size)}</button>}
      </div>
      <header><h3><Brain/> {area} · {favorites?'Prioridades de N5 a N1':level} <small>{num(list.length)}</small></h3>
        <label className="study-query"><Search/><input value={q} placeholder="Termo, leitura ou palavra" onChange={e=>{search(e.target.value);reset()}}/></label>
        <select aria-label="Estado de estudo" value={filter} onChange={e=>{by(+e.target.value);reset()}}><option value={-1}>Todos os estados</option>{area==='Gramática' && <option value={4}>Nos exemplos</option>}{statusNames.map((s,i)=><option key={i} value={i}>{s}</option>)}</select>
      </header>
      <div className="study-inspector">
        <div>
          <div className={kanji?'kanji-matrix':'topic-cells'}>{visible.map(t=>
            <button lang="ja" key={t.key} title={t.term+' · '+legends[status(t)]} data-step={status(t)} aria-pressed={t===active} onClick={()=>open(t.key)}>
              {!kanji && <i/>}<b>{t.term}{pinned.has(t.key) && !kanji && <Bookmark/>}</b>{!kanji && t.reading!==t.term && <small>{t.reading}</small>}
            </button>)}</div>
          {!list.length && <p>Nenhum item neste filtro. <button className="textbtn" onClick={()=>{prioritize(false);clear()}}>Limpar filtros</button></p>}
          {list.length>size && <footer>
            <button className="icon" aria-label="Página anterior" disabled={!current} onClick={()=>turn(current-1)}><ArrowLeft/></button>
            {current+1} / {Math.ceil(list.length/size)}
            <button className="icon" aria-label="Próxima página" disabled={(current+1)*size>=list.length} onClick={()=>turn(current+1)}><ArrowRight/></button>
          </footer>}
        </div>
        {active && <aside>
          <small data-step={status(active)}><i/>{active.level} · {legends[status(active)]} · {active.cards} {active.cards===1?'cartão':'cartões'}</small>
          <strong lang="ja">{active.term}</strong>
          {active.reading!==active.term && <span lang="ja">{active.reading}</span>}
          <button className="secondary" disabled={busy} aria-pressed={pinned.has(active.key)} onClick={()=>{
            const values=new Set(pinned)
            if(values.has(active.key))values.delete(active.key);else values.add(active.key)
            void persist('jlpt.saved',JSON.stringify([...values]))
          }}><Bookmark/>{pinned.has(active.key)?'Remover das prioridades':'Priorizar estudo'}</button>
          {active.meaning && <p>{active.meaning}</p>}
          {active.related && <p lang="ja">{active.related.join('　')}</p>}
          <label><CheckCheck/> Domínio
            <select disabled={busy} value={active.manual?active.status:''} onChange={e=>void persist('study:'+active.key,e.target.value)}>
              <option value="">Automático</option>{states.map(s=><option key={s}>{s}</option>)}
            </select>
          </label>
          <small>Em {num(examples.length)} exemplos da coleção · busca literal</small>
          {examples.slice(0,3).map(e=><p lang="ja" key={e.id}>{e.sentence}</p>)}
          {!examples.length && active.example && <p lang="ja">{active.example}</p>}
          {active.source &&  <small>{active.source}</small>}
        </aside>}
      </div>
      <details><summary><CircleHelp/> Como o Nagi calcula o domínio</summary>
        <p>O Nagi usa os níveis dos dicionários e das lições disponíveis. {index.words.length?'':'Sem lista de vocabulário, usamos apenas as lições iniciais. '}A cobertura é uma estimativa de estudo, sem equivalência com a nota do exame. O filtro de gramática procura sequências literais de pelo menos dois caracteres nos exemplos. Uma ocorrência pode ter outro sentido e não concede domínio.</p>
        <p>O melhor cartão do termo e leitura conta uma vez. Domínio automático exige 3 revisões, estabilidade de 21 dias e revisão em dia. A marcação manual tem prioridade. O nível do kanji vem da palavra mais básica. Duas palavras distintas dominadas indicam domínio estimado do kanji.</p>
      </details>
    </section>
    <StudyStats db={db}/>
  </div>
}
