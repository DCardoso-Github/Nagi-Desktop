import {useEffect, useRef, useState, useSyncExternalStore} from 'react'
import {isTauri} from '@tauri-apps/api/core'
import {getCurrentWindow} from '@tauri-apps/api/window'
import {listen} from '@tauri-apps/api/event'
import {Check, ChevronUp, MessageCircleQuestion, Monitor, PanelBottomClose, Power, Volume2, Wifi} from 'lucide-react'
import {call, finishCaptures, notifyError} from './core'
import {Modal} from './ui'
import logo from '../src-tauri/icons/128x128.png'
import {runningTasks} from './Operations'

const key = 'nagi.closeBehavior'
const choices = [
  ['ask', MessageCircleQuestion, 'Perguntar ao fechar', 'Escolha o que fazer a cada vez que fechar a janela.'],
  ['hide', PanelBottomClose, 'Manter na bandeja', 'Continue a sincronizar e instalar componentes em segundo plano.'],
  ['exit', Power, 'Sair da Nagi', 'Feche todas as janelas e encerre o aplicativo.'],
] as const
type Action = typeof choices[number][0]
function preference():Action {
  const value = localStorage.getItem(key)
  return value === 'hide' || value === 'exit' ? value : 'ask'
}
function remember(action:Action) {
  localStorage.setItem(key, action)
  window.dispatchEvent(new Event(key))
}
function subscribe(fn:()=>void) {
  window.addEventListener(key,fn)
  return () => window.removeEventListener(key,fn)
}
export function WindowPreferences() {
  const value = useSyncExternalStore(subscribe, preference)
  return <section className="panel stack close-choices">
    <h2><Monitor/> Janela e segundo plano</h2>
    <div className="tray-sample">
      <div><strong>Bandeja do Windows</strong>
        <p>Clique no ícone para voltar à Nagi. Com o botão direito, você também pode sair.</p></div>
      <div aria-hidden="true"><ChevronUp/><img src={logo} alt=""/><Wifi/><Volume2/></div>
    </div>
    <fieldset><legend>Ao fechar a janela principal</legend>
      {choices.map(([action,Icon,title,description])=>
        <label key={action} className="close-choice" data-selected={value===action}>
          <Icon/><span><b>{title}</b><small>{description}</small></span>
          <input name="window-action" type="radio" checked={value===action} onChange={()=>remember(action)}/>
        </label>)}
    </fieldset>
    <small><Check/> A escolha é salva automaticamente neste computador.</small>
  </section>
}

let saveReading:(()=>Promise<void>)|undefined
export function registerReading(save:()=>Promise<void>){
  saveReading=save
  return ()=>{ if(saveReading===save)saveReading=undefined }
}

export function WindowBehavior({msg}:{msg:(text:string)=>void}) {
  const [prompt,show]=useState(false)
  const [persist,setPersist]=useState(false)
  const [pending,setPending]=useState(false)
  const lock=useRef(false)
  const message=useRef(msg)
  message.current=msg
  async function perform(action:Action,save=false) {
    if(lock.current)return
    if(action==='ask'){setPersist(false); show(true);return}
    lock.current=true
    setPending(true)
    const original=preference()
    try{
      await saveReading?.()
      if(action==='exit')await finishCaptures()
      if(save)remember(action)
      show(false)
      await call('background',{op:action})
    }catch(error){
      if(save)remember(original)
      message.current(notifyError(error))
    }finally{lock.current=false;setPending(false)}
  }
  useEffect(()=>{
    if(!isTauri())return
    const win=getCurrentWindow()
    if(win.label!=='main')return
    const off=win.onCloseRequested(e=>{e.preventDefault();void perform(preference())})
    const quit=listen('nagi-tray-exit',()=>void perform('exit'))
    return ()=>{void off.then(fn=>fn());void quit.then(fn=>fn())}
  },[])
  if(!prompt)return null
  const close=()=>{if(!lock.current)show(false)}
  return <Modal title="Fechar a Nagi" close={close}>
    <div className="close-prompt stack">
      {runningTasks() && <p role="status">Há tarefas em andamento. Sair agora interrompe essas tarefas.</p>}
      {choices.slice(1).map(([action,Icon,title,description])=>
        <button key={action} className="close-choice" disabled={pending} onClick={()=>perform(action,persist)}>
          <Icon/><span><b>{title}</b><small>{description}</small></span>
        </button>)}
      <div className="line spread"><label><input type="checkbox" checked={persist} onChange={e=>setPersist(e.target.checked)}/> Lembrar minha escolha</label>
        <button className="textbtn" disabled={pending} onClick={close}>Cancelar</button></div>
      <small>Você pode mudar essa escolha em Configurações → Janela.</small>
    </div>
  </Modal>
}
