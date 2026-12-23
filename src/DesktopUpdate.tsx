import logo from '../src-tauri/icons/128x128.png'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { call, finishCaptures, notifyError } from './core'
import { scheduleUpdates } from './updateSchedule'
import { version } from '../package.json'

type Update = {
  current: string
  version?: string
  size?: number
  digest?: string
  notes?: string
  downloaded?: boolean
}
type Operation = 'check' | 'prepare' | 'install'
const preference = 'nagi.automaticUpdates'
export const localBuild = import.meta.env.VITE_NAGI_LOCAL === '1'

export function useDesktopUpdate(enabled: boolean) {
  enabled = enabled && !localBuild
  const [automatic, setAutomatic] = useState(() => localStorage.getItem(preference) !== 'off')
  const [release, setRelease] = useState<Update>()
  const [busy, setBusy] = useState<Operation>()
  const [error, setError] = useState('')
  const pending = useRef(false)
  const run = useCallback(async (op: Operation, selected?: Update) => {
    if (pending.current) return
    pending.current = true
    setBusy(op)
    setError('')
    try {
      if (op === 'install') await finishCaptures()
      const result = await call<Update>('updateDesktop', {
        op, version: selected?.version, digest: selected?.digest,
      })
      if (op !== 'install' || !result.version) setRelease(result)
    } catch (e) {
      setError(notifyError(e))
      if (op === 'check') setRelease(undefined)
    } finally {
      pending.current = false
      setBusy(undefined)
    }
  }, [])

  useEffect(() => {
    if (enabled && automatic) return scheduleUpdates(() => void run('prepare'), window)
  }, [enabled, automatic, run])

  function toggle(active: boolean) {
    localStorage.setItem(preference, active ? 'on' : 'off')
    setAutomatic(active)
  }
  return { automatic, toggle, busy, error, release, run, enabled }
}

export function DesktopUpdate({ update }: { update: ReturnType<typeof useDesktopUpdate> }) {
  const { automatic, toggle, busy, error, release, run, enabled } = update
  if (localBuild) return (
    <div className="stack">
      <h2 className="nagi-version"><img width="50" height="50" alt="" src={logo}/> Nagi · {version} · Local</h2>
      <p>Este perfil de testes é separado da sua instalação. As atualizações do GitHub estão desativadas.</p>
      <small>Para atualizar o executável, feche esta janela e execute <code>npm run local:build</code> na pasta do projeto.</small>
    </div>
  )
  return (
    <div className="stack" aria-busy={!!busy}>
      <h2 className="nagi-version"><img width="50" height="50" alt="" src={logo}/> Nagi · {version}</h2>
      {enabled && (
        <label className="line">
          <input type="checkbox" checked={automatic} onChange={(e) => toggle(e.target.checked)} />
          Baixar atualizações automaticamente do GitHub
        </label>
      )}
      <small>
        {enabled
          ? 'Ao abrir, ao reconectar e a cada 4 horas. Você decide quando reiniciar para instalar.'
          : 'Abra o perfil principal do Nagi para atualizar.'}
      </small>
      <div className="line filters">
        <button className="secondary" disabled={!!busy || !enabled} onClick={() => run('check')}>
          <RefreshCw /> {busy === 'check' ? 'Consultando GitHub…' : 'Verificar atualizações'}
        </button>
        {release?.version && (
          <button className="primary" disabled={!!busy || !enabled} onClick={() => run('install', release)}>
            <Download /> {busy === 'install' ? 'Verificando instalador…'
              : (release.downloaded ? 'Instalar e reiniciar · ' : 'Baixar e instalar · ') + release.version}
          </button>
        )}
      </div>
      <div role="status" aria-live="polite">
        {busy === 'prepare' && 'Procurando e preparando a versão mais recente…'}
        {(busy === 'install' || busy === 'prepare') && <progress aria-label="Verificando atualização" />}
        {!busy && !error && release && !release.version && 'Você está usando a versão mais recente.'}
        {release?.version && (
          <>
            <b>Versão {release.version} · {Math.ceil((release.size || 0) / 1048576)} MB
              {release.downloaded && ' · Download verificado'}</b>
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{release.notes}</p>
            <small>
              Salve as alterações e feche os leitores. Após a verificação, o Nagi reiniciará para
              concluir a instalação. A biblioteca, os cartões e os componentes serão mantidos.
            </small>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
