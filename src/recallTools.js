// No source text or definition is retained in the consultation counter.
const key='nagi.lookup.v1'
function read(storage){
  try{return JSON.parse(storage.getItem(key))||{}}catch{return {}}
}
function save(storage,data){
  try{storage.setItem(key,JSON.stringify(data))}catch{/* A full store must not block reading. */}
}
export function logVisit(storage,work,term,now=Date.now(),action='visit',reading,kind){
  const data=read(storage),id=JSON.stringify([work,term.normalize('NFKC')])
  let events=data.events||[],ignored=data.ignored||[]
  if(action==='toggle'){
    data.off=!data.off
    if(data.off){events=[];storage.removeItem?.('nagi.encounters')}
  }
  if(action==='ignore'&&work){
    ignored=ignored.includes(id)?ignored.filter(x=>x!==id):[id,...ignored].slice(0,500)
    events=events.filter(x=>x.id!==id)
  }
  const skip=ignored.includes(id)
  let record=events.find(x=>x.id===id)
  if(action==='visit'&&!data.off&&!skip&&term&&(!record||now-record.last>=30000)){
    record={id,last:now,reading,kind,count:(record?.count||0)+1}
    events=[record,...events.filter(x=>x.id!==id)].slice(0,1500)
  }
  if(action!=='read')save(storage,{...data,events,ignored})
  return {off:!!data.off,skip,count:record?.count||0}
}
export function preferences(storage,change){
  const data=read(storage)
  if(change)save(storage,Object.assign(data,change))
  return {profile:data.profile||'all',recall:!!data.recall}
}
export function profileRows(rows,name){
  if(name==='quick'){
    const seen=new Set()
    return rows.filter(r=>{
      const id=JSON.stringify([r.surface||r.target,r.term,r.reading])
      if(seen.has(id))return false
      seen.add(id);return true
    })
  }
  if(name==='mono')return rows.filter(r=>{
    const plain=(r.definition||'').replace(/<[^>]*>/g,'')
    return /[ぁ-ゖァ-ヶ]/u.test(plain)&&
      (plain.match(/[ぁ-ゖァ-ヶ一-龯]/gu)||[]).length>(plain.match(/[A-Za-z]/g)||[]).length
  })
  if(name==='grammar')return rows.filter(r=>r.kind==='grammar')
  return rows
}
export function commonSense(cards,examples,work,term){
  const rows=new Map(cards.filter(c=>c.term===term).map(c=>[c.id,c]))
  const counts=new Map()
  for(const e of examples){
    if(e.work!==work||!rows.has(e.card))continue
    const c=rows.get(e.card),k=JSON.stringify([c.reading,c.definition])
    counts.set(k,{reading:c.reading,definition:c.definition,count:(counts.get(k)?.count||0)+1})
  }
  return [...counts.values()].sort((a,b)=>b.count-a.count)[0]
}
const godan={'う':['え','わ','い','った','って'],'く':['け','か','き','いた','いて'],'ぐ':['げ','が','ぎ','いだ','いで'],
  'す':['せ','さ','し','した','して'],'つ':['て','た','ち','った','って'],'ぬ':['ね','な','に','んだ','んで'],
  'ぶ':['べ','ば','び','んだ','んで'],'む':['め','ま','み','んだ','んで'],'る':['れ','ら','り','った','って']}
const explanation={
  Potencial:'capacidade ou possibilidade',Passiva:'o sujeito recebe a ação',Causativa:'fazer ou deixar alguém agir',
  'Causativa passiva':'ser levado a agir',Negação:'a ação não ocorre',Passado:'situa a ação antes do momento de referência',
  'Forma て':'liga a ação à expressão seguinte',Polidez:'registro cortês',Aspecto:'ação em curso ou estado resultante',
  Desejo:'vontade de realizar a ação',Honorífica:'respeito ao sujeito',Conclusão:'ação concluída, às vezes com arrependimento'
}
// Build from a dictionary candidate, never infer a reading from a spelling alone.
export function paths(term,surface){
  const result=[]
  if(!term||!surface||term===surface)return result
  const add=(...steps)=>{
    if(steps.at(-1)[1]!==surface)return
    result.push(steps.map(([label,form])=>({label,form,help:explanation[label]})))
  }
  const end=term.slice(-1), stem=term.slice(0,-1)
  function verb(neg,polite,past,te,...chain){
    const step=(label,s)=>add(...chain,[label,s])
    step('Negação',neg+'ない')
    add(...chain,['Negação',neg+'ない'],['Passado',neg+'なかった'])
    step('Passado',past);step('Forma て',te);step('Polidez',polite+'ます')
    add(...chain,['Polidez',polite+'ます'],['Passado',polite+'ました'])
    add(...chain,['Polidez',polite+'ます'],['Negação',polite+'ません'])
    add(...chain,['Polidez',polite+'ます'],['Negação',polite+'ません'],['Passado',polite+'ませんでした'])
    step('Desejo',polite+'たい')
    add(...chain,['Desejo',polite+'たい'],['Passado',polite+'たかった'])
    const link=[...chain,['Forma て',te]]
    add(...link,['Aspecto',te+'いる'])
    add(...link,['Aspecto',te+'いる'],['Passado',te+'いた'])
    add(...link,['Aspecto',te+'いる'],['Negação',te+'いない'])
    add(...link,['Aspecto',te+'いる'],['Negação',te+'いない'],['Passado',te+'いなかった'])
    add(...link,['Conclusão',te+'しまう'])
    add(...link,['Conclusão',te+'しまう'],['Passado',te+'しまった'])
  }
  function derived(label,root){
    const first=[label,root+'る']
    add(first)
    verb(root,root,root+'た',root+'て',first)
  }
  if(term.endsWith('する')){
    const s=term.slice(0,-2)
    verb(s+'し',s+'し',s+'した',s+'して')
    derived('Potencial',s+'でき');derived('Passiva',s+'され');derived('Causativa',s+'させ');derived('Causativa passiva',s+'させられ')
  }else if(godan[end]){
    const [can,neg,p,past,te]=godan[end]
    const iku=term.endsWith('行く')
    if(!term.endsWith('来る')){
      verb(stem+neg,stem+p,stem+(iku?'った':past),stem+(iku?'って':te))
      derived('Potencial',stem+can)
      derived('Passiva',stem+neg+'れ')
      derived('Causativa',stem+neg+'せ')
      derived('Causativa passiva',stem+neg+'せられ')
      if(end!=='す')derived('Causativa passiva',stem+neg+'され')
    }
    if(end==='る'){
      verb(stem,stem,stem+'た',stem+'て')
      for(const label of ['Potencial','Passiva','Honorífica'])derived(label,stem+'られ')
      derived('Causativa',stem+'させ');derived('Causativa passiva',stem+'させられ')
    }
  }else if(end==='い'){
    add(['Negação',stem+'くない'])
    add(['Negação',stem+'くない'],['Passado',stem+'くなかった'])
    add(['Passado',stem+'かった'])
  }
  return result
}
export function contrast(term,steps){
  const [word,s,can,neg,p,past,te]=term==='書く'?['読む','読','め','ま','み','んだ','んで']:['書く','書','け','か','き','いた','いて']
  const labels=steps.map(x=>x.label)
  const derived={Potencial:can,Passiva:neg+'れ',Causativa:neg+'せ','Causativa passiva':neg+'せられ',Honorífica:neg+'れ'}
  let form=word,root=s,other=false
  for(const label of labels){
    if(derived[label]){root=s+derived[label];other=true;form=root+'る'}
    else if(label==='Polidez')form=root+(other?'':p)+'ます'
    else if(label==='Negação')form=form.endsWith('ます')?form.slice(0,-2)+'ません':root+(other?'':neg)+'ない'
    else if(label==='Passado'){
      if(form.endsWith('ません'))form+='でした'
      else if(form.endsWith('ます'))form=form.slice(0,-2)+'ました'
      else if(form.endsWith('ない')||form.endsWith('たい'))form=form.slice(0,-1)+'かった'
      else if(form.endsWith('しまう'))form=form.slice(0,-1)+'った'
      else form=root+(other?'た':past)
    }else if(label==='Forma て')form=root+(other?'て':te)
    else if(label==='Aspecto'){root=form+'い';form=root+'る';other=true}
    else if(label==='Desejo')form=root+(other?'':p)+'たい'
    else if(label==='Conclusão')form+='しまう'
  }
  return {word,answer:form}
}
