import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { listen } from '@tauri-apps/api/event'
import { AudioLines, Blocks, Cloud, Brain, CalendarClock, Search, X, CircleHelp, Database,
  FolderInput, FolderTree, Monitor, HardDrive, Info, Palette, RotateCcw, Save,
  ScanSearch, TimerReset, Target, RefreshCw } from 'lucide-react'
import { call, finishCaptures, notifyError } from './core'
import { setting } from './jlpt'
import { Modal, type Services } from './ui'

export const entries = [
  [0, Palette, 'Aparência', 'Japonês, fontes e temas'],
  [1, AudioLines, 'Pronúncia', 'Vozes e dicionários'],
  [4, Brain, 'Revisão', 'Memória e intervalos'],
  [2, ScanSearch, 'Identificação', 'Catálogos e metadados'],
  [3, Database, 'Dados', 'Biblioteca e backup'],
  [8, Cloud, 'Nuvem', 'Google Drive e OneDrive'],
  [6, Blocks, 'Componentes', 'OCR, voz e modelos'],
  [9, Monitor, 'Janela', 'Bandeja e fechamento'],
  [5, Info, 'Sobre', 'Versão e atualizações'],
] as const

const aliases = [
  'tema tamanho dicionário livros legendas entrelinhas leitura', 'tts voz áudio volume gravações voicevox',
  'anilist myanimelist mal metadados', 'armazenamento pasta arquivos cópias importar exportar',
  'fsrs agendamento retenção', 'github atualizar instalador licença créditos', 'gpu cuda motores acervo pessoal instalar download whisper', '', 'onedrive google drive nuvem sincronizar mídia dicionários cartões conta', 'segundo plano perguntar minimizar sair fechar windows',
]
export function initialPanel(seed: string) {
  const found = entries.find(([id]) => seed === 'panel-' + id)
  return found?.[0] ?? (seed === 'review' ? 4 : seed === 'components' ? 6 : seed === 'updates' ? 5 : 0)
}
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const sections = [
  ['Estudo', entries.slice(0,3)],
  ['Biblioteca', entries.slice(3,6)],
  ['Aplicativo', entries.slice(6)],
] as const

export function SettingsNav({ panel, choose }: { panel: number; choose: (id: number,query:string) => void }) {
  const [query, filter] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.key.toLowerCase() !== 'f' || e.isComposing ||
        document.querySelector('[role=dialog]')) return
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener('keydown',key,true)
    return () => window.removeEventListener('keydown',key,true)
  }, [])
  const terms = fold(query).trim().split(/\s+/)
  const matches = entries.filter(([id,,name,hint]) =>
    terms.every(q => fold(name + ' ' + hint + ' ' + aliases[id]).includes(q)))
  return <nav className="n-rail" aria-label="Configurações do Nagi">
    <div className="n-search">
      <Search aria-hidden/>
      <input ref={input} type="search" aria-label="Filtrar ajustes" placeholder="Filtrar ajustes"
        value={query} onChange={e => filter(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') { e.preventDefault(); filter('') }
          if (e.key === 'Enter' && matches.length) choose(matches[0][0],fold(query))
        }}/>
      {query ? <button aria-label="Limpar filtro" onClick={() => { filter(''); input.current?.focus() }}><X/></button>
        : <kbd>Ctrl F</kbd>}
    </div>
    {sections.map(([title, group]) => {
      const visible = group.filter(item => matches.includes(item))
      if (!visible.length) return null
      return <div key={title} className="n-category">
        <strong>{title}</strong>
        {visible.map(([id,Icon,label,hint]) => <button key={id}
          aria-current={panel === id ? 'page' : undefined} onClick={() => choose(id,fold(query))}>
          <Icon aria-hidden/><span>{label}<small>{hint}</small></span>
        </button>)}
      </div>
    })}
    {!matches.length && <p role="status">Nenhum ajuste encontrado.</p>}
  </nav>
}

const defaults = { retention: 90, retry: 1, maximum: 36500, cooldown: 30, four:false }
const rules = [
  ['retention', Target, 'Retenção desejada', '%', 75, 98, 'Uma meta maior costuma aumentar a carga de revisões.'],
  ['maximum', CalendarClock, 'Intervalo máximo', 'dias', 1, 36500, 'Limita quando o FSRS agenda a próxima revisão após um acerto.'],
  ['retry', TimerReset, 'Reaprender após erro', 'min', 1, 1440, 'Tempo até a próxima tentativa quando você escolhe Errei.'],
  ['cooldown', RefreshCw, 'Intervalo mínimo do Instant', 'min', 1, 1440, 'Evita repetir cedo demais cartões com previsão de memória.'],
] as const
export function SchedulePanel({ api }: { api: Services }) {
  const [config, set] = useState<typeof defaults>(() => {
    try { return { ...defaults, ...JSON.parse(setting(api.db, 'review.schedule','{}')) } }
    catch { return defaults }
  })
  const [busy, wait] = useState(false)
  async function save() {
    wait(true)
    try {
      await call('setting',{ key:'review.schedule', value:JSON.stringify(config) })
      await api.refresh()
      api.msg('Agendamento atualizado para as próximas revisões.')
    } catch (e) { api.msg(notifyError(e)) }
    finally { wait(false) }
  }
  return <form className="panel schedule-card stack" onSubmit={(e) => {e.preventDefault();void save()}}>
    <h2><Brain /> Memória e agendamento</h2>
    <div className="plan-banner">
      <strong>{config.retention}%</strong>
      <div><b>FSRS-7 · RWKV-Instant</b><small>Meta padrão para baralhos sem ajuste próprio</small></div>
    </div>
    <label className="answer-count"><b>Botões de resposta</b>
      <small>Use as teclas numéricas na ordem dos botões. O treino livre continua com duas respostas.</small>
      <select value={config.four?'4':'2'} onChange={e=>set({...config,four:e.target.value==='4'})}>
        <option value="2">2 · Errei e Bom</option>
        <option value="4">4 · Errei, Difícil, Bom e Fácil</option>
      </select>
    </label>
    <div className="schedule-grid">{rules.map(([k,Icon,name,unit,min,max,help]) =>
      <label key={k}><span><Icon /> {name}</span><small>{help}</small>
        <div><input type="number" required min={min} max={max} value={config[k] || ''}
          onChange={e => set({ ...config, [k]: Number(e.target.value) })} /><b>{unit}</b></div>
      </label>)}</div>
    <p className="line"><CircleHelp /> O Instant prioriza previsões abaixo da meta. Sem previsão, vale o vencimento do FSRS. Ajuste os limites de cada baralho em Revisar.</p>
    <div className="line filters">
      <button type="button" className="textbtn" onClick={() => set(defaults)}><RotateCcw /> Restaurar padrão</button>
      <button className="primary" disabled={busy}><Save /> Salvar agendamento</button>
    </div>
  </form>
}

export function StoragePanel({ api }: { api: Services }) {
  const [paths, show] = useState<{root:string;library:string;cardMedia:string}>()
  const [action, choose] = useState<'organize' | 'move' | 'cards'>()
  const [separate, setSeparate] = useState(true)
  const [folder, setFolder] = useState('')
  const [busy, setBusy] = useState(false)
  const [step, status] = useState('')
  const [error, fail] = useState('')
  useEffect(() => {
    void call<{root:string;library:string;cardMedia:string}>('storage',{op:'info'}).then(show).catch(e => fail(notifyError(e)))
    const off = listen<string>('storage-progress', e => status(e.payload))
    return () => { void off.then(fn => fn()).catch(() => {}) }
  },[])
  async function pick() {
    try {
      const target = await open({directory:true, multiple:false, title:'Escolha onde criar a pasta Nagi'})
      if (!target) return
      setFolder(target)
      fail('')
      choose('move')
    } catch (e) { fail(notifyError(e)) }
  }
  async function run() {
    if (!action || busy) return
    fail('')
    setBusy(true)
    status('Aguarde a conclusão')
    try {
      await finishCaptures()
      const result=await call<{count:number;extra?:number}>('storage',{op:action,folder,separate})
      if (action === 'move') { status('Reiniciando o Nagi…');return }
      await api.refresh()
      api.msg(action === 'cards' ? 'Mídias organizadas · ' + result.count + ' vínculos atualizados · ' + (result.extra || 0) + ' arquivos sem vínculo separados.' : result.count ? 'Organização concluída · ' + result.count + ' registros atualizados.' : 'A biblioteca já está organizada.')
      choose(undefined)
    } catch (e) { fail(notifyError(e)) }
    finally { setBusy(false) }
  }
  return <section className="panel stack storage-card">
    <h2><HardDrive /> Armazenamento</h2>
    {paths && <>
      <div className="location"><small>Dados, cartões e dicionários</small><strong>{paths.root}</strong></div>
      <div className="location"><small>Cópias das obras</small><strong>{paths.library}</strong></div>
      <p>As novas importações são separadas por tipo e obra. Organize as cópias antigas sem alterar os arquivos de origem.</p>
      <div className="line filters">
        <button className="primary" onClick={() => {fail('');choose('organize')}}><FolderTree /> Organizar biblioteca</button>
        <button className="secondary" onClick={pick}><FolderInput /> Alterar pasta</button>
      </div>
      <div className="card-storage">
        <div className="location"><small>Mídias dos cartões</small><strong>{paths.cardMedia}</strong></div>
        <p>Uma pasta por baralho, com pronúncias, frases e imagens lado a lado.</p>
        <button className="secondary" onClick={()=>{fail('');choose('cards')}}><FolderTree/> Organizar mídias dos cartões</button>
      </div>
    </>}
    {!action && error && <small role="alert">{error}</small>}
    {action && <Modal title={action==='move'?'Transferir dados e biblioteca':action==='cards'?'Organizar mídias dos cartões':'Organizar biblioteca'}
      close={() => {if(!busy)choose(undefined)}}>
      <div className="stack">
        {action==='move' ? <>
          <b style={{overflowWrap:'anywhere'}}>{folder.replace(/[\\/]$/, '')}\\Nagi</b>
          <p>O Nagi criará uma nova pasta com as obras, cartões, históricos, dicionários e componentes. Você precisa de espaço para a cópia completa. A pasta anterior será mantida.</p>
          <small>Após conferir os arquivos, o aplicativo reiniciará na nova pasta. Mantenha a unidade conectada.</small>
        </> : action==='cards' ? <>
          <b>Uma pasta por baralho</b>
          <p>As mídias ficam diretamente na pasta do baralho, com o termo e o tipo de anexo no nome. As capas vão para Capas. Os vínculos são preservados, inclusive na lixeira.</p>
          <label className="extra-files"><input type="checkbox" disabled={busy} checked={separate} onChange={e=>setSeparate(e.target.checked)}/>
          <span>Separar arquivos antigos sem vínculo<small>Guardar gravações e imagens antigas em Sem vínculo, por tipo de mídia.</small></span></label>
        </> : <>
          <b>Biblioteca → Tipo → Obra → Episódios ou volumes</b>
          <p>Os arquivos já copiados receberão nomes organizados. As legendas e narrações vinculadas acompanham a obra. Seus originais ficam no lugar.</p>
        </>}
        {busy ? <><progress aria-label="Transferindo" /><small role="status">{step}</small></> :
          <small>Feche os leitores e aguarde a fila de processamento antes de começar.</small>}
        {error && <p role="alert">{error}</p>}
        <div className="line filters">
          <button className="secondary" disabled={busy} onClick={() => choose(undefined)}>Cancelar</button>
          <button className="primary" disabled={busy} onClick={run}>{action==='move'?'Copiar e reiniciar':action==='cards'?'Organizar anexos':'Organizar agora'}</button>
        </div>
      </div>
    </Modal>}
  </section>
}
