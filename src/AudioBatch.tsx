import {install} from './Operations'
import {OriginalAudio} from './OriginalAudio'
import {useRef,useState} from 'react'
import {AudioLines,Volume2} from 'lucide-react'
import {call,notifyError,num,type Card} from './core'
import {Listen,Modal,type Services} from './ui'

export function AudioBatch({api,cards,close}:{api:Services;cards:Card[];close:()=>void}) {
  const [words,word]=useState(true)
  const [original,find]=useState(false)
  const [phrases,phrase]=useState(true)
  const [speaker,choose]=useState(Number(localStorage.getItem('nagi.voicevox'))===3?3:2)
  const [busy,wait]=useState(false)
  const [notice,say]=useState('')
  const [error,fail]=useState('')
  const [count,update]=useState(0)
  const stop=useRef(false)
  const ids=new Set(cards.map(c=>c.id))
  const examples=api.db.examples.filter(e=>ids.has(e.card)&&!!e.sentence.trim())
  const jobs=[
    ...(words?cards.map(c=>({card:c.id,example:'',path:c.word_audio})):[]),
    ...(phrases?examples.map(e=>({card:e.card,example:e.id,path:e.voice})):[]),
  ]
  async function run(){
    if(busy)return
    wait(true);fail('');stop.current=false;update(0)
    let added=0,kept=0,missing=0,failed=0
    try{
      if(phrases && examples.some(e=>!e.voice)){
        say('Preparando as vozes japonesas…')
        await install('voicevox','Vozes japonesas')
        localStorage.setItem('nagi.voicevox',String(speaker))
      }
      for(const [index,job] of jobs.entries()){
        if(stop.current)break
        say((job.example?'Frase':'Pronúncia')+' · '+num(index+1)+' de '+num(jobs.length))
        try{
          const result=await call<string>('addMissingAudio',{card:job.card,example:job.example,speaker})
          if(result==='kept')kept++
          else if(result==='missing')missing++
          else added++
        }catch(e){failed++;fail(notifyError(e))}
        update(index+1)
      }
      if(added)await api.refresh()
      say((stop.current?'Interrompido · ':'')+added+' adicionados · '+kept+' preservados · '+missing+' sem pronúncia disponível · '+failed+' com erro')
    } catch(e){fail(notifyError(e));say('')}
    finally{wait(false)}
  }
  if(original)return <OriginalAudio api={api} examples={examples} back={()=>find(false)} close={close}/>
  return <Modal title="Adicionar áudio" heading={<span className="dialog-name"><AudioLines/>Adicionar áudio</span>} close={()=>{if(!busy)close()}}>
    <div className="stack audio-batch">
      <b>{cards.length===1?cards[0].term:num(cards.length)+' cartões selecionados'}</b>
      <p>Preencha os campos sem áudio. Arquivos existentes serão preservados.</p>
      <button className="secondary" disabled={busy||!examples.some(e=>!e.voice)} onClick={()=>find(true)}>
        <AudioLines/> Procurar na narração original
      </button>
      <b>Pronúncia e síntese de voz</b>
      <label className="extra-files"><input type="checkbox" disabled={busy} checked={words} onChange={e=>word(e.target.checked)}/>
        <span>Pronúncia da palavra<small>Gravações locais com a mesma leitura · {cards.filter(c=>!c.word_audio).length} sem áudio</small></span></label>
      <label className="extra-files"><input type="checkbox" disabled={busy} checked={phrases} onChange={e=>phrase(e.target.checked)}/>
        <span>Leitura da frase<small>Voz japonesa sintetizada · {examples.filter(e=>!e.voice).length} de {examples.length} sem áudio</small></span></label>
      {phrases && <>
        <div className="line">
          <select aria-label="Voz japonesa" disabled={busy} value={speaker} onChange={e=>{
            localStorage.setItem('nagi.voicevox',e.target.value);choose(Number(e.target.value))
          }}>
            <option value="2">VOICEVOX:四国めたん</option><option value="3">VOICEVOX:ずんだもん</option>
          </select>
          <Listen iconOnly file="" label="Frase" phrase={examples[0]?.sentence||'こんにちは。'} msg={fail}/>
        </div>
        <small>A primeira geração baixa o VOICEVOX e o dicionário local. Ao compartilhar o áudio, inclua o crédito da voz.</small>
      </>}
      {busy && <progress value={count} max={jobs.length||1}/>}
      {notice && <small role="status">{notice}</small>}
      {error && <small role="alert">{error}</small>}
      <footer>{busy?<button className="secondary" onClick={()=>{stop.current=true}}>Interromper</button>:<>
        <button className="secondary" onClick={close}>Fechar</button>
        <button className="primary" disabled={!jobs.length} onClick={()=>void run()}><Volume2/>Preencher ausentes</button>
      </>}</footer>
    </div>
  </Modal>
}
