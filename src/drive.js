// The same protocol runs on desktop and Android. Credentials and file bytes stay native.
export const VAULT = '73446eda-6958-4bcc-8b6c-3187ee5b4519'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const deviceFile = /^nagi-([0-9a-f-]{36})\.json$/
const digest = /^[0-9a-f]{64}$/
const chunk = 4 * 1024 * 1024
const ext = /^(jpg|jpeg|png|webp|webm|mp3|ogg|opus|oga|m4a|flac|aac|wav|gif|avif|gz|db)$/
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
  if (!doc||doc.version!==1||doc.device!==id||doc.vault!==VAULT||!uuid.test(id)||!Array.isArray(doc.works)||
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
  for(const item of job.upload||[]){
    stage("Preparando envio")
    const key=keyOf(item)
    try{
      const {ext,size}=await io('prepare',{key})
      if(!size||size>64*1024**3)throw Error('Tamanho de arquivo incompatível.')
      const parts=[]
      for(let index=0;index<Math.ceil(size/chunk);index++){
        progress(item.title,index*chunk,size)
        const {sha}=await io('digest',{key,index})
        if(!digest.test(sha))throw Error('Bloco inválido.')
        const file='nagi-'+sha+'.bin', bytes=Math.min(chunk,size-index*chunk)
        if(store.files.get(file)?.size!==bytes)await store.put(file,{source:{key,index,sha}},bytes)
        parts.push(sha)
      }
      const record=clean({...item,size,ext,parts,updated:Date.now()})
      mine.catalog=mine.catalog.filter(a=>keyOf(a)!==key).concat(record)
      progress(item.title,size,size)
    } finally {await io('release',{key})}
  }
  stage("Confirmando alterações na nuvem")
  if(JSON.stringify(previous)!==JSON.stringify(mine))await store.put(name,{json:mine})
  const all=[...peers,mine], catalog=collection(all)
  const order=all.filter(d=>Array.isArray(d.order)&&d.order.length).sort((a,b)=>b.orderedAt-a.orderedAt)[0]?.order||[]
  stage("Salvando catálogo e preferências")
  await io('commit',{peers:all,catalog,order,last:Date.now()})
  const downloaded=[]
  for(const key of job.download||[]){
    const item=catalog.find(a=>keyOf(a)===key)
    if(!item)throw Error('Item indisponível. Atualize a coleção.')
    const {size,parts,title}=item
    for(let index=0;index<parts.length;index++){
      const sha=parts[index]
      progress(title,index*chunk,size)
      if(!(await io('cached',{key,index,sha})))await store.get('nagi-'+sha+'.bin',{key,index,sha})
    }
    stage('Verificando o arquivo recebido')
    downloaded.push(await io('finish',{item}))
    progress(title,size,size)
  }
  return {catalog,downloaded}
}
