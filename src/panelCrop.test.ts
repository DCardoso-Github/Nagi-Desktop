import {it, expect} from 'vitest'
import {findPanel} from './panelCrop'
it('separa faixas e quadros lado a lado, preservando o balão certo',()=>{
  const w=320,h=480,p=new Uint8Array(w*h)
  for(let y=10;y<470;y++)for(let x=10;x<310;x++){
    if(y>=150&&y<160 || y>=275&&y<285 || y>=160&&y<275&&x>=120&&x<130)continue
    p[y*w+x]=1
  }
  expect(findPanel(w,h,p,[180,170,195,230])).toEqual([130,160,310,275])
  expect(findPanel(w,h,p,[30,190,77,215])).toEqual([10,160,120,275])
  expect(findPanel(w,h,p,[80,100,200,130])).toEqual([10,10,310,150])
})
it('mantém o contexto do canto sem incluir a página inteira quando não há margens',()=>{
  const [l,t,r,b]=findPanel(400,600,new Uint8Array(240000),[370,4,395,60])
  expect([t,r]).toEqual([0,400])
  expect(l).toBeGreaterThan(0)
  expect(b).toBeLessThan(600)
})
