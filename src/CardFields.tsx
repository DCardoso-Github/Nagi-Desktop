import { useState } from 'react'
import { RichEditor, renderRich } from './RichText'
import { GlossText } from './CardAppearance'
import { Listen } from './ui'
import { AudioLines, BookOpen, CalendarClock, FileText, History, Languages, Layers3, Link2, ListChecks, MessageSquareText, NotebookPen, PencilLine, Tags, TextCursorInput } from 'lucide-react'
import { type Card, type Data, type Example, url } from './core'

type Fragment = Pick<Example, 'id'|'sentence'|'target'|'offset16'|'translation'|'prompt'|'focus'>
export const fields = (c:Card) => ({
  definitionRich:c.definitionRich||'',memoRich:c.memoRich||'',
  term:c.term, reading:c.reading, definition:c.definition, source:c.source || '', deck:c.deck,
  labels:c.labels || '', memo:c.memo || '', related:c.related || '', exampleEdits:[] as Fragment[],
})
type Draft = ReturnType<typeof fields>
const date = (stamp:number) => stamp ? new Date(stamp).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}) : '—'
function hits(text:string, word:string) {
  const offsets:number[]=[]
  if(word.trim()) for(let n=text.indexOf(word);n>=0;n=text.indexOf(word,n+1)) offsets.push(n)
  return offsets
}

export function CardFields({db,card,form,change}:{db:Data;card:Card;form:Draft;change:(v:Draft)=>void}) {
  const [tab,set] = useState(0)
  const [notice,msg]=useState('')
  const examples = db.examples.filter(e=>e.card===card.id)
  const reviews = db.reviews.filter(r=>r.card===card.id).sort((a,b)=>b.stamp-a.stamp)
  const field = (key:Exclude<keyof Draft,'exampleEdits'>, title:string, Icon:typeof Tags, rows=0, tip='') => {
    const props={value:form[key],placeholder:tip,lang:['term','reading','definition','related'].includes(key)?'ja':undefined}
    const update=(value:string)=>change({...form,[key]:value})
    return <label className={'field-'+key}><span><Icon/>{title}</span>
      {rows ? <textarea {...props} rows={rows} onChange={e=>update(e.target.value)} /> :
        <input {...props} list={key==='deck'?'browser-decks':undefined} onChange={e=>update(e.target.value)} />}
    </label>
  }
  return <>
    <nav className="card-switch">
      {([[PencilLine,'Campos'],[MessageSquareText,'Exemplos · '+examples.length],[History,'Histórico']] as const).map(([Icon,name],i)=>
        <button key={name} type="button" aria-pressed={tab===i} onClick={()=>set(i)}><Icon/>{name}</button>)}
    </nav>
    {tab===0 && <>
      <div className="field-pair">{field('term','Termo',TextCursorInput)}{field('reading','Leitura',Languages)}</div>
      {card.word_audio && <div className="field-track"><AudioLines/><audio aria-label="Pronúncia" controls preload="none" src={url(card.word_audio)}/></div>}
      <div className="rich-label"><span><BookOpen/>Definição</span>{form.source&&<small>{form.source}</small>}</div>
      <RichEditor title="Definição" content={renderRich(form.definitionRich)??<GlossText value={form.definition}/>}
        onChange={(definition,definitionRich)=>change({...form,definition,definitionRich})}/>
      {field('source','Fonte da definição',FileText,0,'Dicionário ou referência')}
      <div className="field-pair">{field('deck','Baralho',Layers3)}{field('labels','Etiquetas',Tags,0,'Separar por vírgula')}</div>
      <div className="rich-label"><span><NotebookPen/>Nota pessoal</span></div>
      <RichEditor title="Nota pessoal" content={renderRich(form.memoRich)??form.memo}
        onChange={(memo,memoRich)=>change({...form,memo,memoRich})}/>
      {field('related','Expressões relacionadas',Link2,2)}
    </>}
    {tab===1 && (!examples.length ? <p>Este cartão ainda não tem exemplos vinculados.</p> : examples.map((ex,i)=>{
      const {id,sentence,target,offset16,translation,prompt,focus}=ex
      const item=form.exampleEdits.find(f=>f.id===id) || {id,sentence,target,offset16,translation,prompt,focus}
      const positions=hits(item.sentence,item.target)
      const save=(patch:Partial<Fragment>)=>{
        const next={...item,...patch}
        if ('sentence' in patch || 'target' in patch) {
          const matches=hits(next.sentence,next.target)
          next.offset16=matches.includes(next.offset16)?next.offset16:(matches[0]??-1)
        }
        change({...form,exampleEdits:[...form.exampleEdits.filter(f=>f.id!==id),next]})
      }
      const start=item.offset16
      return <section className="example-edit" key={id}>
        <strong>{i+1} · {db.works.find(w=>w.id===ex.work)?.title || 'Exemplo'}</strong>
        {ex.image && <img loading="lazy" alt="Imagem do exemplo" src={url(ex.image)} />}
        {ex.tts && ex.sentence===item.sentence && <small>VOICEVOX:{ex.tts===3?'ずんだもん':'四国めたん'}</small>}
        {ex.voice && (!ex.synth || (ex.tts && ex.sentence===item.sentence)) ? <audio aria-label="Áudio da frase" controls preload="none" src={url(ex.voice)}/> :
          <Listen file="" label="Ouvir com VOICEVOX" phrase={item.sentence} msg={msg}/>}
        {notice && <small role="status">{notice}</small>}
        {positions.includes(start) && <p lang="ja">{item.sentence.slice(0,start)}<mark>{item.target}</mark>{item.sentence.slice(start+item.target.length)}</p>}
        <label>Frase<textarea lang="ja" rows={3} value={item.sentence} onChange={e=>save({sentence:e.target.value})}/></label>
        <label>Trecho destacado<input lang="ja" value={item.target} onChange={e=>save({target:e.target.value})}/></label>
        {positions.length>1 && <label>Ocorrência<select value={start} onChange={e=>save({offset16:Number(e.target.value)})}>
          {positions.map((n,j)=><option key={n} value={n}>{j+1}ª · posição {n+1}</option>)}</select></label>}
        {!positions.includes(start) && <small role="alert">Insira um destaque que apareça na frase.</small>}
        <label>Tradução<textarea rows={2} value={item.translation||''} onChange={e=>save({translation:e.target.value})}/></label>
        <label>Pergunta<input value={item.prompt||''} onChange={e=>save({prompt:e.target.value})}/></label>
        <label>Foco do estudo<input value={item.focus||''} onChange={e=>save({focus:e.target.value})}/></label>
      </section>
    }))}
    {tab===2 && <section className="card-history">
      <strong><CalendarClock/> Agendamento</strong>
      {Object.entries({'Modelo':card.anki || (card.kind==='grammar'?'Gramática':'Vocabulário'),'JLPT':card.level || 'Sem nível','Criado':date(card.created),
        'Última revisão':date(card.last_review),'Próxima revisão':card.suspended?'Suspenso':card.reps?date(card.due):'Novo',
        'Estabilidade':card.reps?card.stability.toFixed(1)+' dias':'—','Revisões':card.reps}).map(([k,v])=><div key={k}><small>{k}</small><b>{v}</b></div>)}
      <strong><ListChecks/> Respostas · {reviews.length}</strong>
      {reviews.map((r,i)=><div key={r.id||i}><small>{date(r.stamp)}</small><b>{['','Errei','Difícil','Bom','Fácil'][r.grade]||r.grade}</b></div>)}
    </section>}
  </>
}
