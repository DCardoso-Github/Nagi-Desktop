import { useEffect, useState } from 'react'
import { getCurrentWindow, availableMonitors } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { call, initial, notifyError, type Data, type Work } from './core'
import { Reader } from './Reader'
import { WindowBar } from './Window'
import { setting } from './jlpt'

export const readerOptions = (
  window as Window & { __NAGI_READER__?: { id: string; position: number | null } }
).__NAGI_READER__
export function ReaderWindow() {
  const win = getCurrentWindow()
  const [db, set] = useState(initial)
  const [work, open] = useState<Work>()
  const [message, msg] = useState('')
  const [error, fail] = useState('')
  async function refresh() {
    const next = await call<Data>('snapshot')
    set(next)
    const item = next.works.find((w) => w.id === readerOptions!.id)
    if (!item) throw Error('Obra indisponível nesta coleção.')
    open((old) => old ?? { ...item, position: readerOptions!.position ?? item.position })
  }
  useEffect(() => {
    void refresh().catch((e) => fail(notifyError(e)))
    const change = listen<{ window: string }>('nagi-captured', ({ payload }) => {
      if (payload.window !== win.label) void refresh().catch((e) => msg(notifyError(e)))
    })
    const syncStudy = () => void refresh().catch((e) => msg(notifyError(e)))
    window.addEventListener('nagi-learned', syncStudy)
    const learning = listen<{ window: string }>('nagi-learning', ({ payload }) => {
      if (payload.window !== win.label) void refresh().catch((e) => msg(notifyError(e)))
    })
    const check = window.setInterval(async () => {
      if (document.hidden) return
      try {
        const [p, size, monitors] = await Promise.all([
          win.outerPosition(),
          win.outerSize(),
          availableMonitors(),
        ])
        if (
          monitors.length &&
          !monitors.some(
            ({ position: q, size: s }) =>
              p.x + size.width > q.x &&
              p.y + size.height > q.y &&
              p.x < q.x + s.width &&
              p.y < q.y + s.height,
          )
        )
          await win.center()
      } catch {
        window.clearInterval(check)
      }
    }, 5000)
    return () => {
      window.removeEventListener('nagi-learned', syncStudy)
      void learning.then((stop) => stop())
      clearInterval(check)
      void change.then((stop) => stop())
    }
  }, [])
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => msg(''), 4500)
      return () => clearTimeout(t)
    }
  }, [message])
  const close = () => void win.destroy().catch((e) => msg(notifyError(e)))
  return (
    <>
      <WindowBar
        reading
        video={!!work && work.kind !== 'Escuta'}
        sandbox={setting(db, 'showcase') === '1'}
        msg={msg}
        collapse={() => {}}
        palette={() => {}}
      />
      <div className="shell readingmode">
        {error ? (
          <div className="page error">
            {error}
            <button className="secondary" onClick={close}>
              Fechar
            </button>
          </div>
        ) : work ? (
          <Reader work={work} api={{ db, refresh, msg }} exit={close} />
        ) : (
          <div className="page">Abrindo a obra…</div>
        )}
      </div>
      {message && (
        <div className="toast" role="status" onClick={() => msg('')}>
          {message}
        </div>
      )}
    </>
  )
}
