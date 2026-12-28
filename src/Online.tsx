import { useEffect, useState, useMemo } from 'react'
import { BookOpen, Check, Search, Play, Subtitles, Bookmark, ArrowLeftRight, ChevronRight } from 'lucide-react'
import { call, notifyError, time, parseSubs, type Capture, type Cue, type Work } from './core'
import { CaptureDialog, type Services } from './ui'
type Source = { id: number; name: string; japanese_name?: string }
type Sub = { name: string; url: string }
type Clip = {
  id?: string
  work?: string
  title: string
  body: string
  at: number
  seconds?: number
  site: string
  video?: string
  stamp?: number
}
export function videoId(value: string) {
  try {
    const u = new URL(value)
    const key =
      u.hostname === 'youtu.be'
        ? u.pathname.slice(1)
        : ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(u.hostname)
          ? u.searchParams.get('v') || ''
          : ''
    if (u.protocol === 'https:' && /^[A-Za-z0-9_-]{11}$/.test(key)) return key
  } catch {}
  return ''
}
export function Online({ api, go }: { api: Services; go: (section: string) => void }) {
  const [tab, select] = useState('Jimaku')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    void call<{saved:boolean}>('jimaku',{op:'jimakuStatus'}).then(r=>setSaved(!!r?.saved)).catch(()=>{})
  }, [])
  const [token, auth] = useState(''),
    [query, search] = useState(''),
    [episode, number] = useState('')
  const videos = api.db.works.filter((w) => ['Vídeo', 'Anime', 'Filme', 'Série'].includes(w.kind))
  const [key, choice] = useState(videos[0]?.id || '')
  const [entries, load] = useState<Source[]>([]),
    [files, list] = useState<Sub[]>([]),
    [preview, show] = useState<{ path: string; body: string }>()
  const [url, change] = useState(''),
    [player, watch] = useState(''),
    [start, seek] = useState(0),
    [cues, update] = useState<Cue[]>([])
  const [title, name] = useState(''),
    [body, write] = useState(''),
    [site, platform] = useState('Netflix')
  const [pos, at] = useState('0'),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [cap, capture] = useState<Capture>()
  const marks = useMemo(
    () =>
      api.db.settings
        .filter((x) => x.key.startsWith('learn:web:'))
        .map((x) => JSON.parse(x.value) as Clip)
        .sort((a, b) => Number(b.stamp) - Number(a.stamp)),
    [api.db.settings],
  )
  const active = videos.find((w) => w.id === key)
  async function run(fn: () => Promise<void>) {
    if (busy) return
    lock(true)
    fail('')
    try {
      await fn()
    } catch (e) {
      fail(notifyError(e))
    } finally {
      lock(false)
    }
  }
  const add = async (m: Clip) =>
    call<{ work: string; added: number }>('bookmark', {
      site: m.site,
      title: m.title.trim(),
      body: m.body.trim(),
      video: m.video || '',
      at: m.at,
      seconds: m.seconds || 0,
      stamp: m.stamp,
    })
  const open = (m: Clip) => {
    const w = api.db.sources?.find((w) => w.id === m.work)
    if (!w) return
    const target =
      m.body.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u)?.[0] || m.body[0]
    watch('')
    capture({ work: w, sentence: m.body, pos: m.at, offset16: m.body.indexOf(target), target })
  }
  const tabs = ['Jimaku', 'YouTube', 'Marcadores', 'Transferências']
  return (
    <div className="online-sources">
      <div className="zone-tools">
        {tabs.map((t,i) => {
          const Icon=[Subtitles,Play,Bookmark,ArrowLeftRight][i]
          return (
          <button
            key={t}
            aria-pressed={tab === t}
            disabled={busy}
            onClick={() => {
              select(t)
              fail('')
              watch('')
            }}
          >
              <Icon/><span><b>{t}</b><small>{['Buscar legendas', 'Vídeos com transcrição', 'Notas do navegador','Regras de importação'][i]}</small></span><ChevronRight/>
            </button>
          )})}
      </div>
      {tab === 'Jimaku' && (
        <section className="panel stack">
          <h2>Legendas do Jimaku</h2>
          <label>
            Vídeo da biblioteca
            <select
              value={key}
              onChange={(e) => {
                choice(e.target.value)
                search('')
                list([])
                load([])
                show(undefined)
              }}
            >
              {!videos.length && <option value="">Importe um vídeo primeiro</option>}
              {videos.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
          </label>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void run(async () => {
                list([])
                show(undefined)
                load([])
                const r = await call<Source[]>('jimaku', {
                  op: 'search',
                  key: token,
                  query: query || active?.series || active?.title,
                })
                load(r)
                if (!r.length) fail('Nenhuma obra encontrada.')
              })
            }}
          >
            <div className="line wrap">
              <label className="grow">
                Título
                <input
                  value={query}
                  placeholder={active?.series || active?.title}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <label>
                Episódio
                <input
                  type="number"
                  min="1"
                  placeholder={String(active?.part || '')}
                  value={episode}
                  onChange={(e) => number(e.target.value)}
                />
              </label>
            </div>
            <label>
              {saved ? 'Chave salva neste aparelho' : 'Chave pessoal do Jimaku'}
              <input type="password" maxLength={511} autoComplete="off" value={token}
                placeholder={saved?'Digite uma nova chave para substituir':''}
                onChange={(e) => auth(e.target.value)} />
            </label>
            <div className="line wrap">
              <button type="button" disabled={busy||!token.trim()} onClick={()=>void run(async()=>{
                await call('jimaku',{op:'jimakuSave',key:token.trim()})
                setSaved(true)
                auth('')
              })}>{saved?'Substituir chave':'Salvar neste aparelho'}</button>
              {saved&&<button type="button" disabled={busy} onClick={()=>void run(async()=>{
                await call('jimaku',{op:'jimakuClear'})
                setSaved(false)
                auth('')
              })}>Apagar chave</button>}
            </div>
            <small>O título e o episódio são enviados ao Jimaku ao buscar. A chave salva fica apenas neste aparelho.</small>
            <button className="primary" disabled={!active || (!token && !saved) || busy}>
              <Search /> Buscar legendas
            </button>
          </form>
          {entries.map((x) => (
            <button
              className="secondary"
              key={x.id}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  show(undefined)
                  list([])
                  const answer = await call<Sub[]>('jimaku', {
                    op: 'files',
                    key: token,
                    entry: x.id,
                    episode: Number(episode || active?.part || 0),
                  })
                  const subs = answer.filter((f) => /\.(?:srt|ass|vtt)$/i.test(f.name))
                  list(subs)
                  if (!subs.length) fail('Nenhuma legenda individual compatível para esse episódio.')
                })
              }
            >
              {x.japanese_name || x.name}
            </button>
          ))}
          {files.map((f) => (
            <button
              className="textbtn"
              key={f.url}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  show(undefined)
                  const preview = await call<{ path: string; body: string }>('jimaku', {
                    op: 'preview',
                    url: f.url,
                  })
                  if (!parseSubs(preview.body).length) throw Error('Legenda sem trechos válidos.')
                  show(preview)
                })
              }
            >
              {f.name}
            </button>
          ))}
          {preview && (
            <>
              {parseSubs(preview.body)
                .slice(0, 5)
                .map((s, i) => (
                  <p key={i}>
                    {time(s.s)}　{s.body}
                  </p>
                ))}
              <button
                disabled={busy}
                className="primary"
                onClick={() =>
                  run(async () => {
                    await call('subtitle', { id: key, path: preview.path })
                    await api.refresh()
                    show(undefined)
                    api.msg('Legenda vinculada. Confira os tempos no leitor.')
                  })
                }
              >
                <Check />
                {active?.subtitle ? 'Substituir legenda selecionada' : 'Usar esta legenda'}
              </button>
            </>
          )}
        </section>
      )}
      {tab === 'YouTube' && (
        <section className="panel stack">
          <h2>Estudar com o YouTube</h2>
          <div className="line wrap">
            <input
              className="grow"
              style={{ width: 'auto' }}
              aria-label="Endereço do vídeo"
              value={url}
              placeholder="https://www.youtube.com/watch?v=…"
              onChange={(e) => {
                change(e.target.value)
                watch('')
                update([])
                name('')
                seek(0)
              }}
            />
            <button className="primary" disabled={!videoId(url)} onClick={() => watch(videoId(url))}>
              <Play />
              Abrir vídeo
            </button>
          </div>
          <small>
            O player se conecta ao YouTube ao abrir. Se a incorporação estiver indisponível, use os
            marcadores do navegador.
          </small>
          {player && (
            <iframe
              key={player + start}
              style={{ width: '100%', aspectRatio: '16 / 9', border: 0, minHeight: 240 }}
              title="YouTube"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="fullscreen; encrypted-media; picture-in-picture"
              src={'https://www.youtube-nocookie.com/embed/' + player + '?start=' + start}
            />
          )}
          <label>
            Título para os cartões
            <input value={title} onChange={(e) => name(e.target.value)} />
          </label>
          <label>
            Legenda própria ou autorizada
            <input
              type="file"
              accept=".srt,.ass,.vtt"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f)
                  void run(async () => {
                    if (f.size > 8000000) throw Error('Legenda muito grande.')
                    const items = parseSubs(await f.text())
                    update(items)
                    if (!items.length) fail('Nenhum trecho encontrado.')
                  })
              }}
            />
          </label>
          <div style={{ maxHeight: 330, overflow: 'auto' }}>
            {cues.map((q, i) => (
              <div key={i} className="row">
                <button
                  className="textbtn"
                  disabled={!videoId(url)}
                  onClick={() => {
                    seek(Math.floor(q.s))
                    watch(videoId(url))
                  }}
                >
                  {time(q.s)}
                </button>
                <span className="grow" lang="ja">
                  {q.body}
                </span>
                <button
                  className="icon"
                  title="Salvar trecho"
                  disabled={busy || !videoId(url)}
                  onClick={() =>
                    run(async () => {
                      await add({
                        site: 'YouTube',
                        title: title || 'YouTube · ' + videoId(url),
                        video: videoId(url),
                        at: Math.floor(q.s),
                        body: q.body,
                      })
                      await api.refresh()
                      api.msg('Trecho salvo em Marcadores.')
                    })
                  }
                >
                  <BookOpen />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {tab === 'Marcadores' && (
        <section className="stack">
          <div className="panel stack">
            <h2>Notas do navegador</h2>
            <label>
              Importar marcadores da extensão
              <input
                type="file"
                accept=".json"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f)
                    void run(async () => {
                      if (f.size > 4000000) throw Error('Arquivo grande demais.')
                      const data = JSON.parse(await f.text())
                      if (
                        data.format !== 'nagi-browser/1' ||
                        !Array.isArray(data.clips) ||
                        data.clips.length > 500
                      )
                        throw Error('Arquivo de marcadores inválido.')
                      let added = 0
                      try {
                        for (const m of data.clips) added += (await add(m)).added
                      } finally {
                        await api.refresh()
                      }
                      api.msg('Novos marcadores · ' + added)
                    })
                }}
              />
            </label>
            <details>
              <summary>Registrar manualmente</summary>
              <div className="stack">
                <div className="line wrap">
                  <select aria-label="Serviço" value={site} onChange={(e) => platform(e.target.value)}>
                    {['Netflix', 'Prime Video', 'Navegador'].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                  <input
                    aria-label="Título"
                    placeholder="Título da obra"
                    value={title}
                    onChange={(e) => name(e.target.value)}
                  />
                  <label>
                    Segundos
                    <input type="number" min="0" value={pos} onChange={(e) => at(e.target.value)} />
                  </label>
                </div>
                <textarea
                  placeholder="Frase ou anotação"
                  value={body}
                  onChange={(e) => write(e.target.value)}
                />
                <button
                  disabled={busy || !title.trim() || !body.trim()}
                  className="primary"
                  onClick={() =>
                    run(async () => {
                      await add({ site, title, body, at: +pos })
                      await api.refresh()
                      write('')
                    })
                  }
                >
                  Salvar trecho
                </button>
              </div>
            </details>
          </div>
          <div className="online-list">
            {marks.map((m) => (
              <div className="row wrap" key={m.id}>
                <div className="grow">
                  <small>
                    {m.site} · {m.title} · {time(m.at)}
                  </small>
                  <p lang="ja">{m.body}</p>
                </div>
                {m.video && (
                  <button
                    className="textbtn"
                    onClick={() => {
                      select('YouTube')
                      change('https://youtu.be/' + m.video)
                      update([])
                      name(m.title)
                      seek(m.at)
                      watch(m.video!)
                    }}
                  >
                    Abrir trecho
                  </button>
                )}
                <button className="secondary" onClick={() => open(m)}>
                  Consultar
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {tab === 'Transferências' && (
        <section className="panel stack">
          <h2>Importação ao concluir</h2>
          <p>
            Configure a pasta de destino dos arquivos concluídos no seu cliente de transferências.
            Mantenha arquivos parciais em outra pasta. O Nagi monitora a pasta escolhida e copia as obras
            para a biblioteca.
          </p>
          <button className="primary" onClick={() => go('fila')}>
            Escolher pasta monitorada
          </button>
        </section>
      )}
      {busy && <small role="status">Processando…</small>}
      {error && <p role="alert">{error}</p>}
      {cap && <CaptureDialog api={api} cap={cap} close={() => capture(undefined)} />}
    </div>
  )
}
