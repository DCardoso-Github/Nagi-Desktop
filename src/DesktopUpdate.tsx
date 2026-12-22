import { useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { call, finishCaptures, notifyError } from './core'
import { version } from '../package.json'

type Update = { current: string; version?: string; size?: number; digest?: string; notes?: string }

export function DesktopUpdate() {
  const [release, setRelease] = useState<Update>()
  const [busy, setBusy] = useState<'check' | 'install'>()
  const [error, setError] = useState('')

  async function run(op: 'check' | 'install') {
    if (busy) return
    setBusy(op)
    setError('')
    try {
      if (op === 'install') await finishCaptures()
      const result = await call<Update>('updateDesktop', {
        op, version: release?.version, digest: release?.digest,
      })
      if (op === 'check' || !result.version) setRelease(result)
    } catch (e) {
      setError(notifyError(e))
      if (op === 'check') setRelease(undefined)
    } finally {
      setBusy(undefined)
    }
  }
  return (
    <div className="stack" aria-busy={!!busy}>
      <h2>Nagi · {version}</h2>
      <div className="line filters">
        <button className="secondary" disabled={!!busy} onClick={() => run('check')}>
          <RefreshCw /> {busy === 'check' ? 'Consultando GitHub…' : 'Verificar atualizações'}
        </button>
        {release?.version && (
          <button className="primary" disabled={!!busy} onClick={() => run('install')}>
            <Download /> {busy === 'install' ? 'Baixando e verificando…' : 'Baixar e instalar ' + release.version}
          </button>
        )}
      </div>
      <div role="status" aria-live="polite">
        {busy === 'install' && <progress aria-label="Baixando e verificando o instalador" />}
        {!busy && release && !release.version && 'Você está usando a versão mais recente.'}
        {release?.version && (
          <>
            <b>Versão {release.version} · {Math.ceil((release.size || 0) / 1048576)} MB</b>
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{release.notes}</p>
            <small>
              Salve as alterações e feche os leitores. O Nagi verificará o arquivo, abrirá o instalador
              do Windows e fechará o aplicativo. A biblioteca, os cartões e os componentes serão mantidos.
            </small>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
