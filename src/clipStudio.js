import {envelope,suggest,comparisonGain,frameStats,bestFrames,soften} from './clipQuality.js'
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const canvas=(w,h)=>{
  const c=document.createElement('canvas')
  c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h))
  return c
}
async function loadImage(src){
  if(!/^data:image\/(jpeg|png|webp);base64,/.test(src))throw Error('Quadro indisponível.')
  const img=new Image()
  img.src=src
  await img.decode()
  return img
}
function render(img,rect,noise,blocks,up){
  const w=img.naturalWidth,h=img.naturalHeight
  const [x,y,cw,ch]=rect||[0,0,1,1]
  const sw=cw*w,sh=ch*h
  const scale=Math.min(up?2:1,2048/Math.max(sw,sh),Math.sqrt(2000000/(sw*sh)))
  const stage=canvas(sw*Math.min(1,scale),sh*Math.min(1,scale))
  const ctx=stage.getContext('2d')
  ctx.drawImage(img,x*w,y*h,sw,sh,0,0,stage.width,stage.height)
  if(noise||blocks){
    const pix=ctx.getImageData(0,0,stage.width,stage.height)
    soften(pix.data,stage.width,stage.height,noise,blocks)
    ctx.putImageData(pix,0,0)
  }
  if(scale<=1)return stage
  const resized=canvas(sw*scale,sh*scale),dest=resized.getContext('2d')
  dest.imageSmoothingQuality='high'
  dest.drawImage(stage,0,0,resized.width,resized.height)
  return resized
}
const bar=(key,title)=>'<label>'+title+' <output></output><input type="range" step="0.01" aria-label="'+title+'" data-range="'+key+'"></label>'
const button=(key,label)=>'<button type="button" class="secondary sub" data-cmd="'+key+'">'+label+'</button>'
const check=(key,label)=>'<label><input type="checkbox" data-opt="'+key+'">'+label+'</label>'
export function mountStudio(root,opt){
  let start=opt.start,end=opt.end,at=opt.at??(start+end)/2
  const room=Math.max(0,Math.min(.8,(89.999-(end-start))/2))
  const lo=Math.max(0,start-room),hi=Math.min(opt.duration||Infinity,end+room)
  let rect,levels,playing,ctx,source,frame,timer,dead=false,busy=false,version=0
  const audio=opt.audio&&end>start&&end-start<=90
  const picture=opt.image||opt.frame
  root.classList.add('clip-studio')
  root.innerHTML='<details><summary>Ajustar mídia do cartão</summary><fieldset>'+
    (audio?'<section><b>Voz e duração</b><canvas class="signal" width="800" height="80"></canvas>'+
     '<div class="studio-pair">'+bar('start','Início')+bar('end','Fim')+'</div>'+
     '<div>'+button('auto','Sugerir margens')+button('raw','Ouvir original')+button('voice','Ouvir realce')+'</div>'+
     check('enhance','Usar voz realçada')+
    (opt.isolate?'<details class="isolation"><summary>Comparar isolamento de diálogo · experimental</summary>'+
      '<small>Até 30 s. Compare A e B com o original. Confira sussurros e sílabas. Uma das versões atenua sons laterais e pode afetar falas fora do centro.</small>'+
      '<div>'+button('blind-a','Ouvir A')+button('blind-b','Ouvir B')+button('reveal','Revelar versões')+'</div>'+
      '<small data-blind></small>'+check('isolate','Usar isolamento experimental')+'</details>':'')+'</section>':'')+
    (picture?'<section><b>Imagem do cartão</b>'+
      (opt.frame?'<div>'+button('rank','Comparar 5 quadros')+'</div><div class="choices"></div>'+bar('frame','Instante'):'')+
      '<div>'+button('show',opt.frame?'Ver quadro':'Ver recorte')+button('full','Sem corte')+button('before','Ver original')+'</div>'+
      '<div class="shot"></div><div>'+check('noise','Reduzir ruído')+check('blocks','Suavizar blocos')+check('up','Ampliar 2×')+'</div>'+
      '<small>Arraste na imagem para recortar. Confira os traços no original. A leitura e o OCR não serão alterados.</small></section>':'')+
    '<div class="studio-footer"><span role="status"></span>'+button('reset','Restaurar')+
    '<button type="button" class="primary" data-cmd="apply">Usar ajustes</button></div></fieldset></details>'
  const q=s=>root.querySelector(s)
  const option=k=>q('[data-opt="'+k+'"]')
  const slider=k=>q('[data-range="'+k+'"]')
  const status=msg=>{q('[role=status]').textContent=msg}
  const active=()=>!dead&&root.isConnected
  function stop(){playing?.pause();playing=null}
  async function task(fn){
    if(!active()||busy)return
    clearTimeout(timer)
    busy=true;q('fieldset').disabled=true;stop();status('Preparando…')
    try{const msg=await fn();if(active())status(msg||'')}
    catch(e){if(active())status(e?.message||'Mídia indisponível. Confira a fonte local.')}
    finally{busy=false;if(active())q('fieldset').disabled=false}
  }
  const bind=(k,fn)=>{const el=q('[data-cmd="'+k+'"]');if(el)el.onclick=()=>task(fn)}
  function sync(k,a,b,v){
    const el=slider(k)
    if(!el)return
    el.min=String(a);el.max=String(b);el.value=String(v)
    el.parentElement.querySelector('output').textContent=v.toFixed(2).replace('.',',')+' s'
  }
  function update(){
    sync('start',lo,end-.05,start);sync('end',start+.05,hi,end)
    const t=clamp(at,start,end)
    if(t!==at){at=t;source=frame=rect=undefined;q('.shot')?.replaceChildren()}
    sync('frame',start,end,at)
    const c=q('.signal')
    if(!c)return
    const d=c.getContext('2d'),x=t=>c.width*(t-lo)/(hi-lo)
    d.clearRect(0,0,c.width,c.height)
    d.fillStyle='#9061ff30';d.fillRect(x(start),0,x(end)-x(start),c.height)
    d.fillStyle='#9672ed'
    if(levels?.length){
      const peak=levels.reduce((a,b)=>Math.max(a,b),.001)
      for(let j=0;j<c.width;j+=4){
        const a=Math.floor(j*levels.length/c.width),b=Math.ceil((j+4)*levels.length/c.width)
        const y=36*Math.sqrt(Math.max(...levels.slice(a,b))/peak)
        d.fillRect(j,40-y,3,Math.max(1,y*2))
      }
    }else {d.font='22px sans-serif';d.fillText('Use “Sugerir margens” para analisar a fala',16,48)}
    for(const t of [start,end])d.fillRect(clamp(x(t),0,c.width-4),0,4,80)
  }
  async function analyze(url){
    ctx??=new AudioContext()
    const binary=atob(url.split(',')[1])
    const bytes=new Uint8Array(binary.length)
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i)
    const buf=await ctx.decodeAudioData(bytes.buffer)
    return envelope(buf.getChannelData(0),buf.sampleRate)
  }
  if(audio){
    option('enhance').checked=!!opt.enhance
    for(const k of ['start','end'])slider(k).oninput=e=>{
      stop()
      if(k==='start')start=+e.target.value
      else end=+e.target.value
      update()
    }
    bind('auto',async()=>{
      if(!levels){
        const url=await opt.audio(lo,hi,false,false)
        if(!active())return
        levels=await analyze(url)
      }
      if(!active())return
      const range=suggest(levels,lo,hi,opt.start,opt.end)
      start=range.start;end=range.end;update()
      return start===opt.start&&end===opt.end?'Margens mantidas. Confira pelo áudio.':'Margens sugeridas. Ouça antes de aplicar.'
    })
    if(opt.isolate){
      const first=Math.random()<.5
      const message=q('[data-blind]')
      const played=new Set()
      option('isolate').disabled=true
      option('isolate').onchange=()=>{if(option('isolate').checked)option('enhance').checked=true}
      option('enhance').onchange=()=>{if(!option('enhance').checked)option('isolate').checked=false}
      for(const k of ['a','b'])bind('blind-'+k,async()=>{
        if(end-start>30)return 'Reduza o recorte para até 30 segundos.'
        const url=await opt.audio(start,end,true,k==='a'?first:!first)
        if(!active())return
        const gain=comparisonGain(await analyze(url))
        if(!active())return
        playing=new Audio(url)
        playing.volume=gain
        await playing.play()
        played.add(k)
        return 'Versão '+k.toUpperCase()
      })
      bind('reveal',async()=>{
        if(played.size!==2)return 'Ouça A e B antes de conferir.'
        message.textContent=first?'A · Isolamento / B · Realce leve':'A · Realce leve / B · Isolamento'
        option('isolate').disabled=false
        return 'Escolha a versão que preserva melhor a fala.'
      })
    }
    for(const k of ['raw','voice'])bind(k,async()=>{
      const url=await opt.audio(start,end,k==='voice',false)
      if(!active())return
      const gain=comparisonGain(await analyze(url))
      if(!active())return
      playing=new Audio(url)
      playing.volume=gain
      await playing.play()
      return k==='voice'?'Prévia com realce':'Prévia original'
    })
  }
  let before=false
  function preview(){
    const region=before?undefined:rect
    const out=render(source,region,!before&&option('noise').checked,!before&&option('blocks').checked,!before&&option('up').checked)
    q('.shot').replaceChildren(out)
    q('[data-cmd=before]').textContent=before?'Ver ajustes':'Ver original'
    const point=e=>{
      const box=out.getBoundingClientRect()
      return [clamp((e.clientX-box.left)/box.width,0,1),clamp((e.clientY-box.top)/box.height,0,1)]
    }
    let anchor
    const mark=document.createElement('i')
    out.onpointerdown=e=>{
      if(busy||before)return
      anchor=point(e);out.setPointerCapture(e.pointerId);mark.style.cssText='';out.after(mark)
    }
    function area(e){
      const [x,y]=point(e),[a,b]=anchor
      return [Math.min(x,a),Math.min(y,b),Math.abs(x-a),Math.abs(y-b)]
    }
    out.onpointermove=e=>{
      if(!anchor)return
      const [x,y,w,h]=area(e)
      mark.style.cssText='left:'+x*100+'%;top:'+y*100+'%;width:'+w*100+'%;height:'+h*100+'%'
    }
    out.onpointercancel=()=>{anchor=null;mark.remove()}
    out.onpointerup=e=>{
      if(!anchor)return
      const [x,y,w,h]=area(e);anchor=null;mark.remove()
      const [a,b,c,d]=region||[0,0,1,1]
      if(c*w*source.naturalWidth<16||d*h*source.naturalHeight<16)return
      rect=[a+x*c,b+y*d,c*w,d*h];preview()
    }
    return out
  }
  async function show(img){
    const serial=++version
    const selected=img||await loadImage(opt.frame?await opt.frame(at):await opt.image())
    if(!active()||serial!==version)return
    source=selected;frame=at;before=false;preview()
  }
  if(picture){
    bind('show',()=>show())
    bind('full',()=>{rect=undefined;return show(source)})
    bind('before',()=>{
      if(!source)return 'Escolha uma imagem primeiro.'
      before=!before;preview()
    })
    for(const k of ['noise','blocks','up'])option(k).onchange=()=>task(()=>show(source))
  }
  if(opt.frame){
    slider('frame').oninput=e=>{
      clearTimeout(timer)
      at=+e.target.value;source=frame=undefined;q('.shot').replaceChildren();update()
      timer=setTimeout(()=>task(()=>show()),230)
    }
    bind('rank',async()=>{
      const choices=q('.choices')
      choices.replaceChildren()
      const frames=[],span=Math.min(.65,(end-start)/2)
      const base=clamp(at-span,start,end-2*span)
      for(let i=0;i<5&&active();i++){
        const time=base+span*i/2
        status('Analisando quadro '+(i+1)+' de 5')
        try{
          const img=await loadImage(await opt.frame(time))
          const c=canvas(96,54),d=c.getContext('2d')
          d.drawImage(img,0,0,96,54)
          frames.push({time,img,...frameStats(d.getImageData(0,0,96,54).data,96,54)})
        }catch{continue}
      }
      if(!active())return
      const top=bestFrames(frames,at)
      for(const f of top){
        const btn=document.createElement('button')
        btn.type='button';f.img.alt='Quadro em '+f.time.toFixed(2)+' segundos'
        btn.append(f.img,f.time.toFixed(2)+' s')
        btn.onclick=()=>task(async()=>{
          if(f.time<start||f.time>end)return 'Compare novamente para o novo intervalo.'
          at=f.time;update();await show(f.img)
          for(const el of choices.children)el.setAttribute('aria-pressed',String(el===btn))
        })
        choices.append(btn)
      }
      return top.length?'Escolha um quadro ou ajuste o instante.':'Sem sugestão segura. Ajuste o instante manualmente.'
    })
  }
  bind('reset',()=>{
    start=opt.start;end=opt.end;at=opt.at??(start+end)/2;rect=source=frame=undefined
    root.querySelectorAll('[data-opt]').forEach(el=>el.checked=false)
    if(audio)option('enhance').checked=!!opt.enhance
    q('.choices')?.replaceChildren();q('.shot')?.replaceChildren()
    update();opt.commit(null)
    return 'Original restaurado.'
  })
  bind('apply',async()=>{
    const result={start,end,enhance:!!option('enhance')?.checked}
    if(option('isolate')?.checked){
      if(end-start>30)return 'Reduza o recorte para até 30 segundos.'
      result.isolate=true
    }
    if(picture&&(source||opt.frame&&at!==(opt.at??(opt.start+opt.end)/2)||['noise','blocks','up'].some(k=>option(k).checked))){
      if(!source||frame!==at)await show()
      if(!active())return
      before=false
      const out=preview()
      result.image=out.toDataURL('image/jpeg',.93)
      if(result.image.length>2450000)result.image=out.toDataURL('image/jpeg',.84)
      if(result.image.length>2450000)return 'Recorte uma região menor para salvar.'
      if(opt.frame)result.frame=at
    }
    opt.commit(result)
    return 'Ajustes prontos. Salve o cartão para confirmar.'
  })
  q('details').ontoggle=e=>{if(!e.target.open)stop()}
  update()
  return ()=>{dead=true;clearTimeout(timer);stop();ctx?.close().catch(()=>{})}
}
