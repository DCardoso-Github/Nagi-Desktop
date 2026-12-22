export type Target = {box:number[];width:number;height:number}
export type Bounds = [number,number,number,number]

// Recursively split the page through gutters. After a horizontal split a local
// vertical gutter may become visible (and vice versa). Coordinates are half open.
export function findPanel(w:number,h:number,ink:Uint8Array,box:Bounds):Bounds {
  let [l,t,r,b]=[0,0,w,h]
  const [x0,y0,x1,y1]=box
  const scale=Math.min(w,h)
  const gap=Math.max(2,Math.round(scale*.005))
  const depth=Math.max(4,Math.round(scale*.035))
  function trim(vertical:boolean,lo:number,hi:number,from:number,to:number,a:number,z:number) {
    const n=to-from
    const filled=new Int32Array(hi-lo)
    for(let i=lo;i<hi;i++) {
      let c=0
      for(let k=from;k<to;k++)c+=ink[vertical?k*w+i:i*w+k]
      filled[i-lo]=c
    }
    let start=lo,end=hi
    const edge=(i:number,dir:number)=>{
      let score=0
      for(let j=0;j<depth;j++){
        const pos=i+j*dir
        if(pos<lo || pos>=hi)break
        const density=filled[pos-lo]/n
        if(density>.59)return true
        score+=density
      }
      return score>depth*.11
    }
    for(let i=lo;i<hi;){
      if(filled[i-lo]>n*.008){i++;continue}
      const before=i
      while(i<hi && filled[i-lo]<=n*.008)i++
      if(i-before<gap)continue
      if(i<=a && edge(i,1))start=i
      if(before>=z && edge(before-1,-1)){end=before;break}
    }
    return [start,end]
  }
  for(let i=0;i<6;i++){
    const prior=r-l+b-t
    ;[t,b]=trim(false,t,b,l,r,y0,y1)
    ;[l,r]=trim(true,l,r,t,b,x0,x1)
    if(prior===r-l+b-t)break
  }
  // Borderless pages: limit context around the chosen text instead of attaching a full spread.
  if((r-l)*(b-t)>.8*w*h){
    const width=Math.min(w,Math.max(x1-x0+scale*.32,w*.56))
    const height=Math.min(h,Math.max(y1-y0+scale*.22,h*.38))
    l=Math.max(0,Math.min(w-width,(x0+x1-width)/2))
    t=Math.max(0,Math.min(h-height,(y0+y1-height)/2))
    r=l+width;b=t+height
  }
  return [Math.floor(l),Math.floor(t),Math.ceil(r),Math.ceil(b)]
}

export function panelImage(source:HTMLCanvasElement|HTMLImageElement,target:Target) {
  const sw=source instanceof HTMLImageElement?source.naturalWidth:source.width
  const sh=source instanceof HTMLImageElement?source.naturalHeight:source.height
  const {box,width,height}=target
  if(!sw||!sh||!width||!height||box.length!==4||!box.every(Number.isFinite))return ''
  const sample=document.createElement('canvas')
  const factor=Math.min(1,1080/Math.max(sw,sh))
  const w=sample.width=Math.round(sw*factor), h=sample.height=Math.round(sh*factor)
  const ctx=sample.getContext('2d')!
  ctx.fillStyle='white'
  ctx.fillRect(0,0,w,h)
  ctx.drawImage(source,0,0,w,h)
  const data=ctx.getImageData(0,0,w,h).data,ink=new Uint8Array(w*h)
  for(let i=0;i<ink.length;i++)ink[i]=(data[4*i]+data[4*i+1]*2+data[4*i+2])<892?1:0
  const [x,y,right,bottom]=box.map((v,i)=>Math.max(0,i%2?Math.min(h,v*h/height):Math.min(w,v*w/width)))
  if(right<=x||bottom<=y)return ''
  const [l,t,r,b]=findPanel(w,h,ink,[x,y,right,bottom])
  const dw=(r-l)*sw/w, dh=(b-t)*sh/h, ratio=Math.min(1,1280/Math.max(dw,dh))
  const canvas=document.createElement('canvas')
  canvas.width=Math.round(dw*ratio)
  canvas.height=Math.round(dh*ratio)
  const output=canvas.getContext('2d')!
  output.fillStyle='white'
  output.fillRect(0,0,canvas.width,canvas.height)
  output.drawImage(source,l*sw/w,t*sh/h,dw,dh,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/jpeg',.93)
}
