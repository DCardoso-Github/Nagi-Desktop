import './cloudSync.css'
import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import {
  BookOpen,
  Check,
  Cloud,
  FolderOpen,
  CloudCog,
  RefreshCw,
  AudioLines,
  Image,
  Layers,
  Triangle,
  Clock3,
  Unplug,
  LockKeyhole,
  AlertCircle,
  ArrowDownToLine,
} from 'lucide-react'
import { call, notifyError } from './core'
import type { Services } from './ui'

type Choice = { key: string; use: 'local' | 'remote' }
type Conflict = { key: string; kind: string; local: string; remote: string }
type Report = {
  published: number
  cards: number
  examples: number
  reviews: number
  updated: number
  uploaded: number
  downloaded: number
  dictionaries: number
  missing: number
  peers: number
  conflictCount?: number
  warnings?: string[]
  conflicts: Conflict[]
}
type Config = {
  provider: string
  folder: string
  automatic: boolean
  voiceBank: boolean
  pronunciation: boolean
  dictionaries: boolean
  media: boolean
  last: number
  report: Report | null
}
const defaults: Config = {
  provider: 'onedrive',
  folder: '',
  automatic: false,
  voiceBank: false,
  pronunciation: false,
  dictionaries: false,
  media: false,
  last: 0,
  report: null,
}
const status = () => call<Config>('cloud', { op: 'status' })
const content = [
  ['pronunciation', AudioLines, 'Pronúncias', 'Áudio da palavra salvo em cada cartão.'],
  [
    'voiceBank',
    AudioLines,
    'Banco de pronúncias',
    'Arquivo android.db completo para consulta offline. Pode ocupar vários GB.',
  ],
  ['media', Image, 'Mídias dos cartões', 'Imagens e áudios das frases, sem as obras completas.'],
  [
    'dictionaries',
    BookOpen,
    'Dicionários',
    'Todos os pacotes, com verbetes e ilustrações. A primeira cópia pode ocupar vários GB.',
  ],
] as const
function Switch({ on, change, label }: { on: boolean; change: () => void; label: string }) {
  return (
    <button
      type="button"
      className="cloud-switch"
      role="switch"
      aria-label={label}
      aria-checked={on}
      onClick={change}
    >
      <i />
    </button>
  )
}

export function useCloudSync(api: Services, enabled: boolean) {
  const current = useRef(api)
  current.current = api
  useEffect(() => {
    if (!enabled) return
    let active = true,
      running = false
    const tick = async () => {
      if (!active || running || document.querySelector('[role=dialog],.minipop,.cloud-panel')) return
      running = true
      try {
        const options = await status()
        if (!active || !options.folder || !options.automatic || Date.now() - options.last < 15 * 60_000)
          return
        const result = await call<Config>('cloud', { op: 'sync', automatic: true })
        if (result.report?.conflicts.length)
          current.current.msg('Há edições para conferir em Configurações → Nuvem.')
        else if (result.report?.missing || result.report?.warnings?.length)
          current.current.msg('Há arquivos pendentes em Configurações → Nuvem.')
        if (result.report) await current.current.refresh()
      } catch (e) {
        current.current.msg('Sincronização pendente. ' + notifyError(e))
      } finally {
        running = false
      }
    }
    const delay = setTimeout(() => void tick(), 12000)
    const interval = setInterval(() => void tick(), 15 * 60_000)
    return () => {
      active = false
      clearInterval(interval)
      clearTimeout(delay)
    }
  }, [enabled])
}
export function CloudSync({ api }: { api: Services }) {
  const [saved, setSaved] = useState<Config>()
  const [draft, setDraft] = useState(defaults)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState('')
  function load(value: Config) {
    const next = { ...defaults, ...value, provider: value.provider || defaults.provider }
    setSaved(next)
    setDraft(next)
  }
  useEffect(() => {
    let active = true
    status()
      .then((c) => {
        if (active) load(c)
      })
      .catch((e) => fail(notifyError(e)))
    return () => {
      active = false
    }
  }, [])
  const patch = (p: Partial<Config>) => setDraft((d) => ({ ...d, ...p }))
  const dirty = !!saved && draft !== saved
  const connected = !!saved?.folder
  const report = saved?.report
  async function pick() {
    try {
      const folder = await open({
        directory: true,
        multiple: false,
        title: 'Escolha uma pasta privada que o provedor já sincroniza',
      })
      if (folder) {
        if (connected && folder !== saved?.folder)
          setDraft({ ...defaults, provider: draft.provider, folder })
        else patch({ folder })
        fail('')
      }
    } catch (e) {
      fail(notifyError(e))
    }
  }
  async function run(op: 'save' | 'sync' | 'disconnect', choice?: Choice) {
    fail('')
    setBusy(op)
    try {
      const { provider, folder, pronunciation, voiceBank, media, dictionaries, automatic } = draft
      const result = await call<Config>(
        'cloud',
        op === 'save'
          ? { op, provider, folder, pronunciation, voiceBank, media, dictionaries, automatic }
          : { op, choice },
      )
      load(result)
      if (op === 'sync') await api.refresh()
    } catch (e) {
      fail(notifyError(e))
      if (op === 'sync') await api.refresh().catch(() => {})
    } finally {
      setBusy('')
    }
  }
  return (
    <section className="cloud-panel" aria-busy={!!busy}>
      <div className="cloud-heading">
        <span>
          <CloudCog />
        </span>
        <div>
          <h2>Sincronização</h2>
          <small>Use a mesma pasta privada nos seus computadores.</small>
        </div>
        <span data-on={connected}>{connected ? 'Pasta conectada' : 'Somente local'}</span>
      </div>
      <fieldset disabled={!!busy || !saved}>
        <div className="cloud-options">
          <section>
            <h3>Conta e destino</h3>
            <div className="cloud-services">
              {(
                [
                  ['onedrive', 'OneDrive', Cloud],
                  ['google', 'Google Drive', Triangle],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={draft.provider === key}
                  onClick={() => {
                    if (draft.provider !== key) setDraft({ ...defaults, provider: key })
                  }}
                >
                  <Icon />
                  <b>{label}</b>
                  {draft.provider === key && <Check />}
                </button>
              ))}
            </div>
            <p>
              {draft.provider === 'onedrive'
                ? 'Escolha a pasta do OneDrive pessoal, do trabalho ou da escola.'
                : 'Escolha uma pasta do Google Drive para computador.'}{' '}
              A conta é gerenciada pelo aplicativo do provedor no Windows.
            </p>
            <button className="cloud-folder" type="button" onClick={pick}>
              <FolderOpen />
              <span>
                <b>{draft.folder ? 'Alterar pasta' : 'Escolher pasta'}</b>
                <small>{draft.folder || 'A Nagi criará a subpasta Nagi-Sync.'}</small>
              </span>
            </button>
            <div className="cloud-line">
              <Clock3 />
              <span>
                <b>Sincronização automática</b>
                <small>A cada 15 min na tela inicial ou na biblioteca.</small>
              </span>
              <Switch
                on={draft.automatic}
                label="Sincronização automática"
                change={() => patch({ automatic: !draft.automatic })}
              />
            </div>
          </section>
          <section>
            <h3>O que sincronizar</h3>
            <div className="cloud-line">
              <Layers />
              <span>
                <b>Cartões e revisões</b>
                <small>Baralhos, definições, exemplos e respostas.</small>
              </span>
              <strong>
                <LockKeyhole />
                Obrigatório
              </strong>
            </div>
            {content.map(([key, Icon, label, hint]) => (
              <div className="cloud-line" key={key}>
                <Icon />
                <span>
                  <b>{label}</b>
                  <small>{hint}</small>
                </span>
                <Switch on={draft[key]} label={label} change={() => patch({ [key]: !draft[key] })} />
              </div>
            ))}
          </section>
        </div>
        <div className="cloud-foot">
          <small>
            {busy === 'sync'
              ? 'Conferindo as versões dos dispositivos e copiando os arquivos selecionados…'
              : dirty
                ? 'Confira as escolhas antes de salvar.'
                : saved?.last
                  ? 'Última troca com a pasta · ' + new Date(saved.last).toLocaleString('pt-BR')
                  : 'Nenhuma troca com a pasta ainda.'}
          </small>
          {connected && !dirty && (
            <button className="textbtn" onClick={() => run('disconnect')}>
              <Unplug />
              Desconectar
            </button>
          )}
          {dirty && (
            <button className="textbtn" onClick={() => setDraft(saved!)}>
              Cancelar
            </button>
          )}
          {dirty || !connected ? (
            <button className="primary" disabled={!draft.folder} onClick={() => run('save')}>
              <Check />
              {connected ? 'Salvar alterações' : 'Conectar pasta'}
            </button>
          ) : (
            <button className="primary" onClick={() => run('sync')}>
              <RefreshCw className={busy ? 'spin' : ''} />
              Sincronizar agora
            </button>
          )}
        </div>
      </fieldset>
      {error && (
        <p role="alert">
          <AlertCircle />
          {error}
        </p>
      )}
      {report && connected && (
        <>
          <div className="cloud-stats" role="status">
            <h3>
              <ArrowDownToLine />
              Última sincronização local
            </h3>
            <div>
              {[
                [report.published, 'Cartões deste PC na pasta'],
                [report.cards, 'Novos neste PC'],
                [report.reviews, 'Respostas recebidas'],
                [report.updated, 'Edições recebidas'],
                [report.downloaded, 'Anexos recebidos'],
                [report.dictionaries, 'Novos dicionários'],
              ].map(([n, title]) => (
                <div key={title}>
                  <b>{n}</b>
                  <small>{title}</small>
                </div>
              ))}
            </div>
            <small>
              Outros dispositivos · {report.peers}　 Anexos copiados para a pasta · {report.uploaded}
            </small>
            {report.warnings?.map((message) => (
              <p role="alert" key={message}>
                {message}
              </p>
            ))}
            {report.missing > 0 && (
              <p role="alert">
                {report.missing} arquivos pendentes. Confira a disponibilidade offline e sincronize
                novamente.
              </p>
            )}
          </div>
          {report.conflicts.length > 0 && (
            <section className="cloud-conflicts">
              <h3>Edições simultâneas · {report.conflictCount ?? report.conflicts.length}</h3>
              <p>
                As duas versões foram preservadas. Escolha a que deve valer na próxima sincronização.
              </p>
              {report.conflicts.slice(0, 10).map((c) => (
                <div key={c.key}>
                  {(['local', 'remote'] as const).map((value) => (
                    <button
                      type="button"
                      key={value}
                      disabled={dirty || !!busy}
                      onClick={() => run('sync', { key: c.key, use: value })}
                    >
                      <b>{value === 'local' ? 'Manter deste PC' : 'Usar do outro dispositivo'}</b>
                      {c[value]}
                    </button>
                  ))}
                </div>
              ))}
            </section>
          )}
        </>
      )}
      <p className="cloud-note">
        O provedor conclui o envio à nuvem. Os arquivos ficam legíveis para quem tem acesso à pasta.
        Desconectar ou desativar um grupo preserva as cópias existentes. Exclusões ficam neste
        dispositivo.
      </p>
    </section>
  )
}
