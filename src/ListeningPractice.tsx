import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, EyeOff, Headphones, Pause, Play, Repeat1, SkipBack, SkipForward } from 'lucide-react'
import { type Data, type Card, type Example, url } from './core'
import { canDictate, checkDictation, pauseLength, type Difference } from './practice'
import { High, Modal } from './ui'
import { difficultClips, lastPractice, rateClip, remember, sampleError, type Mode } from './practiceSession'
import { playMedia, pauseMedia } from './audioFocus'
import { prepareSpeech } from './leveling'
import { listeningQueue } from './studyQueue'
import { call, notifyError } from './core'
import { listen } from '@tauri-apps/api/event'
import { wordKnowledge } from './jlpt'
import { filterClips, marked, toggleMark } from './practiceLab'
import './listeningPractice.css'
import { mountShadow } from './shadow'
import './readerLab.css'

type Prompt = Pick<Example, 'sentence'|'target'|'offset16'>
function Dictation({ex,card}:{ex:Prompt;card:Pick<Card, 'term'|'reading'>}) {
  const [answer,write]=useState('')
  const [result,compare]=useState<Difference|null>()
  if (!canDictate(ex.sentence)) return <small>Escolha uma frase de até 400 caracteres para o ditado.</small>
  return <form className="dictation" onSubmit={e=>{e.preventDefault();compare(checkDictation(ex,card,answer))}}>
    <label>Escreva o que ouviu
      <textarea lang="ja" autoComplete="off" spellCheck={false} maxLength={440} rows={2}
        onKeyDown={e=>{
          if(e.key==='Enter' && e.ctrlKey && !e.repeat && !e.nativeEvent.isComposing && e.keyCode!==229 && answer.trim()){
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
        }}
        value={answer} onChange={e=>{write(e.target.value);compare(undefined)}}/>
    </label>
    <button className="secondary" disabled={!answer.trim()}>Conferir escrita</button>
    <div role="status">
      {result===null && <small>Digite de 1 a 400 caracteres, sem contar espaços e pontuação.</small>}
      {result && (result.edits ? <>
        <b>{result.edits} {result.edits===1?'diferença':'diferenças'} de escrita</b>
        {(['answer','expected'] as const).map(side=><div key={side}>
          <small>{side==='answer'?'Você escreveu':'Referência'}</small>
          <div lang="ja">{result.parts.map((p,i)=>p.wrong?<mark key={i}>{p[side]||'＿'}</mark>:p[side])}</div>
        </div>)}
      </> : <b>A escrita confere.</b>)}
      {result && <p lang="ja">{ex.sentence}</p>}
    </div>
    <small>Espaços, pontuação e diferenças entre hiragana e katakana são ignorados.</small>
  </form>
}

export function ListeningPractice({db,mode}:{db:Data;mode:Exclude<Mode,'reinforce'>}) {
  const [initial]=useState(lastPractice)
  const [input,showInput]=useState(false)
  const [problem,setProblem]=useState('')
  const [sample,setSample]=useState<{sentence:string;src:string}>()
  useEffect(()=>()=>{ if(sample)URL.revokeObjectURL(sample.src) },[sample])
  const [deck,choose] = useState('')
  const [errors,filter] = useState(false)
  const [index,move] = useState(-1)
  const [repeat,loop] = useState(false)
  const [continuous,advance] = useState(mode==='shadow')
  const [speed,rate] = useState(1)
  const [gap,rest] = useState(0)
  const [visible,reveal] = useState(false)
  const [playing,update] = useState(false)
  const [failed,fail] = useState(false)
  const media = useRef<HTMLAudioElement>(null)
  const serial = useRef(0)
  const resume = useRef(false)
  const [topic,search] = useState('')
  const [count,limit] = useState('')
  const [only,saved] = useState(false)
  const [later,mark] = useState(()=>marked(localStorage))
  const [difficult,setDifficult] = useState(difficultClips)
  const [retryOnly,drill] = useState(()=>initial?.mode===mode && !!initial.retry && difficult.has(initial.clip))
  const [global,enable] = useState(false)
  const [warning,warn] = useState('')
  const [broken,missing] = useState<Set<string>>(new Set())
  const root = useRef<HTMLElement>(null)
  useEffect(()=>{
    let live=true
    call<string[]>('inspectCards').then(rows=>{
      if(live && Array.isArray(rows))missing(new Set(rows))
    }).catch(()=>{})
    return ()=>{live=false}
  },[db.examples])
  useEffect(()=>{
    if(!global)return
    let live=true
    const unlisten=listen<number>('listen-key',({payload})=>{
      if(live)root.current?.querySelectorAll<HTMLButtonElement>('.ear-controls button')[payload-1]?.click()
    })
    unlisten.then(()=>live?call('listenKeys',{on:true}):undefined).catch(e=>{
      if(live){enable(false);warn(notifyError(e))}
    })
    return ()=>{
      live=false
      void unlisten.then(stop=>stop()).catch(()=>{})
      void call('listenKeys',{on:false}).catch(()=>{})
    }
  },[global])
  const lex = useMemo(()=>count?wordKnowledge(db):undefined,[db,!!count])
  const candidates = useMemo(()=>{
    const titles=new Map(db.works.map(w=>[w.id,w.title]))
    return listeningQueue(db.cards,db.examples,db.reviews,deck,errors)
      .filter(({ex})=>!broken.has('voice:'+ex.id))
      .map(row=>({...row,title:titles.get(row.ex.work)}))
  },[db,deck,errors,broken])
  const selection = useMemo(()=>filterClips(candidates,topic,count,later,only,lex),
    [candidates,topic,count,later,only,lex])
  const pending = useMemo(()=>selection.filter(row=>difficult.has(row.ex.id)),[selection,difficult])
  const queue = retryOnly ? pending : selection
  const decks = useMemo(()=>[...new Set(db.cards.map(c=>c.deck))].sort(),[db.cards])
  const resumed = index < 0 && initial?.mode===mode ? queue.findIndex(row=>row.ex.id===initial.clip) : -1
  const current = sample?0:Math.min(index<0?Math.max(0,resumed):index,queue.length-1)
  const item = sample ? {ex:{sentence:sample.sentence, target:'',offset16:0,id:sample.src,voice:sample.src,work:''},
    card:{term:'',reading:'',deck:'Frase avulsa'},missed:false} : queue[current]
  const id = item?.ex.id
  const src = sample?.src || (item && url(item.ex.voice))
  useEffect(()=>{ if (!sample && id) remember(mode,id,retryOnly) },[id,mode,sample,retryOnly])
  const shadow=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(mode==='shadow'&&src&&shadow.current){
      return mountShadow(shadow.current,src,()=>{
        serial.current++
        pauseMedia(media.current)
        rest(0)
        advance(false)
      })
    }
  },[mode,id])

  async function play(audio:HTMLAudioElement) {
    if(mode==='shadow') window.dispatchEvent(new Event('nagi-stop-record'))
    rest(0)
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
    if(mode==='shadow') window.dispatchEvent(new Event('nagi-stop-record'))
    rest(0)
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
  },[id,deck,errors,retryOnly])
  function assess(again:boolean) {
    if (sample || !id) return
    setDifficult(rateClip(difficult,id,again))
    if (retryOnly && !again) go(Math.max(0, Math.min(current,queue.length-2)))
    else if (current+1 < queue.length) go(current+1)
    else go(current)
  }
  function afterClip(){
    if (repeat && media.current) {
      media.current.currentTime=0
      void play(media.current)
    } else if (!sample && continuous && current+1<queue.length) go(current+1,true)
  }
  useEffect(()=>{
    if (!gap) return
    const timer=window.setTimeout(()=>{rest(0);afterClip()},gap*1000)
    return ()=>window.clearTimeout(timer)
  },[gap,id,repeat,continuous])
  return <section ref={root} className="listening-practice">
      {input && <Modal title="Frase avulsa" close={()=>showInput(false)}>
        <form className="v1-sample" onSubmit={e=>{
          e.preventDefault()
          const fields=new FormData(e.currentTarget)
          const sentence=String(fields.get('sentence')||'').trim(), file=fields.get('audio') as File
          const reason=sampleError(sentence,file)
          if(reason)return setProblem(reason)
          go(0);setSample({sentence,src:URL.createObjectURL(file)});showInput(false)
        }}>
          <label>Frase em japonês<textarea name="sentence" lang="ja" maxLength={400} required rows={3}/></label>
          <label>Áudio da frase<input type="file" name="audio" accept="audio/*" required/></label>
          <small>Até 32 MB. A frase e o áudio ficam apenas nesta sessão, sem criar cartão.</small>
          {problem && <small role="alert">{problem}</small>}
          <button className="primary">Usar no treino</button>
        </form>
      </Modal>}
      <div className="v1-row">
        {sample ? <button onClick={()=>{go(0);setSample(undefined)}}>Voltar aos cartões</button> :
          <button className="secondary" onClick={()=>{go(current);showInput(true);setProblem('')}}>Frase avulsa</button>}
        {!sample && <button className="secondary" aria-pressed={retryOnly}
          disabled={!retryOnly&&!pending.length} onClick={()=>{go(0);drill(!retryOnly)}}>
          {retryOnly?'Voltar à seleção':'Repetir difíceis · '+pending.length}
        </button>}
      </div>
      {!sample && <details className="v1-filters"><summary>Filtrar frases {deck||errors||only||count||topic?'· filtros ativos':''}</summary>
      <div className="line wrap">
        <select aria-label="Baralho de escuta" value={deck} onChange={e=>{go(0);choose(e.target.value)}}>
          <option value="">Todos os baralhos</option>
          {decks.map(d=><option key={d} value={d}>{d.replaceAll('::',' › ')}</option>)}
        </select>
        <button aria-pressed={errors} onClick={()=>{go(0);filter(!errors)}}>Só erros</button>
      </div>
      <div className="ear-extra">
        <input type="search" placeholder="Obra, assunto ou etiqueta" aria-label="Filtrar por assunto" value={topic}
          onChange={e=>{go(0);search(e.target.value)}}/>
        <select value={count} aria-label="Termos novos" onChange={e=>{go(0);limit(e.target.value)}}>
          <option value="">Todos os níveis</option><option value="0">Só conhecidos</option>
          <option value="1">1 termo novo</option><option value="2">2 ou mais novos</option>
        </select>
        <button aria-pressed={only} onClick={()=>{go(0);saved(!only)}}>Só salvas</button>
      </div>
      </details>}
      {item ? <>
        <div className="line spread">
          <small>{sample?'Frase avulsa':'Frase '+(current+1)+' de '+queue.length}</small>
          {!sample && <button aria-pressed={later.has(item.ex.id)} onClick={()=>mark(toggleMark(localStorage,item.ex.id))}>
            {later.has(item.ex.id)?'✓ Salva para depois':'Ouvir depois'}</button>}
          {item.missed && <span className="tag">Errou na última revisão</span>}
        </div>
        {!sample && <progress className="ear-progress" aria-label="Posição no treino" value={current+1} max={queue.length}/>}
        <div className="ear-prompt">
          {mode==='write' && <div className="dictation-holder" hidden={visible}>
            <Dictation key={id} card={item.card} ex={item.ex}/>
          </div>}
          {visible ? <div>
            <High ex={item.ex}/>
            <p lang="ja"><b>{item.card.term}</b>　{item.card.reading}</p>
            <small>{db.works.find(w=>w.id===item.ex.work)?.title || item.card.deck}</small>
          </div> : mode==='write' ? null :
            <><Headphones/><strong>{mode!=='shadow'?'Ouça a frase':gap?'Sua vez · repita em voz alta':'Ouça e repita em voz alta'}</strong></>}
          {mode==='shadow' && <small role="status">{gap?'Pausa de '+gap.toFixed(1).replace('.',',')+' s':
            'Após o áudio, você terá uma pausa para repetir a fala.'}</small>}
          <button className="textbtn" onClick={()=>reveal(!visible)}>
            {visible ? <><EyeOff/> Ocultar frase</> : <><Eye/> Revelar frase</>}
          </button>
          {visible && <div className="ear-rate">
            <button onClick={()=>{
              const audio=media.current!
              audio.currentTime=0
              advance(false)
              void play(audio)
            }}><Play/> Ouvir de novo</button>
            {!sample && <>
              <button aria-pressed={difficult.has(id)} onClick={()=>assess(true)}>
                {difficult.has(id)?'Na fila de difíceis':'Difícil'}
              </button>
              <button className="primary" onClick={()=>assess(false)}>Entendi</button>
            </>}
          </div>}
        </div>
        {mode==='shadow'&&<div ref={shadow}/>}
        <audio key={id} ref={media} src={src} loop={repeat && mode!=='shadow'} crossOrigin="anonymous"
          preload="metadata" onPlay={()=>update(true)} onPause={()=>update(false)}
          onError={()=>fail(true)} onEnded={e=>{
            update(false)
            if (mode==='shadow') rest(pauseLength(e.currentTarget.duration,speed))
            else afterClip()
          }}/>
        <div className="ear-controls">
          <button aria-label="Frase anterior" disabled={!current} onClick={()=>go(current-1,playing)}><SkipBack/></button>
          <button className="primary" aria-label={gap?'Interromper pausa':playing?'Pausar frase':'Ouvir frase'} onClick={()=>{
            if (gap) return rest(0)
            const audio = media.current!
            if (playing) {serial.current++; pauseMedia(audio)}
            else void play(audio)
          }}>{playing||gap?<Pause/>:<Play/>}</button>
          <button aria-label="Próxima frase" disabled={!!sample || current+1>=queue.length} onClick={()=>go(current+1,playing)}><SkipForward/></button>
        </div>
        {failed && <small role="alert">{sample?'Não foi possível reproduzir este áudio. Escolha outro arquivo.':
          'Áudio indisponível. Sincronize as mídias ou passe à próxima frase.'}</small>}
        <div className="ear-controls">
          <button aria-pressed={repeat} onClick={()=>{loop(!repeat);advance(false)}}><Repeat1/> Repetir</button>
          {!sample && mode!=='write' && <button aria-pressed={continuous} onClick={()=>{advance(!continuous);loop(false)}}>Avançar ao fim</button>}
          <select aria-label="Velocidade da escuta" value={speed}
            onChange={e=>{rate(+e.target.value);media.current!.playbackRate=+e.target.value}}>
            {[0.75,0.9,1,1.25,1.5].map(v=><option key={v} value={v}>{v}×</option>)}
          </select>
        </div>
      </> : <p role="status">{retryOnly?'Nenhuma fala difícil pendente nesta seleção.':only||topic||count?'Nenhuma frase local com esses filtros.':errors?'Nenhum erro recente com áudio nesta seleção.':
        'Use uma frase avulsa ou sincronize cartões com áudio da sentença.'}</p>}
      <div className="ear-extra">
        <button aria-pressed={global} onClick={()=>{enable(!global);warn('')}}>Atalhos globais {global?'ativos':''}</button>
        <small>{warning||'Ctrl + Alt + ← / Espaço / → enquanto o treino estiver aberto.'}</small>
      </div>
      <small>“Difícil” separa a fala neste aparelho. “Entendi” a retira da fila de difíceis. As notas dos cartões permanecem iguais.</small>
    </section>
}
