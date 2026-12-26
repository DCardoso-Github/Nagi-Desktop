import {useEffect,useState} from 'react'
import {StepForward} from 'lucide-react'
import {call,notifyError,type Work} from './core'
import {Modal} from './ui'
import {following} from './preparation'
import './preparation.css'

export function NextPart({w,quit,pause,msg}:{w:Work;quit:()=>Promise<void>;pause:()=>void;msg:(m:string)=>void}){
  const [next,set]=useState<ReturnType<typeof following>>(null)
  const [confirm,ask]=useState(false)
  useEffect(()=>{
    let active=true
    call<Work[]>('library',{op:'sequence',work:w.id}).then(items=>{
      if(active&&Array.isArray(items))set(following(w,items))
    }).catch(()=>{})
    return ()=>{active=false}
  },[w.id])
  if(!next)return null
  const {work,gap,ambiguous}=next
  return <>
    <button className="icon" title={'Próxima parte · '+work.title} aria-label="Próxima parte" onClick={()=>{pause();ask(true)}}><StepForward/></button>
    {confirm&&<Modal title="Próxima parte" close={()=>ask(false)}>
      {gap&&<p role="alert">{gap}</p>}
      <h3 lang="ja">{work.title}</h3>
      {ambiguous?<p>Há mais de uma edição. Escolha a parte na Biblioteca.</p>:
      !work.path||work.fileOnline===0?<p>Arquivo indisponível. Transfira pela rede local ou reconecte a origem.</p>:
      <button className="primary" onClick={async()=>{
        try{await call('readerWindow',{id:work.id});ask(false);await quit()}catch(e){msg(notifyError(e))}
      }}>{gap?'Avançar mesmo assim':'Abrir próxima parte'}</button>}
    </Modal>}
  </>
}
