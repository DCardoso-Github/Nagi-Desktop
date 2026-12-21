import { useState } from 'react'
import { Check } from 'lucide-react'
import { setting } from './jlpt'
import { call, notifyError } from './core'
import { Modal, type Services } from './ui'
export function Goals({ api, close }: { api: Services; close: () => void }) {
  const [minutes, time] = useState(setting(api.db, 'minutes', '30'))
  const [weekly, setWeekly] = useState(setting(api.db, 'learn:weekly', '210'))
  const [busy, pause] = useState(false)
  return (
    <Modal title="Metas de estudo" close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          pause(true)
          try {
            await call('setting', { key: 'learn:weekly', value: weekly })
            await call('setting', { key: 'minutes', value: minutes })
            await api.refresh()
            close()
          } catch (e) {
            api.msg(notifyError(e))
          } finally {
            pause(false)
          }
        }}
      >
        <label>
          Imersão por dia, em minutos
          <input
            required
            type="number"
            min={1}
            max={1440}
            step={1}
            value={minutes}
            onChange={(e) => time(e.target.value)}
          />
        </label>
        <label>
          Imersão nos últimos 7 dias, em minutos
          <input
            type="number"
            required
            min={1}
            max={10080}
            value={weekly}
            onChange={(e) => setWeekly(e.target.value)}
          />
        </label>
        <p>O tempo de leitura, vídeo e escuta registrado em cada obra entra na meta diária.</p>
        <button className="primary" disabled={busy}>
          <Check />
          Salvar metas
        </button>
      </form>
    </Modal>
  )
}
