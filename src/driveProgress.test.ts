import {describe,expect,it,vi} from 'vitest'
import {synchronize} from './drive.js'

const account={provider:'google',device:'10000000-0000-4000-a000-000000000002'}
describe('Progresso das transferências',()=>{
  it('só confirma o catálogo após transferir o último bloco',async()=>{
    const steps:string[]=[]
    const transferred:number[]=[]
    const size=4*1024*1024+8
    const io=vi.fn(async(cmd:string,p:any)=>{
      if(cmd==='http'){
        if(p.method==='GET')return {files:[]}
        return {id:'remote'}
      }
      if(cmd==='exchange')return {device:p.device,vault:p.vault,version:1,cards:{},examples:{},reviews:[],works:[]}
      if(cmd==='prepare')return {ext:'db',size}
      if(cmd==='digest')return {sha:String(p.index).repeat(64)}
      if(cmd==='commit')expect(transferred.at(-1)).toBe(size)
    })
    await synchronize(io,account,{upload:[{id:'pronunciation',title:'Banco',slot:'bank',kind:'Áudio'}]},
      (_,done,total)=>{expect(total).toBe(size);transferred.push(done)},step=>steps.push(step))
    expect(transferred).toEqual([0,4194304,size])
    expect(steps).toEqual(['Consultando a nuvem','Combinando cartões, revisões e progresso','Preparando envio','Confirmando alterações na nuvem','Salvando catálogo e preferências'])
  })
  it('não indica conclusão se o provedor falhar',async()=>{
    const steps:string[]=[]
    await expect(synchronize(async()=>{throw Error('offline')},account,{},undefined,
      step=>steps.push(step))).rejects.toThrow('offline')
    expect(steps).toEqual(['Consultando a nuvem'])
  })
})
