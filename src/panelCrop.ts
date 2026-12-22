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

// The source is frozen because in two-page mode the reader can replace the
// image element as soon as the user selects the second page.
export type PanelDraft = {
  source: HTMLCanvasElement
  suggested: Bounds
  bubble?: Bounds
}

export function cropBounds(a: number, b: number, x: number, y: number, width: number, height: number): Bounds {
  const left = Math.max(0, Math.min(width - 1, Math.floor(Math.min(a,x))))
  const top = Math.max(0, Math.min(height - 1, Math.floor(Math.min(b,y))))
  return [left,top,Math.max(left+1,Math.min(width,Math.ceil(Math.max(a,x)))),
    Math.max(top+1,Math.min(height,Math.ceil(Math.max(b,y))))]
}

export function preparePanel(source:HTMLCanvasElement|HTMLImageElement, target?:Target):PanelDraft | undefined {
  const sw=source instanceof HTMLImageElement?source.naturalWidth:source.width
  const sh=source instanceof HTMLImageElement?source.naturalHeight:source.height
  if(!sw||!sh)return
  const frozen=document.createElement('canvas')
  const scale=Math.min(1,2400/Math.max(sw,sh))
  const width=frozen.width=Math.max(1,Math.round(sw*scale))
  const height=frozen.height=Math.max(1,Math.round(sh*scale))
  const ctx=frozen.getContext('2d')!
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,width,height)
  ctx.drawImage(source,0,0,width,height)
  const fallback:PanelDraft={source:frozen,suggested:cropBounds(width*.2,height*.25,width*.8,height*.75,width,height)}
  if(!target || !target.width || !target.height || target.box.length!==4 || !target.box.every(Number.isFinite))return fallback
  const [x,y,right,bottom]=target.box.map((v,i)=>i%2?v*height/target.height:v*width/target.width)
  if(right<=x||bottom<=y||x>=width||y>=height||right<=0||bottom<=0)return fallback
  const bubble=cropBounds(x,y,right,bottom,width,height)
  const sample=document.createElement('canvas')
  const factor=Math.min(1,1080/Math.max(width,height))
  const w=sample.width=Math.max(1,Math.round(width*factor))
  const h=sample.height=Math.max(1,Math.round(height*factor))
  const preview=sample.getContext('2d')!
  preview.drawImage(frozen,0,0,w,h)
  const data=preview.getImageData(0,0,w,h).data,ink=new Uint8Array(w*h)
  for(let i=0;i<ink.length;i++)ink[i]=(data[4*i]+data[4*i+1]*2+data[4*i+2])<892?1:0
  const rect=cropBounds(x*w/width,y*h/height,right*w/width,bottom*h/height,w,h)
  const [l,t,r,b]=findPanel(w,h,ink,rect)
  return {source:frozen,bubble,suggested:cropBounds(l*width/w,t*height/h,r*width/w,b*height/h,width,height)}
}

export function drawCrop(output:HTMLCanvasElement, draft:PanelDraft, rect:Bounds, limit=1280){
  const [l,t,r,b]=rect
  const ratio=Math.min(1,limit/Math.max(r-l,b-t))
  output.width=Math.max(1,Math.round((r-l)*ratio))
  output.height=Math.max(1,Math.round((b-t)*ratio))
  const ctx=output.getContext('2d')!
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(draft.source,l,t,r-l,b-t,0,0,output.width,output.height)
}
export function renderPanel(draft:PanelDraft, rect=draft.suggested) {
  const output=document.createElement('canvas')
  drawCrop(output,draft,rect)
  return output.toDataURL('image/jpeg',.93)
}
export function panelImage(source:HTMLCanvasElement|HTMLImageElement,target:Target) {
  const draft=preparePanel(source,target)
  return draft?.bubble?renderPanel(draft):''
}
