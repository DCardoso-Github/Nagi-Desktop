import { useState } from 'react'
import { Smartphone, ArrowDownToLine, FileOutput } from 'lucide-react'
import { open, save } from '@tauri-apps/plugin-dialog'
import { defaultTiming, timingSource } from './deckTiming'
import { type Card, call, notifyError } from './core'
import { Modal, type Services } from './ui'

export function Offline({ api, queue }: { api: Services; queue: Card[] }) {
  const [active, show] = useState(false),
    [count, take] = useState(30),
    [media, attach] = useState(true),
    [busy, wait] = useState(false),
    [message, report] = useState('')
  async function transfer(out: boolean, newCards = false) {
    wait(true)
    report('')
    try {
      if (out) {
        const path = await save({
          defaultPath: 'Nagi-' + Date.now() + '.html',
          filters: [{ name: 'Sessão offline', extensions: ['html'] }],
        })
        if (!path) return
        const cards = queue.slice(0, count).map((x) => x.id)
        const deck = queue[0].deck
        const timing = timingSource(deck)?.timing ?? defaultTiming(api.db)
        const last = Object.fromEntries(queue.slice(0, count).map((c) => [c.id, c.last_review]))
        await call('mobilePack', { path, cards, media, deck, timing, last })
        report(
          'Arquivo criado com ' +
            cards.length +
            ' cartões. Transfira o HTML para o aparelho e abra-o no navegador.',
        )
      } else {
        const path = await open({
          multiple: false,
          filters: [
            { name: newCards ? 'Cartões do Nagi Mobile' : 'Respostas do Nagi', extensions: ['json'] },
          ],
        })
        if (!path) return
        const r = await call<{ applied: number; repeated: number; removed?: number; created?: number }>(
          'mobileVotes',
          {
            path,
            newCards,
          },
        )
        await api.refresh()
        report(
          (newCards ? 'Cartões criados · ' + r.created + '  |  ' : '') +
            'Respostas aplicadas · ' +
            r.applied +
            '  |  Já recebidas · ' +
            r.repeated +
            (r.removed ? '  |  Desfeitas · ' + r.removed : ''),
        )
      }
    } catch (e) {
      report(notifyError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button
        className="textbtn practice"
        onClick={() => {
          show(true)
          report('')
        }}
      >
        <Smartphone />
        Revisar em outro aparelho
      </button>
      {active && (
        <Modal
          title="Sessão offline"
          close={() => {
            if (!busy) show(false)
          }}
        >
          <div className="stack">
            <p>
              Leve os cartões pendentes desta seleção em um arquivo HTML privado. Cada cartão aparece uma
              vez. A agenda será recalculada no computador.
            </p>
            <label>
              Quantidade · {queue.length} disponíveis
              <select value={count} onChange={(e) => take(+e.target.value)}>
                {[10, 30, 50, 100, 200].map((n) => (
                  <option key={n} value={n}>
                    Até {n} cartões
                  </option>
                ))}
              </select>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={media} onChange={(e) => attach(e.target.checked)} />
              Incluir recortes de áudio e imagens
            </label>
            <button className="primary" disabled={!queue.length || busy} onClick={() => transfer(true)}>
              <FileOutput />
              Exportar sessão HTML
            </button>
            <p>
              No navegador do celular, toque em Salvar respostas. Traga o JSON para o computador e
              importe aqui. A transferência é manual.
            </p>
            <button className="secondary" disabled={busy} onClick={() => transfer(false)}>
              <ArrowDownToLine />
              Importar respostas JSON
            </button>
            <p>Os cartões criados no celular entram no baralho Nagi Mobile com as respostas salvas.</p>
            <button className="secondary" disabled={busy} onClick={() => transfer(false, true)}>
              <Smartphone />
              Importar cartões do celular
            </button>
            <small role="status">{busy ? 'Aguarde…' : message}</small>
          </div>
        </Modal>
      )}
    </>
  )
}
