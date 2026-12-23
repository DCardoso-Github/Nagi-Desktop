import { useEffect, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import {
  AudioLines,
  BookOpenText,
  Check,
  Download,
  ExternalLink,
  ScanText,
  Subtitles,
  Timer,
  Cpu,
} from 'lucide-react'
import { call, notifyError } from './core'
import type { Services } from './ui'
import './components.css'

const local = [
  [
    'dictionary',
    'Dicionários e artigos',
    '50 dicionários · 18 partes · perfil sem dicionários',
    BookOpenText,
  ],
  ['voice', 'Áudios das palavras', '373.911 gravações · 8 partes · ativa a pronúncia local', AudioLines],
] as const
const optional = [
  ['speech', 'Transcrição com Whisper', 'Voz em vídeos e audiobooks · 138 MB', Subtitles],
  ['fushi-subs', 'ReazonSpeech', 'Reconhecimento de japonês em narrações · 150 MB', AudioLines],
  ['ocr', 'OCR de mangás', 'Detecção de balões e leitura de texto · 55 MB', ScanText],
  ['alignment', 'Alinhamento de áudio', 'Sincronização de texto e narração · 943 MB', Timer],
  ['advanced', 'Pacote de IA avançado', 'SubThx, alinhamento, OCR e CUDA para GPUs compatíveis · cerca de 4 GB', Cpu],
] as const
type Status = Record<string, boolean>
export function ComponentManager({ api }: { api: Services }) {
  const [state, set] = useState<Status>({})
  const [busy, lock] = useState('')
  const [message, report] = useState('')
  const [folder, select] = useState('')
  useEffect(() => {
    void call<Status>('components', { op: 'status' })
      .then(set)
      .catch((e) => report(notifyError(e)))
  }, [])
  async function run(op: 'page' | 'download' | 'restore', key: string, label: string) {
    if (busy) return
    lock(key)
    report('')
    try {
      if (op === 'page') {
        await call('components', { op, key })
        return
      }
      let path = folder
      if (op === 'restore' && !path) {
        path =
          (await open({ directory: true, title: 'Pasta com Nagi-Dados.json e as partes ZIP' })) || ''
        if (!path) return
        select(path)
      }
      report(
        label +
          (op === 'restore'
            ? ' · Verificando e preparando os arquivos…'
            : key === 'advanced' ? ' · Instalando os componentes e verificando os modelos. Em caso de interrupção, clique em Baixar para continuar.'
            : ' · Baixando e verificando os arquivos…'),
      )
      set(await call<Status>('components', { op, key, folder: path }))
      await api.refresh()
      report(label + ' · Instalação concluída.')
    } catch (e) {
      report(notifyError(e))
    } finally {
      lock('')
    }
  }
  function row(
    [key, label, note, Icon]: (typeof local)[number] | (typeof optional)[number],
    isLocal: boolean,
  ) {
    const ready = state?.[key]
    return (
      <div className="component-row" key={key}>
        <Icon />
        <div className="grow">
          <strong>{label}</strong>
          <div className="hint">{note}</div>
        </div>
        {ready ? (
          <span className="tag">
            <Check /> {key === 'dictionary' ? 'Acervo existente' : 'Instalado'}
          </span>
        ) : (
          <button
            className="secondary"
            disabled={!!busy}
            onClick={() => run(isLocal ? 'restore' : 'download', key, label)}
          >
            {!isLocal && <Download />}
            {busy === key ? 'Instalando…' : isLocal ? 'Instalar da pasta' : 'Baixar'}
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="component-manager stack" aria-busy={!!busy}>
      {message && (
        <div className="panel" role="status">
          {message}
        </div>
      )}
      <section className="panel">
        <div className="line spread wrap">
          <h2>Acervo pessoal</h2>
          <button className="textbtn" disabled={!!busy} onClick={() => run('page', 'resources', '')}>
            Abrir download privado <ExternalLink />
          </button>
        </div>
        <p>
          Com acesso ao Nagi-Dados, baixe o índice Nagi-Dados.json e as partes do recurso desejado para
          uma mesma pasta. Mantenha os ZIPs fechados.
        </p>
        {folder && (
          <button className="textbtn" disabled={!!busy} onClick={() => select('')}>
            Trocar pasta · {folder}
          </button>
        )}
        {local.map((item) => row(item, true))}
        <p className="hint">Os baralhos são opcionais. Escolha cada um em Revisar → Baralhos prontos.</p>
      </section>
      <section className="panel">
        <h2>Processamento local</h2>
        <p>O player e a revisão já estão disponíveis. Baixe só os motores que pretende usar.</p>
        {optional.map((item) => row(item, false))}
        <p className="hint">
          OCR e alinhamento compartilham o motor ONNX{' '}
          {state?.runtime ? 'já instalado' : 'de 53 MB, baixado uma única vez'}.
        </p>
      </section>
    </div>
  )
}
