// One entry per 10 ms. Follow energy through short gaps, without discarding
// unvoiced consonants inside the subtitle or borrowing a distant second line.
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const round=x=>Math.round(x*1000)/1000
export function envelope(samples,rate){
  const size=Math.max(1,Math.round(rate/100)),levels=[]
  for(let i=0;i<samples.length;i+=size){
    let power=0
    const last=Math.min(i+size,samples.length)
    for(let j=i;j<last;j++)power+=samples[j]**2
    levels.push(Math.sqrt(power/(last-i)))
  }
  return levels
}
export function suggest(levels,lo,hi,start,end){
  const sorted=levels.slice().sort((a,b)=>a-b)
  const noise=sorted[Math.floor(sorted.length*.12)]||0
  const voice=sorted[Math.floor(sorted.length*.9)]||0
  if(voice<Math.max(.003,noise*1.55))return {start,end}
  const floor=Math.max(.002,noise*1.8,voice*.055)
  function extend(at,dir,margin){
    let active=-1,gap=0
    const base=Math.round((at-lo)*100)
    for(let i=-4;i<=55;i++){
      const j=base+dir*i
      if(levels[j]>floor&&(levels[j-1]>floor||levels[j+1]>floor)){
        active=i;gap=0
      }else if(++gap>12)break
    }
    if(active<0)return at
    return clamp(round(at+dir*(active/100+margin)),lo,hi)
  }
  return {start:extend(start,-1,.09),end:extend(end,1,.13)}
}
// Match the active portions only. Never boost either preview above the native gain.
export function comparisonGain(levels){
  const peak=levels.reduce((p,n)=>Math.max(p,n),0)
  let power=0,count=0
  for(const v of levels)if(v>peak*.1){power+=v*v;count++}
  return count?Math.min(1,.075/Math.sqrt(power/count)):1
}
export function frameStats(data,w,h){
  const luma=new Float32Array(w*h),tiles=new Float32Array(16)
  let sum=0,squares=0,edges=0
  for(let i=0;i<luma.length;i++){
    const p=i*4,y=.299*data[p]+.587*data[p+1]+.114*data[p+2]
    luma[i]=y;sum+=y;squares+=y*y
    tiles[Math.floor(4*(i%w)/w)+4*Math.floor(4*Math.floor(i/w)/h)]+=y*16/(w*h)
  }
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x
    edges+=Math.abs(4*luma[i]-luma[i-w]-luma[i+w]-luma[i-1]-luma[i+1])
  }
  const mean=sum/luma.length
  const contrast=Math.sqrt(Math.max(0,squares/luma.length-mean**2))
  return {tiles,mean,contrast,sharp:edges/luma.length}
}
export function bestFrames(frames,anchor){
  if(!frames.length)return []
  const center=frames.reduce((a,b)=>Math.abs(a.time-anchor)<=Math.abs(b.time-anchor)?a:b)
  return frames.map(f=>{
    let drift=0
    for(let i=0;i<16;i++)drift+=Math.abs(f.tiles[i]-center.tiles[i])/16
    const dark=f.mean<15||f.mean>243||f.contrast<5
    const cut=center.contrast>10&&drift>50
    const score=Math.min(f.sharp,65)+.28*Math.min(f.contrast,70)-drift*.35-Math.abs(anchor-f.time)*9
    return {...f,score,dark,cut}
  }).filter(f=>!f.dark&&!f.cut).sort((a,b)=>b.score-a.score).slice(0,3)
}
// Tiles read an immutable one-pixel halo. A strong luminance or chroma edge
// vetoes averaging across the stroke, including at the edge of an 8x8 block.
export function soften(data,w,h,denoise,deblock){
  const src=data.slice()
  for(let y0=0;y0<h;y0+=128)for(let x0=0;x0<w;x0+=128){
    for(let y=Math.max(1,y0);y<Math.min(h-1,y0+128);y++)
      for(let x=Math.max(1,x0);x<Math.min(w-1,x0+128);x++){
        const p=(y*w+x)*4
        let r=0,g=0,b=0,n=0
        for(const d of [-4,4,-4*w,4*w]){
          const border=(Math.abs(d)===4?x:y)%8===(d>0?7:0)
          const k=(denoise?1:0)+(deblock&&border?2:0)
          if(!k)continue
          if(Math.max(Math.abs(src[p]-src[p+d]),Math.abs(src[p+1]-src[p+d+1]),Math.abs(src[p+2]-src[p+d+2]))>22)continue
          r+=k*src[p+d];g+=k*src[p+d+1];b+=k*src[p+d+2];n+=k
        }
        if(n){
          data[p]=(5*src[p]+r)/(5+n);data[p+1]=(5*src[p+1]+g)/(5+n);data[p+2]=(5*src[p+2]+b)/(5+n)
        }
      }
  }
  return data
}
