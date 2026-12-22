import { useState } from 'react'
import { AudioLines } from 'lucide-react'
import { levelingEnabled, setLeveling } from './leveling'

export function AudioLevels() {
  const [on, set] = useState(levelingEnabled)
  return (
    <section className="panel stack">
      <h3>
        <AudioLines /> Volume de reprodução
      </h3>
      <label className="line">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) => {
            setLeveling(e.target.checked)
            set(e.target.checked)
          }}
        />
        Normalizar o volume de cartões e obras
      </label>
      <small>
        Realça falas baixas e limita picos sem alterar os arquivos. Para vídeos abertos no mpv, reabra a
        obra após mudar esta opção.
      </small>
    </section>
  )
}
