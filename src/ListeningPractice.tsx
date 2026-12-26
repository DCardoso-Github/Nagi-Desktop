import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, EyeOff, Headphones, Pause, Play, Repeat1, SkipBack, SkipForward } from 'lucide-react'
import { type Data, url } from './core'
import { High, Modal } from './ui'
import { playMedia, pauseMedia } from './audioFocus'
import { prepareSpeech } from './leveling'
import { listeningQueue } from './studyQueue'
import './listeningPractice.css'

export function ListeningPractice({db,close}:{db:Data;close:()=>void}) {
  const [deck,choose] = useState('')
  const [errors,filter] = useState(false)
  const [index,move] = useState(0)
  const [repeat,loop] = useState(false)
  const [continuous,advance] = useState(false)
  const [speed,rate] = useState(1)
  const [visible,reveal] = useState(false)
  const [playing,update] = useState(false)
  const [failed,fail] = useState(false)
  const media = useRef<HTMLAudioElement>(null)
  const serial = useRef(0)
  const resume = useRef(false)
  const queue = useMemo(()=>listeningQueue(db.cards,db.examples,db.reviews,deck,errors),
    [db.cards,db.examples,db.reviews,deck,errors])
  const decks = useMemo(()=>[...new Set(db.cards.map(c=>c.deck))].sort(),[db.cards])
  const current = Math.min(index,queue.length-1)
  const item = queue[current]
  const id = item?.ex.id

  async function play(audio:HTMLAudioElement) {
    const token = ++serial.current
    fail(false)
    try {
      if (audio.error) audio.load()
      await prepareSpeech(audio)
      if (token === serial.current && audio === media.current) await playMedia(audio,true)
    } catch {
      if (token === serial.current) fail(true)
    }
  }
  function go(i:number, start=false) {
    serial.current++
    pauseMedia(media.current)
    resume.current = start
    move(i)
  }
  useEffect(()=>{
    const audio = media.current
    update(false)
    reveal(false)
    fail(false)
    if (audio) {
      audio.playbackRate = speed
      if (resume.current) void play(audio)
    }
    resume.current = false
    return ()=>{ serial.current++; pauseMedia(audio) }
  },[id,deck,errors])
  return <Modal title="Treinar escuta" close={close}>
    <section className="listening-practice">
      <div className="line wrap">
        <select aria-label="Baralho de escuta" value={deck} onChange={e=>{go(0);choose(e.target.value)}}>
          <option value="">Todos os baralhos</option>
          {decks.map(d=><option key={d} value={d}>{d.replaceAll('::',' › ')}</option>)}
        </select>
        <button aria-pressed={errors} onClick={()=>{go(0);filter(!errors)}}>Só erros</button>
      </div>
      {item ? <>
        <div className="line spread">
          <small>Frase {current+1} de {queue.length}</small>
          {item.missed && <span className="tag">Errou na última revisão</span>}
        </div>
        <div className="ear-prompt">
          {visible ? <div>
            <High ex={item.ex}/>
            <p lang="ja"><b>{item.card.term}</b>　{item.card.reading}</p>
            <small>{db.works.find(w=>w.id===item.ex.work)?.title || item.card.deck}</small>
          </div> : <><Headphones/><strong>Ouça e repita em voz alta</strong></>}
          <button className="textbtn" onClick={()=>reveal(!visible)}>
            {visible ? <><EyeOff/> Ocultar frase</> : <><Eye/> Revelar frase</>}
          </button>
        </div>
        <audio key={id} ref={media} src={url(item.ex.voice)} loop={repeat} crossOrigin="anonymous"
          preload="metadata" onPlay={()=>update(true)} onPause={()=>update(false)}
          onError={()=>fail(true)} onEnded={()=>{
            update(false)
            if (continuous && current+1<queue.length) go(current+1,true)
          }}/>
        <div className="ear-controls">
          <button aria-label="Frase anterior" disabled={!current} onClick={()=>go(current-1,playing)}><SkipBack/></button>
          <button className="primary" aria-label={playing?'Pausar frase':'Ouvir frase'} onClick={()=>{
            const audio = media.current!
            if (playing) {serial.current++; pauseMedia(audio)}
            else void play(audio)
          }}>{playing?<Pause/>:<Play/>}</button>
          <button aria-label="Próxima frase" disabled={current+1>=queue.length} onClick={()=>go(current+1,playing)}><SkipForward/></button>
        </div>
        {failed && <small role="alert">Áudio indisponível. Sincronize as mídias ou passe à próxima frase.</small>}
        <div className="ear-controls">
          <button aria-pressed={repeat} onClick={()=>{loop(!repeat);advance(false)}}><Repeat1/> Repetir</button>
          <button aria-pressed={continuous} onClick={()=>{advance(!continuous);loop(false)}}>Avançar ao fim</button>
          <select aria-label="Velocidade da escuta" value={speed}
            onChange={e=>{rate(+e.target.value);media.current!.playbackRate=+e.target.value}}>
            {[0.75,0.9,1,1.25,1.5].map(v=><option key={v} value={v}>{v}×</option>)}
          </select>
        </div>
      </> : <p role="status">{errors?'Nenhum erro recente com áudio nesta seleção.':
        'Crie um cartão com áudio da frase ou sincronize as gravações para começar.'}</p>}
      <small>Os cartões com erro na última revisão aparecem primeiro. Este treino preserva os intervalos e o histórico de consumo.</small>
    </section>
  </Modal>
}
