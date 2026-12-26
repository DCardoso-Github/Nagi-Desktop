import {element,button} from './sidePanel.js'

// Estimate periodicity on short windows. Unvoiced frames are gaps, not zero Hz.
export function prosody(pcm,rate){
  const step=Math.max(1,Math.floor(rate/8000)),hz=rate/step
  const size=Math.round(hz*.045),hop=Math.round(hz*.025)
  const frames=[]
  for(let start=0;start+step*size<=pcm.length;start+=step*hop){
    let sum=0,power=0
    const x=new Float32Array(size)
    for(let i=0;i<size;i++){
      let val=0
      for(let j=0;j<step;j++)val+=pcm[start+i*step+j]
      x[i]=val/step;sum+=x[i]
    }
    for(let i=0;i<size;i++){x[i]-=sum/size;power+=x[i]*x[i]}
    frames.push({x,rms:Math.sqrt(power/size)})
  }
  const peak=Math.max(0,...frames.map(f=>f.rms))
  const gate=Math.max(.002,peak*.065)
  let pauses=0,run=0,talking=false,voiced=0
  const pitch=frames.map(({x,rms})=>{
    if(rms<gate){run++;return null}
    if(talking&&run>=5)pauses++
    talking=true;run=0
    const limit=Math.floor(hz/72)
    const values=[]
    for(let lag=Math.floor(hz/450)-1;lag<=limit+1;lag++){
      let xy=0,a=0,b=0
      for(let i=0;i<size-lag;i++){
        xy+=x[i]*x[i+lag];a+=x[i]**2;b+=x[i+lag]**2
      }
      values[lag]=xy/Math.sqrt(a*b+1e-18)
    }
    for(let lag=Math.ceil(hz/450);lag<=limit;lag++){
      if(values[lag]>.77&&values[lag]>values[lag-1]&&values[lag]>=values[lag+1]){
        voiced++
        return hz/lag
      }
    }
    return null
  })
  return {duration:pcm.length/rate,pauses:talking?pauses:null,
    pitch:voiced>=8&&voiced>=frames.length*.18?pitch:null}
}
function describe(parent,name,info){
  const card=element(parent,'div')
  element(card,'b',name)
  if(!info){element(card,'small','Sem análise acústica disponível.');return}
  element(card,'small',info.duration.toFixed(2).replace('.',',')+' s · '+(info.pauses==null?'sem voz detectada':info.pauses+' pausa(s)'))
  if(!info.pitch){element(card,'small','Altura sem sinal confiável.');return}
  const plot=element(card,'canvas')
  plot.setAttribute('aria-label','Altura estimada de 72 a 450 Hz')
  plot.width=640;plot.height=108
  const ctx=plot.getContext('2d')
  ctx.strokeStyle=getComputedStyle(parent).getPropertyValue('--purple').trim()||'#9576ed'
  ctx.lineWidth=4
  ctx.beginPath()
  info.pitch.forEach((f,i)=>{
    if(!f)return
    const x=636*i/info.pitch.length,y=104-98*Math.log(f/72)/Math.log(450/72)
    if(!info.pitch[i-1])ctx.moveTo(x,y)
    ctx.lineTo(x+2,y)
  })
  ctx.stroke()
  element(card,'small','Altura estimada · 72 a 450 Hz')
}
export function mountShadow(root,source,pause){
  const wrap=element(root,'details',null,'n-voice')
  element(wrap,'summary','Comparar minha fala')
  element(wrap,'small','Opcional · Até 30 s. A gravação fica em memória até você apagar, trocar de frase ou sair.')
  const status=element(wrap,'small')
  status.setAttribute('role','status')
  const actions=element(wrap,'div',null,'n-actions')
  const graphs=element(wrap,'div',null,'n-graphs')
  const player=new Audio()
  let recorder,stream,blobUrl,clock,version=0,busy=false,dead=false,context
  function stopPlay(){player.pause();pause()}
  function stopMic(){
    clearInterval(clock)
    if(recorder?.state==='recording')recorder.stop()
    stream?.getTracks().forEach(track=>track.stop())
    stream=null
    record.textContent='Gravar tentativa';record.classList.remove('n-record')
    busy=false
  }
  function erase(){
    version++
    stopMic()
    player.pause()
    player.removeAttribute('src')
    if(blobUrl)URL.revokeObjectURL(blobUrl)
    blobUrl=null;listen.disabled=true;remove.disabled=true
    graphs.replaceChildren()
    status.textContent=''
    if(context){context.close().catch(()=>{});context=null}
  }
  function play(src){
    stopPlay()
    player.src=src
    player.play().catch(()=>{status.textContent='Não foi possível reproduzir.'})
  }
  async function inspect(bytes){
    try{
      const audio=await context.decodeAudioData(await bytes)
      return prosody(audio.getChannelData(0).subarray(0,Math.floor(audio.sampleRate*90)),audio.sampleRate)
    }catch{return null}
  }
  async function compare(blob,id){
    if(version!==id||dead)return
    if(!blob.size){status.textContent='Sem áudio. Tente novamente.';return}
    blobUrl=URL.createObjectURL(blob)
    listen.disabled=remove.disabled=false
    status.textContent='Analisando no aparelho…'
    if(!window.AudioContext){status.textContent='Ouça e compare.';return}
    context=new AudioContext()
    const [first,second]=await Promise.all([
      inspect(fetch(source).then(r=>r.arrayBuffer())),inspect(blob.arrayBuffer())])
    if(version!==id||dead)return
    describe(graphs,'Original',first);describe(graphs,'Minha fala',second)
    status.textContent='Pausas internas a partir de 125 ms. Use os gráficos como referência de ritmo.'
  }
  const record=button(actions,'Gravar tentativa',async()=>{
    if(busy){if(stream){stopMic();status.textContent='Microfone desligado.'}else erase();return}
    erase();stopPlay()
    const id=version
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){
      status.textContent='Microfone indisponível. Continue repetindo sem gravar.';return
    }
    busy=true
    record.textContent='Cancelar'
    status.textContent='Aguardando permissão do microfone…'
    try{
      const mic=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
      if(version!==id||!root.isConnected||document.hidden||!wrap.open){
        mic.getTracks().forEach(t=>t.stop());return
      }
      stream=mic
      const chunks=[]
      recorder=new MediaRecorder(mic)
      const format=recorder.mimeType
      recorder.ondataavailable=e=>{if(id===version)chunks.push(e.data)}
      recorder.onstop=()=>{
        if(version!==id)return
        stopMic()
        compare(new Blob(chunks,{type:chunks[0]?.type||format}),id)
      }
      recorder.onerror=()=>{erase();status.textContent='Gravação interrompida.'}
      recorder.start()
      const started=Date.now()
      record.textContent='Parar gravação'
      record.classList.add('n-record')
      status.textContent='● Gravando…'
      clock=setInterval(()=>{
        const elapsed=Math.floor((Date.now()-started)/1000)
        status.textContent='● Gravando · '+elapsed+' s'
        if(elapsed>=30||!root.isConnected||document.hidden)stopMic()
      },250)
    }catch{
      if(id===version){erase();status.textContent='Microfone indisponível. O treino sem gravação continua disponível.'}
    }
  },'n-primary')
  button(actions,'Original',()=>{if(!busy)play(source)})
  const listen=button(actions,'Minha fala',()=>{if(blobUrl&&!busy)play(blobUrl)})
  const remove=button(actions,'Apagar',erase)
  listen.disabled=remove.disabled=true
  const hide=()=>{if(document.hidden)lock()}
  const lock=()=>{player.pause();if(busy)erase()}
  wrap.ontoggle=()=>{if(!wrap.open)lock()}
  const observer=new MutationObserver(()=>{if(!wrap.isConnected)dispose()})
  function offscreen(){
    if(!busy)return
    const box=record.getBoundingClientRect()
    if(box.bottom<0||box.top>innerHeight)lock()
  }
  document.addEventListener('scroll',offscreen,true)
  document.addEventListener('visibilitychange',hide)
  window.addEventListener('pagehide',lock)
  window.addEventListener('nagi-stop-record',lock)
  function dispose(){
    if(dead)return
    dead=true;observer.disconnect()
    window.removeEventListener('nagi-stop-record',lock)
    window.removeEventListener('pagehide',lock)
    document.removeEventListener('visibilitychange',hide)
    document.removeEventListener('scroll',offscreen,true)
    erase();wrap.remove()
  }
  observer.observe(document.body,{subtree:true,childList:true})
  return dispose
}
