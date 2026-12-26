import {commonSense,logVisit,paths,contrast} from './recallTools.js'
export function mountRecall(el,options){
  const {work,term,surface,cards,examples,storage=localStorage}=options
  const node=(parent,tag,text)=>{
    const e=document.createElement(tag)
    if(text!=null)e.textContent=text
    parent.append(e)
    return e
  }
  const button=(parent,label,fn)=>{
    const b=node(parent,'button',label)
    b.type='button'
    b.onclick=fn
    return b
  }
  el.replaceChildren()
  el.className='recall'
  const details=node(el,'details'),summary=node(details,'summary')
  const inside=node(details,'div')
  inside.className='recall-inside'
  const learned=commonSense(cards,examples,work,term)
  const ex=node(inside,'div')
  const analysis=paths(term,surface)
  const optionsText=analysis.map(p=>p.map(x=>x.label).join(' · '))
  const explain=node(inside,'div')
  if(analysis.length){
    const choice=node(explain,'select')
    choice.setAttribute('aria-label','Interpretações possíveis')
    optionsText.forEach((s,i)=>node(choice,'option',s).value=String(i))
    choice.hidden=analysis.length===1
    const detail=node(explain,'div')
    function revealPath(){
      const path=analysis[+choice.value]
      detail.replaceChildren()
      const steps=node(detail,'ol')
      node(steps,'li',term+' · Forma de dicionário')
      const more=button(detail,'Próxima transformação',()=>advance())
      let i=0
      function advance(){
        const step=path[i++]
        node(steps,'li',step.form+' · '+step.label+' — '+step.help)
        if(i===path.length){
          more.remove()
          const quiz=contrast(term,path)
          const prompt=node(detail,'label','Aplique a mesma flexão a '+quiz.word)
          const answer=node(prompt,'input')
          answer.lang='ja';answer.autocomplete='off'
          const check=button(detail,'Conferir',()=>{
            feedback.textContent=answer.value.trim().normalize('NFKC')===quiz.answer?'Certo!':'Uma resposta possível é '+quiz.answer
          })
          const feedback=node(detail,'small')
          feedback.setAttribute('role','status')
          answer.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'){e.preventDefault();check.click()}}
        }
      }
      if(options.mobile)advance()
      else while(i<path.length)advance()
    }
    choice.onchange=revealPath
    revealPath()
  }
  const hist=node(inside,'div')
  hist.className='recall-row'
  const history=button(hist,'',()=>visit('toggle'))
  const ignore=work?button(hist,'',()=>visit('ignore')):null
  const count=node(inside,'small')
  function visit(action){
    if(!el.isConnected)return
    const result=logVisit(storage,work,term,Date.now(),action,options.reading,options.kind)
    count.textContent=result.skip?'Ignorado nesta obra. O domínio não muda.':result.off?'Histórico desligado':result.count+' consulta(s) '+(work?'nesta obra':'no dicionário')
    history.textContent=result.off?'Ativar histórico':'Apagar e desligar histórico'
    if(ignore)ignore.textContent=result.skip?'Voltar a contar':'Ignorar nesta obra'
  }
  summary.textContent=analysis.length?surface+' → '+term+' · '+(analysis.length>1?'Interpretações possíveis':optionsText[0]):'Uso e histórico'
  if(learned)ex.textContent='Mais salvo nesta obra · '+learned.count+'× · '+learned.reading+' · '+String(learned.definition).slice(0,190)
  else ex.textContent=work?'Este termo ainda não tem exemplo salvo nesta obra.':''
  visit('read')
  const timer=setTimeout(()=>{if(!el.closest('[hidden]'))visit('visit')},550)
  return ()=>clearTimeout(timer)
}
