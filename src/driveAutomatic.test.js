import {test} from 'vitest'
import assert from 'node:assert/strict'
import {synchronize,VAULT,keyOf} from './drive.js'
const desktop='10000000-0000-4000-a000-000000000002', mobile='20000000-0000-4000-a000-000000000001'
function providerMock(provider){
  const google=provider==='google', files=new Map(), writes=[]
  let seq=0
  const http=p=>{
    assert.equal(p.provider,provider)
    const {method,path}=p
    if(path==='/v1.0/me/drive/special/approot')return {id:'root'}
    if(method==='GET'&&path.includes(google?'?spaces=appDataFolder':'root/children?'))
      return {[google?'files':'value']:[...files.values()].map(({id,name,size})=>({id,name,size}))}
    if(method==='POST'){
      assert.ok(google)
      assert.deepEqual(p.json.parents,['appDataFolder'])
      const id=String(++seq)
      files.set(p.json.name,{id,name:p.json.name,size:0})
      return {id}
    }
    if(method==='GET'){
      const id=path.match(google?/files\/(\d+)\?alt=media/:/items\/(\d+)\/content/)[1]
      return structuredClone([...files.values()].find(f=>f.id===id).data)
    }
    assert.equal(method,google?'PATCH':'PUT')
    const name=google?[...files.values()].find(f=>f.id===path.match(/files\/(\d+)\?uploadType=media/)[1]).name:
      path.match(/items\/root:\/(nagi-[^:]+):\/content/)[1]
    const data=structuredClone(p.json||p.source)
    const id=files.get(name)?.id||String(++seq)
    files.set(name,{id,name,data,size:p.source?42:JSON.stringify(data).length})
    writes.push(name)
    return {id}
  }
  return {http,writes,files}
}


for(const provider of ['google','microsoft']){
  test(provider+' · sincroniza recursos e alterações de preferências sem seleção e sem reenvios',async()=>{
    const {http,writes,files}=providerMock(provider)
    const dictionary=(title,enabled)=>({slot:'dictionary',id:title,kind:'Dicionário',title,enabled})
    const entries=[dictionary('Words',1),dictionary('Frequency',0),
      ...['word','voice','image','bank','work','cover','narration','subtitle'].map(slot=>({
        title:slot,id:slot==='bank'?'pronunciation':slot,kind:slot,slot,local:'media/private.mp4'
      }))]
    function client(device,local){
      let states=[], order=[], complete=0
      const io=(op,p)=>{
        if(op==='http')return http(p)
        if(op==='exchange')return {version:1,device,vault:VAULT,cards:{word:{}},examples:{voice:{},image:{}},reviews:[],works:[]}
        if(op==='sources')return local
        if(op==='prepare')return {ext:p.key.startsWith('dictionary:')?'gz':p.key.startsWith('bank:')?'db':p.key.startsWith('image:')?'jpg':'opus',size:42}
        if(op==='digest')return {sha:String(entries.findIndex(x=>keyOf(x)===p.key)).repeat(64)}
        if(op==='release')return
        if(op==='cached')return false
        if(op==='finish'){local.push(p.item);return p.item}
        if(op==='commit'){
          if(!p.partial)complete++
          states=p.states
          order=p.order
          for(const d of local.filter(x=>x.slot==='dictionary'))d.enabled=states.find(s=>s.title===d.id)?.enabled
          local.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id))
          return true
        }
        assert.fail(op)
      }
      return {sync:()=>synchronize(io,{device,provider},{mobile:device===mobile}),local,get order(){return order},get complete(){return complete}}
    }
    const a=client(desktop,structuredClone(entries)),b=client(mobile,[])
    await a.sync()
    assert.equal(writes.filter(n=>n.endsWith('.bin')).length,6)
    assert.ok(!JSON.stringify([...files.values()]).includes('private.mp4'))
    assert.equal((await b.sync()).downloaded.length,6)
    assert.deepEqual(b.order,['Words','Frequency'])
    const lookup=(client,id)=>client.local.find(x=>x.id===id)
    assert.equal(lookup(b,'Frequency').enabled,false)
    assert.equal(b.complete,1)
    lookup(b,'Frequency').enabled=true
    a.local.reverse()
    await a.sync()
    await b.sync()
    await a.sync()
    assert.deepEqual(b.order,['Frequency','Words'])
    assert.equal(lookup(a,'Frequency').enabled,true)
    assert.equal((await b.sync()).downloaded.length,0)
    assert.equal(writes.filter(n=>n.endsWith('.bin')).length,6)
    b.local.splice(b.local.indexOf(lookup(b,'Frequency')),1,{slot:'removed',id:'Frequency'})
    assert.equal((await b.sync()).downloaded.length,0)
    assert.equal(lookup(a,'Frequency').enabled,true)
    b.local.splice(b.local.indexOf(lookup(b,'Frequency')),1)
    assert.equal((await b.sync()).downloaded.length,1)
    const block=writes.find(n=>n.endsWith('.bin'))
    files.delete(block)
    await a.sync()
    assert.equal(writes.filter(n=>n.endsWith('.bin')).length,7)
  })
}
