// The same protocol runs on desktop and Android. Credentials and file bytes stay native.
export const VAULT = '73446eda-6958-4bcc-8b6c-3187ee5b4519'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const deviceFile = /^nagi-([0-9a-f-]{36})\.json$/
const digest = /^[0-9a-f]{64}$/
const chunk = 4 * 1024 * 1024
const ext = /^(jpg|jpeg|png|webp|webm|mp3|ogg|opus|oga|m4b|m4a|flac|aac|wav|gif|avif|gz|db)$/
const slots = /^(dictionary|bank|word|image|voice)$/
const legacyWork = a => ['work','cover','subtitle','narration'].includes(a?.slot)
export const keyOf = a => a.slot + ':' + a.id
export function clean(a) {
  if (!a || !slots.test(a.slot) || typeof a.id !== 'string' || !a.id || a.id.length>300 ||
    typeof a.title!=='string'||!a.title.trim()||a.title.length>500||typeof a.kind!=='string'||a.kind.length>60||
    !ext.test(a.ext)||!Number.isSafeInteger(a.size)||a.size<1||a.size>64*1024**3 ||
    !Array.isArray(a.parts)||a.parts.length!==Math.ceil(a.size/chunk)||!a.parts.every(x=>typeof x==='string'&&digest.test(x))) throw Error('Item de nuvem inválido.')
  const {slot,id,title,kind,size,parts,updated}=a
  return {slot,id,title,kind,size,parts,ext:a.ext,updated:Number.isSafeInteger(updated)?updated:0}
}
export function collection(peers){
  const index = new Map()
  for (const peer of peers) for (const record of peer.catalog || []) {
    if(legacyWork(record))continue
    const item = clean(record), key = keyOf(item)
    if (!index.has(key)||index.get(key).updated<item.updated) index.set(key,item)
  }
  return [...index.values()]
}
function validate(doc,id){
  if (!doc||![1,2].includes(doc.version)||doc.device!==id||doc.vault!==VAULT||!uuid.test(id)||!Array.isArray(doc.works)||
    !doc.cards||!doc.examples||!Array.isArray(doc.reviews)||!Array.isArray(doc.catalog||[]))throw Error('Coleção incompatível ou incompleta.')
  collection([doc])
  return doc
}
export async function storeFor(provider,io){
  if(!['google','microsoft'].includes(provider))throw Error('Conecte uma conta.')
  const google=provider==='google', files=new Map()
  async function request(method,path,args={}){
    for(let retry=0;;retry++){
      try{return await io('http',{provider,method,path,...args})}
      catch(e){
        if(retry>=2||method==='POST'||!/\b(429|50[0234])\b/.test(String(e)))throw e
        await new Promise(r=>setTimeout(r,1000*2**retry))
      }
    }
  }
  const base='/drive/v3/files'
  const ms='/v1.0/me/drive/'
  const root=google?'':(await request('GET',ms+'special/approot')).id
  if(!google&&!root)throw Error('A área privada da Nagi não está disponível.')
  let path=google?base+'?spaces=appDataFolder&q=trashed%3Dfalse&pageSize=1000&fields=nextPageToken,files(id,name,size,modifiedTime)':
    ms+'items/'+encodeURIComponent(root)+'/children?$select=id,name,size,lastModifiedDateTime&$top=200'
  const first=path, seen=new Set()
  while(path){
    if(seen.has(path)||seen.size>=2000)throw Error('Falha ao listar arquivos.')
    seen.add(path)
    const page=await request('GET',path)
    for(const file of (google?page.files:page.value)){
      if(!Number(file.size)||!/^nagi-/.test(file.name)||!file.id)continue
      const stamp=Date.parse(file.modifiedTime||file.lastModifiedDateTime)||0
      if(!files.has(file.name)||files.get(file.name).stamp<stamp)files.set(file.name,{id:file.id,stamp,size:Number(file.size)})
    }
    path=''
    if(google&&page.nextPageToken)path=first+'&pageToken='+encodeURIComponent(page.nextPageToken)
    if(!google&&page['@odata.nextLink']){
      const next=new URL(page['@odata.nextLink'])
      if(next.origin!=='https://graph.microsoft.com')throw Error('Origem inesperada.')
      path=next.pathname+next.search
    }
  }
  return {
    files,
    async get(name,target){
      if(!files.has(name))throw Error('O arquivo ainda não está completo na nuvem.')
      const id=encodeURIComponent(files.get(name).id)
      return request('GET',google?base+'/'+id+'?alt=media':ms+'items/'+id+'/content',{target})
    },
    async put(name,args,size){
      let id=files.get(name)?.id
      if(google&&!id){
        id=(await request('POST',base+'?fields=id',{json:{name,parents:['appDataFolder']}})).id
        if(!id)throw Error('Não foi possível reservar o arquivo.')
      }
      const path=google?'/upload'+base+'/'+encodeURIComponent(id)+'?uploadType=media':
          ms+'items/'+encodeURIComponent(root)+':/'+name+':/content'
      const uploaded=await request(google?'PATCH':'PUT',path,args)
      if(!uploaded?.id)throw Error('O provedor não confirmou o envio.')
      files.set(name,{id:uploaded.id,size})
    }
  }
}
// Each device only advances the clock for preferences it actually changed.
// An empty or partly installed device inherits the full list from the cloud.
function preferences(mine,previous,peers,local,initial){
  const docs=[previous,...peers].filter(Boolean)
  const dictionaries=local.filter(x=>x.slot==='dictionary')
  const names=dictionaries.map(x=>x.id), installed=new Set(names)
  const valid=t=>typeof t==='string'&&t.length>0&&t.length<=300
  const states=d=>Array.isArray(d?.dictionaryStates)?d.dictionaryStates.filter(s=>
    valid(s?.title)&&typeof s.enabled==='boolean'&&Number.isSafeInteger(s.updated)):[]
  const last=new Map(states(previous).map(s=>[s.title,s]))
  const flags=new Map()
  let order=[], orderedAt=0, writer=''
  for(const doc of docs){
    for(const s of states(doc)){
      const old=flags.get(s.title)
      if(!old||old.updated<s.updated||(old.updated===s.updated&&!s.enabled))
        flags.set(s.title,{title:s.title,enabled:s.enabled,updated:s.updated})
    }
    if(!Array.isArray(doc.order)||!doc.order.length)continue
    // Older manifests contained the sort order but had no preference clocks.
    const at=Array.isArray(doc.dictionaryStates)&&Number.isSafeInteger(doc.orderedAt)?doc.orderedAt:1
    if(at>orderedAt||(at===orderedAt&&doc.device>writer)){
      order=doc.order.filter(valid)
      orderedAt=at
      writer=doc.device
    }
  }
  for(const {id,enabled} of dictionaries){
    const value=enabled!==false&&enabled!==0
    const old=last.get(id), best=flags.get(id)
    const changed=old&&old.enabled!==value
    if(changed||!best||(!old&&initial>best.updated))
      flags.set(id,{title:id,enabled:value,updated:changed?Math.max(Date.now(),best.updated+1):initial})
  }
  const before=Array.isArray(previous?.order)?previous.order.filter(t=>installed.has(t)&&last.has(t)):[]
  const edited=before.length>1&&names.filter(t=>last.has(t)).some((t,i)=>t!==before[i])
  if(edited||(!last.size&&names.length&&initial>orderedAt)){
    order=[...names,...order]
    orderedAt=edited?Math.max(Date.now(),orderedAt+1):initial
  }
  mine.order=[...new Set([...order,...names,...Array.from(flags.keys()).sort()])]
  mine.orderedAt=orderedAt
  mine.dictionaryStates=mine.order.map(t=>flags.get(t)).filter(Boolean)
  return dictionaries.map(d=>({title:d.id,enabled:d.enabled!==false&&d.enabled!==0}))
}

function plan(mine,previous,peers,sources,files){
  const local=new Map(sources.filter(a=>slots.test(a.slot)).map(a=>[keyOf(a),a]))
  const excluded=new Set(sources.filter(a=>a.slot==='removed').map(a=>'dictionary:'+a.id))
  const remote=new Map(collection([...peers,mine]).map(a=>[keyOf(a),a]))
  const complete=a=>a.parts.every((sha,i)=>files.get('nagi-'+sha+'.bin')?.size===Math.min(chunk,a.size-i*chunk))
  const uploads=[], downloads=[]
  const signatures={}
  for(const [key,item] of local){
    const old=previous?.signatures?.[key], record=remote.get(key)
    const stamp=typeof item.stamp==='string'&&/^\d+(:\d+)*$/.test(item.stamp)?item.stamp:null
    if(stamp)signatures[key]=stamp
    if(!record||!complete(record)||(stamp&&old&&old!==stamp))uploads.push(item)
  }
  for(const [key,item] of remote){
    if(local.has(key)||excluded.has(key))continue
    if(!['dictionary','bank'].includes(item.slot)){
      const table=item.slot==='word'?'cards':'examples'
      if(![mine,...peers].some(d=>Object.hasOwn(d[table],item.id)))continue
    }
    downloads.push(key)
  }
  // Put small attachments first so a large voice bank never blocks card audio.
  const rank=a=>a.slot==='bank'?2:a.slot==='dictionary'?1:0
  uploads.sort((a,b)=>rank(a)-rank(b))
  downloads.sort((a,b)=>rank(remote.get(a))-rank(remote.get(b)))
  return {uploads,downloads,signatures}
}
// One writer per installation. Only commit the local catalogue after provider confirmation.
export async function synchronize(io,account,job={},progress=()=>{},stage=()=>{}){
  const {device,provider}=account
  if(!uuid.test(device))throw Error('Identificador de dispositivo inválido.')
  if((job.upload||[]).some(a=>!slots.test(a.slot))||(job.download||[]).some(key=>!slots.test(key.split(':')[0])))
    throw Error('Envie arquivos de obras pela rede local.')
  stage("Consultando a nuvem")
  const store=await storeFor(provider,io)
  const peers=[],name='nagi-'+device+'.json'
  let previous
  const manifests=[...store.files.keys()].filter(file=>deviceFile.test(file)).sort()
  for(const [index,file] of manifests.entries()){
    stage("Lendo coleções",index+1,manifests.length)
    const id=file.match(deviceFile)?.[1]
    if(!id)continue
    const peer=validate(await store.get(file),id)
    if(id===device)previous=peer
    else peers.push(peer)
  }
  stage("Combinando cartões, revisões e progresso")
  const mine=validate(await io('exchange',{peers,previous,device,vault:VAULT,choices:job.choices||[]}),device)
  mine.catalog=previous?.catalog?.filter(a=>!legacyWork(a)).map(clean)||[]
  const automatic=!job.upload&&!job.download
  let uploads=job.upload||[], downloads=job.download||[], baseline, signatures
  let sent=JSON.stringify(previous)
  async function publish(){
    const body=JSON.stringify(mine)
    if(body!==sent){await store.put(name,{json:mine});sent=body}
  }
  async function commit(partial){
    const all=[...peers,mine], catalog=collection(all)
    const order=automatic?mine.order:all.filter(d=>Array.isArray(d.order)&&d.order.length).sort((a,b)=>b.orderedAt-a.orderedAt)[0]?.order||[]
    await io('commit',{peers:all,catalog,order,baseline,states:mine.dictionaryStates,partial,last:Date.now()})
    return catalog
  }
  if(automatic){
    stage('Conferindo dicionários, pronúncias e mídias')
    const sources=await io('sources',{})
    baseline=preferences(mine,previous,peers,sources,job.mobile?1:2)
    ;({uploads,downloads,signatures}=plan(mine,previous,peers,sources,store.files))
    mine.signatures={...previous?.signatures}
    if(uploads.length||downloads.length){
      // Publish study records first. A partial commit never advances the last success time.
      await publish()
      await commit(true)
      const flags=new Map(mine.dictionaryStates.map(s=>[s.title,s.enabled]))
      baseline=baseline.map(row=>({title:row.title,enabled:flags.get(row.title)}))
        .sort((a,b)=>mine.order.indexOf(a.title)-mine.order.indexOf(b.title))
    }
  }
  const count=uploads.length+downloads.length
  for(const [position,item] of uploads.entries()){
    stage(automatic?'Preparando envio · '+item.title:'Preparando envio',position+1,count)
    const key=keyOf(item)
    try{
      const {ext,size}=await io('prepare',{key})
      if(!size||size>64*1024**3)throw Error('Tamanho de arquivo incompatível.')
      const parts=[]
      for(let index=0;index<Math.ceil(size/chunk);index++){
        progress(item.title,index*chunk,size,'Enviando')
        const {sha}=await io('digest',{key,index})
        if(!digest.test(sha))throw Error('Bloco inválido.')
        const file='nagi-'+sha+'.bin', bytes=Math.min(chunk,size-index*chunk)
        if(store.files.get(file)?.size!==bytes)await store.put(file,{source:{key,index,sha}},bytes)
        parts.push(sha)
      }
      const record=clean({...item,size,ext,parts,updated:Date.now()})
      mine.catalog=mine.catalog.filter(a=>keyOf(a)!==key).concat(record)
      progress(item.title,size,size,'Enviando')
      if(automatic){
        if(signatures[key])mine.signatures[key]=signatures[key]
        if((position+1)%8===0||item.slot==='dictionary'||uploads[position+1]?.slot==='bank')await publish()
      }
    } finally {await io('release',{key})}
  }
  stage("Confirmando alterações na nuvem")
  if(automatic)mine.signatures=signatures
  await publish()
  const catalog=collection([...peers,mine])
  const downloaded=[]
  for(const [position,key] of downloads.entries()){
    stage('Baixando arquivos de estudo',uploads.length+position+1,count)
    const item=catalog.find(a=>keyOf(a)===key)
    if(!item)throw Error('Item indisponível. Atualize a coleção.')
    const {size,parts,title}=item
    for(let index=0;index<parts.length;index++){
      const sha=parts[index]
      progress(title,index*chunk,size,'Baixando')
      if(!(await io('cached',{key,index,sha})))await store.get('nagi-'+sha+'.bin',{key,index,sha})
    }
    stage('Instalando · '+title,uploads.length+position+1,count)
    downloaded.push(await io('finish',item.slot==='dictionary'&&automatic?
      {item,baseline,states:mine.dictionaryStates,order:mine.order}:{item}))
    progress(title,size,size,'Baixando')
  }
  stage("Salvando catálogo e preferências")
  await commit(false)
  return {catalog,downloaded}
}
