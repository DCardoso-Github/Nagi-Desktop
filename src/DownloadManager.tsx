import { useState } from 'react'
import {
  CheckCircle2,
  CircleAlert,
  Download,
  FolderOpen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { open as pick } from '@tauri-apps/plugin-dialog'
import { base, call, notifyError, type Work } from './core'
import { Modal, type Services } from './ui'
import {
  chooseFiles,
  enqueue,
  isManga,
  pause,
  remove,
  resume,
  unitOf,
  useQueue,
  type Download as Job,
  type Choice,
} from './downloads'

const labels = {
  queued: 'Na fila',
  finding: 'Buscando fontes',
  downloading: 'Baixando',
  paused: 'Pausado',
  choose: 'Conferir arquivos',
  importing: 'Importando',
  done: 'Concluído',
  error: 'Atenção',
}
const filters = ['Todos', 'Em andamento', 'Pendentes', 'Concluídos']
function group({ state }: Job) {
  return state === 'done' ? 3 : ['paused', 'error', 'choose'].includes(state) ? 2 : 1
}
function bytes(n: number) {
  const u = Math.min(3, Math.max(0, Math.floor(Math.log2(n || 1) / 10)))
  return (
    (n / 1024 ** u).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) +
    ' ' +
    ['B', 'KiB', 'MiB', 'GiB'][u]
  )
}
function AddMagnet({ close }: { close: () => void }) {
  const [kind, set] = useState('Vídeo')
  const [file, attach] = useState<{ path: string; hash: string }>()
  const [reading, busy] = useState(false)
  async function loadFile() {
    busy(true)
    try {
      const path = await pick({
        multiple: false,
        filters: [{ name: 'BitTorrent', extensions: ['torrent'] }],
      })
      if (path) {
        const hash = await call<string>('torrent', { op: 'file', path })
        attach({ path, hash })
        fail('')
      }
    } catch (e) {
      fail(notifyError(e))
    } finally {
      busy(false)
    }
  }
  const [error, fail] = useState('')
  return (
    <Modal title="Adicionar torrent" close={close}>
      <form
        className="bt-form"
        onSubmit={(e) => {
          e.preventDefault()
          const fields = new FormData(e.currentTarget)
          const title = String(fields.get('title')).trim()
          if (!title) return fail('Informe o nome da obra.')
          try {
            const ok = enqueue({
              hash: file?.hash || String(fields.get('magnet')),
              source: file?.path,
              title: file ? base(file.path) : title,
              item: {
                key: '',
                provider: 'Local',
                title,
                kind: kind === 'Vídeo' ? kind : 'Mangá',
                mangaUnit: kind === 'Capítulos' ? 'chapter' : 'volume',
              },
              season: Number(fields.get('season')),
              n: Number(fields.get('number')),
            })
            if (!ok) return fail('Este torrent já está na fila.')
            close()
          } catch (e) {
            fail(notifyError(e))
          }
        }}
      >
        {file ? (
          <button type="button" className="secondary" onClick={() => attach(undefined)}>
            <Trash2 />
            {base(file.path)}
          </button>
        ) : (
          <>
            <label>
              Link magnet ou hash
              <input
                required
                autoFocus
                name="magnet"
                maxLength={8192}
                placeholder="magnet:?xt=urn:btih:…"
              />
            </label>
            <button className="secondary" type="button" disabled={reading} onClick={loadFile}>
              <FolderOpen />
              Abrir arquivo .torrent
            </button>
          </>
        )}
        <label>
          Nome da obra
          <input required name="title" maxLength={180} />
        </label>
        <div className="line wrap">
          <label>
            Formato
            <select value={kind} onChange={(e) => set(e.target.value)}>
              <option>Vídeo</option>
              <option>Volumes</option>
              <option>Capítulos</option>
            </select>
          </label>
          {kind === 'Vídeo' && (
            <label>
              Temporada
              <input type="number" min="1" max="500" name="season" placeholder="Auto" />
            </label>
          )}
          <label>
            {kind === 'Vídeo' ? 'Episódio' : kind === 'Volumes' ? 'Volume' : 'Capítulo'}
            <input type="number" min="1" max="99999" name="number" placeholder="Todos" />
          </label>
        </div>
        <small>
          Deixe o número da parte em branco para importar o pacote. O Nagi usa a rede pública BitTorrent
          e os pares podem ver seu IP. Use apenas arquivos autorizados.
        </small>
        {error && <div role="alert">{error}</div>}
        <button type="submit" disabled={reading} className="primary">
          <Plus />
          Adicionar à fila
        </button>
      </form>
    </Modal>
  )
}
function SelectFiles({ job, close }: { job: Job; close: () => void }) {
  const [parts, set] = useState<Record<number, Choice>>({})
  const [error, fail] = useState('')
  const choices = Object.values(parts)
  const manga = isManga(job.item)
  return (
    <Modal title="Conferir arquivos" close={close} wide>
      <div className="bt-form">
        <b>{job.item.title}</b>
        <small>Marque as partes desta obra e confira a numeração antes de baixar.</small>
        <div className="bt-files">
          {job.files?.map((f) => {
            const c = parts[f.index]
            return (
              <div key={f.index}>
                <label>
                  <input
                    type="checkbox"
                    checked={!!c}
                    onChange={(e) => {
                      const next = { ...parts }
                      if (e.target.checked)
                        next[f.index] = { index: f.index, season: job.season, number: job.n || 0 }
                      else delete next[f.index]
                      set(next)
                    }}
                  />
                  <span>
                    {f.name}
                    <small>{bytes(f.size)}</small>
                  </span>
                </label>
                {c && (
                  <>
                    {!manga && (
                      <label>
                        Temporada
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={c.season || ''}
                          onChange={(e) =>
                            set({ ...parts, [f.index]: { ...c, season: +e.target.value } })
                          }
                        />
                      </label>
                    )}
                    <label>
                      {unitOf(job.item)}
                      <input
                        type="number"
                        min={1}
                        max={99999}
                        value={c.number || ''}
                        onChange={(e) => set({ ...parts, [f.index]: { ...c, number: +e.target.value } })}
                      />
                    </label>
                  </>
                )}
              </div>
            )
          })}
        </div>
        {error && <div role="alert">{error}</div>}
        <button
          className="primary"
          disabled={!choices.length}
          onClick={() => {
            try {
              chooseFiles(job.hash, choices)
              close()
            } catch (e) {
              fail(notifyError(e))
            }
          }}
        >
          <Download />
          Baixar seleção ({choices.length})
        </button>
      </div>
    </Modal>
  )
}

export function DownloadManager({ api, detail }: { api: Services; detail: (w: Work) => void }) {
  const jobs = useQueue()
  const [filter, set] = useState(0)
  const [modal, open] = useState('')
  const [busy, lock] = useState(false)
  const current = jobs.find((d) => d.hash === modal)
  const close = () => open('')
  const visible = jobs.filter((d) => !filter || group(d) === filter).sort((a, b) => group(a) - group(b))
  const failed = (e: unknown) => api.msg(notifyError(e))
  return (
    <section className="bt-manager">
      <div className="bt-head">
        <div className="queue-views">
          {filters.map((label, i) => (
            <button key={i} aria-pressed={i === filter} onClick={() => set(i)}>
              {label} <b>{i ? jobs.filter((r) => group(r) === i).length : jobs.length}</b>
            </button>
          ))}
        </div>
        <button
          className="primary"
          onClick={() => {
            set(0)
            open('new')
          }}
        >
          <Plus />
          Adicionar torrent
        </button>
      </div>
      {!visible.length && (
        <div className="bt-empty">
          <Download />
          <h3>{jobs.length ? 'Nenhum download neste filtro' : 'Sua fila está vazia'}</h3>
          <span>Escolha Downloads na ficha de uma obra ou adicione um link magnet.</span>
        </div>
      )}
      {visible.map((j) => {
        const { hash, state, stats: s } = j
        const work = j.work && api.db.works.find((w) => w.id === j.work)
        const running = state === 'downloading'
        const Icon =
          state === 'done'
            ? CheckCircle2
            : state === 'paused'
              ? Pause
              : group(j) === 2
                ? CircleAlert
                : Download
        const part = j.n
          ? unitOf(j.item) + ' ' + j.n
          : isManga(j.item)
            ? 'Coleção'
            : j.season
              ? 'Temporada completa'
              : 'Pacote'
        return (
          <article className="bt-row" data-state={state} key={hash}>
            <div className="bt-mark">
              <Icon />
            </div>
            <div className="bt-body">
              <strong lang="ja">{j.item.title}</strong>
              <div className="bt-facts">
                <b>{running && s?.checking ? 'Verificando arquivos' : labels[state]}</b>
                <span>
                  {j.season && j.n
                    ? 'T' + j.season + ' · '
                    : !j.n && j.season
                      ? 'Temporada ' + j.season + ' · '
                      : ''}
                  {!j.n && j.season
                    ? j.choices?.length
                      ? j.choices.length + ' partes'
                      : 'Pacote'
                    : part}
                </span>
                {!!s?.total && (
                  <span>
                    {state === 'done' ? bytes(s.total) : bytes(s.bytes) + ' de ' + bytes(s.total)}
                  </span>
                )}
                {running && !!s?.speed && <span>{bytes(s.speed)}/s</span>}
              </div>
              {(running || state === 'finding' || state === 'paused' || state === 'importing') && (
                <progress
                  max={s?.total || 1}
                  value={s?.total ? s.bytes : state === 'paused' ? 0 : undefined}
                  aria-label={'Progresso de ' + j.item.title}
                />
              )}
              {j.note && <span className="bt-note">{j.note}</span>}
              <small title={j.title}>{j.title === j.item.title ? hash : j.title}</small>
            </div>
            <div className="bt-actions">
              {group(j) === 1 && state !== 'importing' && (
                <button className="secondary" onClick={() => pause(hash).catch(failed)}>
                  <Pause />
                  Pausar
                </button>
              )}
              {state === 'choose' && (
                <button className="primary" onClick={() => open(hash)}>
                  <FolderOpen />
                  Escolher arquivos
                </button>
              )}
              {state === 'paused' && (
                <button className="secondary" onClick={() => resume(hash)}>
                  <Play />
                  Retomar
                </button>
              )}
              {state === 'error' && (
                <button className="secondary" onClick={() => resume(hash)}>
                  <RefreshCw />
                  Tentar novamente
                </button>
              )}
              {state === 'done' && work && (
                <button className="secondary" onClick={() => detail(work)}>
                  <FolderOpen />
                  Ver obra
                </button>
              )}
              {state !== 'importing' && (
                <button
                  className="icon"
                  aria-label={state === 'done' ? 'Remover do histórico' : 'Cancelar download'}
                  title={state === 'done' ? 'Remover do histórico' : 'Cancelar download'}
                  onClick={() => open('remove-' + hash)}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          </article>
        )
      })}
      <small>
        O Nagi baixa um pacote por vez e importa as partes verificadas. Ao sair, os downloads em
        andamento serão retomados na próxima abertura.
      </small>
      {modal === 'new' && <AddMagnet close={close} />}
      {current && <SelectFiles job={current} close={close} />}
      {modal.startsWith('remove-') && (
        <Modal title="Retirar da fila?" close={close}>
          <p>
            Os dados temporários deste download serão apagados. As obras já importadas ficam na
            Biblioteca.
          </p>
          <div className="line end">
            <button className="secondary" disabled={busy} onClick={close}>
              Voltar
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                lock(true)
                try {
                  await remove(modal.slice(7))
                  close()
                } catch (e) {
                  failed(e)
                } finally {
                  lock(false)
                }
              }}
            >
              Retirar da fila
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
