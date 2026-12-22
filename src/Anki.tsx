import { useState, useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import {
  Archive,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  FileUp,
  Headphones,
  Image,
  PenLine,
  Settings2,
  Volume2,
} from 'lucide-react'
import { base, choose, call, notifyError, num } from './core'
import { High, type Services } from './ui'
import './anki.css'

const fields = {
  term: 'Termo ou construção',
  reading: 'Leitura',
  definition: 'Definição',
  wordAudio: 'Áudio da palavra',
  audio: 'Áudio da frase',
  image: 'Imagem principal',
  translation: 'Tradução da frase',
  prompt: 'Frente de escrita',
}
const modes = {
  context: 'Kiku · Frase em contexto',
  grammar: 'Gramática · Vários exemplos',
  writing: 'Escrita · Leitura → kanji',
  sentence: 'Frase · Trecho em destaque',
  skip: 'Não importar este modelo',
}
type Column = keyof typeof fields
type MapFields = Record<Column, number | null> & { examples: number[]; mode: keyof typeof modes }
type Sample = { text: string; mark: string; images: string[]; sounds: string[] }
type Model = {
  id: string
  name: string
  fields: string[]
  map: MapFields
  samples: Sample[][]
  groups: { name: string; id: string; count: number }[]
}
type Package = { key: string; format: string; media: number; cards: number; models: Model[] }
type Line = {
  sentence: string
  target: string
  offset16: number
  translation: string
  prompt: string
  start: number
  focus: string
  image: string
  voice: string
}
type Preview = {
  term: string
  reading: string
  definition: string
  word: string
  examples: Line[]
  bare: boolean
}
type Result = {
  created: number
  linked: number
  examples: number
  duplicate: number
  empty: number
  bare: number
  noDefinition: number
  media: number
  missing: number
  unavailable: string[]
  unmarked: number
}
type Progress = { key: string; done: number; media: number }
function ModelEditor({ model, update }: { model: Model; update: (v: MapFields) => void }) {
  const { map, samples } = model
  const [n, pick] = useState(0),
    [line, show] = useState(0),
    [preview, set] = useState<Preview | null>(),
    [error, warn] = useState('')
  const sample = samples[n]
  useEffect(() => {
    let alive = true
    set(undefined)
    show(0)
    warn('')
    if (map.mode !== 'skip' && map.term !== null)
      call<Preview | null>('anki', { op: 'preview', fields: model.fields, sample, map })
        .then((v) => {
          if (alive) set(v)
        })
        .catch((e) => {
          if (alive) warn(notifyError(e))
        })
    return () => {
      alive = false
    }
  }, [map, sample, model.fields])
  const ex = preview?.examples[line]
  return (
    <section className="panel stack anki-model">
      <div className="line spread wrap">
        <div>
          <small>Modelo do Anki</small>
          <h3>{model.name}</h3>
        </div>
        <select
          aria-label={'Formato de ' + model.name}
          style={{ width: 'auto' }}
          value={map.mode}
          onChange={(e) => update({ ...map, mode: e.target.value as MapFields['mode'] })}
        >
          {Object.entries(modes).map(([id, v]) => (
            <option key={id} value={id}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {map.mode !== 'skip' && (
        <>
          <div className="anki-preview">
            <div className="line spread">
              <small>Prévia do cartão</small>
              <div className="line">
                <button
                  aria-label="Nota anterior"
                  className="textbtn"
                  onClick={() => pick((n + samples.length - 1) % samples.length)}
                >
                  <ChevronLeft />
                </button>
                <small>
                  {n + 1} / {samples.length}
                </small>
                <button
                  aria-label="Próxima nota"
                  className="textbtn"
                  onClick={() => pick((n + 1) % samples.length)}
                >
                  <ChevronRight />
                </button>
              </div>
            </div>
            {error && <p role="alert">{error}</p>}
            {map.term === null ? (
              <p>Escolha o campo do termo em Ajustar campos.</p>
            ) : preview === null ? (
              <p>Esta nota tem o campo do termo vazio e será ignorada.</p>
            ) : (
              preview &&
              ex && (
                <>
                  <div className="anki-head">
                    <span lang="ja">{preview.reading}</span>
                    <strong lang="ja">{preview.term}</strong>
                  </div>
                  {map.mode === 'writing' && ex.prompt && (
                    <div className="anki-line">
                      <High ex={{ sentence: ex.prompt, target: ex.focus, offset16: ex.start }} />
                    </div>
                  )}
                  {!preview.bare && (
                    <div className="anki-line">
                      <High ex={ex} />
                      {ex.translation && <small>{ex.translation}</small>}
                    </div>
                  )}
                  <p>{preview.definition || 'Sem definição no original'}</p>
                  <div className="line wrap center">
                    {preview.word && (
                      <span className="tag">
                        <Volume2 /> Palavra
                      </span>
                    )}
                    {ex.voice && (
                      <span className="tag">
                        <Headphones /> Frase
                      </span>
                    )}
                    {ex.image && (
                      <span className="tag">
                        <Image /> Imagem
                      </span>
                    )}
                    {preview.examples.length > 1 && (
                      <button
                        className="textbtn"
                        onClick={() => show((line + 1) % preview.examples.length)}
                      >
                        Exemplo {line + 1} de {preview.examples.length} →
                      </button>
                    )}
                  </div>
                </>
              )
            )}
          </div>
          <details open={map.term === null || undefined}>
            <summary>
              <Settings2 size={16} /> Ajustar campos
            </summary>
            <div className="anki-grid">
              {(Object.keys(fields) as Column[]).map((k) => (
                <label key={k}>
                  {fields[k]}
                  <select
                    value={map[k] ?? ''}
                    onChange={(e) =>
                      update({ ...map, [k]: e.target.value === '' ? null : Number(e.target.value) })
                    }
                  >
                    <option value="">Sem campo</option>
                    {model.fields.map((name, i) => (
                      <option key={i} value={i}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <h4>Frases e exemplos</h4>
            <div className="line wrap">
              {model.fields.map((name, i) => (
                <label key={i} className="toggle">
                  <input
                    type="checkbox"
                    checked={map.examples.includes(i)}
                    onChange={(e) =>
                      update({
                        ...map,
                        examples: e.target.checked
                          ? [...map.examples, i].sort((a, b) => a - b)
                          : map.examples.filter((v) => v !== i),
                      })
                    }
                  />
                  {name}
                </label>
              ))}
            </div>
            <p className="hint">
              Para exemplos numerados, selecione a primeira tradução e o primeiro áudio. Os próximos
              seguem a numeração dos campos. Todos os anexos reconhecidos ficam disponíveis no verso.
            </p>
          </details>
        </>
      )}
    </section>
  )
}
export function Anki({ api, view }: { api: Services; view: () => void }) {
  const [paths, files] = useState<string[]>([]),
    [path, source] = useState(''),
    [pkg, load] = useState<Package>(),
    [selected, check] = useState<string[]>([]),
    [deck, name] = useState(''),
    [busy, lock] = useState(''),
    [message, warn] = useState(''),
    [result, report] = useState<Result>(),
    [progress, tick] = useState<Progress>()
  useEffect(() => {
    call<string[]>('anki', { op: 'bundled' })
      .then((paths) => files(paths.filter((p) => !/^Kanken [12]\.apkg$/i.test(base(p)))))
      .catch((e) => warn(notifyError(e)))
  }, [])
  const models = pkg?.models || []
  const groups = [
    ...new Set(models.filter((m) => m.map.mode !== 'skip').flatMap((m) => m.groups.map((g) => g.id))),
  ]
    .map((id) => {
      const all = models
        .filter((m) => m.map.mode !== 'skip')
        .flatMap((m) => m.groups)
        .filter((g) => g.id === id)
      return { id, name: all[0].name, count: all.reduce((n, g) => n + g.count, 0) }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }))
  const total = groups.reduce((n, g) => n + (selected.includes(g.id) ? g.count : 0), 0)
  async function inspect(file?: string) {
    lock('Lendo o pacote…')
    warn('')
    try {
      const target = file || (await choose(['apkg'], 'Baralhos do Anki'))
      if (!target) return
      const info = await call<Package>('anki', { op: 'inspect', path: target })
      source(target)
      load(info)
      name('')
      report(undefined)
      tick(undefined)
      check([...new Set(info.models.flatMap((m) => m.groups.map((g) => g.id)))])
    } catch (e) {
      warn(notifyError(e))
    } finally {
      lock('')
    }
  }
  async function submit() {
    if (!pkg || busy || !total) return
    lock('Importando cartões e anexos…')
    warn('')
    tick(undefined)
    let stop
    try {
      stop = await listen<Progress>('anki-progress', ({ payload }) => {
        if (payload.key === pkg.key) tick(payload)
      })
      const choices = Object.fromEntries(models.map((m) => [m.id, { map: m.map, groups: selected }]))
      const res = await call<Result>('anki', {
        op: 'import',
        path,
        key: pkg.key,
        models: choices,
        deck: deck.trim(),
      })
      report(res)
      load(undefined)
      tick(undefined)
      lock('Atualizando a coleção…')
      await api.refresh()
    } catch (e) {
      warn(notifyError(e))
    } finally {
      stop?.()
      lock('')
    }
  }
  return (
    <div className="anki-import stack">
      {!pkg && (
        <>
          <section className="panel anki-start guided-import">
            <div className="anki-intro"><span><Archive/></span><div>
              <h2>Importar do Anki</h2>
              <p>Converta suas notas para o Nagi com os exemplos e as gravações originais.</p>
            </div></div>
            <button className="primary" disabled={!!busy} onClick={() => inspect()}>
              <FileUp />
              Abrir .apkg
            </button>
            <ol>
              <li><b>Selecione o pacote</b><small>Use um arquivo exportado pelo Anki.</small></li>
              <li><b>Confira os modelos</b><small>Associe os campos e veja uma prévia.</small></li>
              <li><b>Confirme a importação</b><small>Consulte o resumo de cartões e mídias.</small></li>
            </ol>
          </section>
          {result && (
            <section className="panel stack" role="status">
              <div className="line spread wrap">
                <h3>
                  <CircleCheck /> {base(path)}
                </h3>
                <button className="secondary" onClick={view}>
                  Meus cartões <ChevronRight />
                </button>
              </div>
              <div className="line wrap">
                {[
                  [result.created, result.created === 1 ? 'cartão novo' : 'cartões novos'],
                  [result.examples, result.examples === 1 ? 'exemplo' : 'exemplos'],
                  [result.media, result.media === 1 ? 'arquivo de mídia' : 'arquivos de mídia'],
                  [result.linked, result.linked === 1 ? 'nota vinculada' : 'notas vinculadas'],
                  [
                    result.duplicate,
                    result.duplicate === 1 ? 'nota já importada' : 'notas já importadas',
                  ],
                ].map(([n, t]) => (
                  <span className="tag" key={t}>
                    {num(Number(n))} {t}
                  </span>
                ))}
              </div>
              {!!(result.bare || result.empty || result.noDefinition || result.unmarked) && (
                <p>
                  Sem frase · {result.bare}　Sem definição · {result.noDefinition}　Frases sem destaque
                  seguro · {result.unmarked}　Ignoradas por termo vazio · {result.empty}
                </p>
              )}
              {!!result.missing && (
                <div role="alert">
                  Anexos ausentes ou incompatíveis · {result.missing}
                  <p>{result.unavailable.join(' · ')}</p>
                </div>
              )}
            </section>
          )}
          {!!paths.length && (
            <section>
              <h3>Pacotes neste computador</h3>
              <div className="anki-grid">
                {paths.map((f) => {
                  const title = base(f).replace(/\.apkg$/i, ''),
                    Icon = title.startsWith('Kanken')
                      ? PenLine
                      : title.includes('Kyoushi')
                        ? BookOpenText
                        : Archive
                  return (
                    <button
                      key={f}
                      disabled={!!busy}
                      className="panel line anki-source"
                      onClick={() => inspect(f)}
                    >
                      <Icon />
                      <div className="grow">
                        <b>
                          {title === 'Nihongo Kyoushi'
                            ? 'Nagi · Gramática'
                            : title === 'Ankidrone Essentials V9'
                              ? 'Nagi · Vocabulário'
                              : title}
                        </b>
                        <small>
                          {title.startsWith('Kanken')
                            ? 'Escrita de kanji'
                            : title.includes('Kyoushi')
                              ? 'Gramática em japonês'
                              : title.includes('Ankidrone')
                                ? 'Vocabulário em contexto'
                                : 'Baralho do Anki'}
                        </small>
                      </div>
                      <ChevronRight />
                    </button>
                  )
                })}
              </div>
            </section>
          )}
          <p className="hint">
            A prévia permite escolher os sub-baralhos e conferir os campos. As revisões começam do zero
            no Nagi. O arquivo original e sua coleção do Anki permanecem intactos.
          </p>
        </>
      )}
      {pkg && !busy && (
        <>
          <div className="line spread wrap">
            <button
              className="textbtn"
              onClick={() => {
                load(undefined)
                warn('')
              }}
            >
              <ChevronLeft />
              Pacotes
            </button>
            <small>
              {pkg.format} · {num(pkg.cards)} cartões de origem · {num(pkg.media)} arquivos
            </small>
          </div>
          <h2>{base(path)}</h2>
          <section className="panel stack">
            <div className="line spread">
              <h3>Sub-baralhos</h3>
              <button
                className="textbtn"
                onClick={() =>
                  check(groups.every((g) => selected.includes(g.id)) ? [] : groups.map((g) => g.id))
                }
              >
                {groups.every((g) => selected.includes(g.id)) ? 'Desmarcar todos' : 'Marcar todos'}
              </button>
            </div>
            {groups.map((g) => (
              <label className="toggle" key={g.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(g.id)}
                  onChange={(e) =>
                    check(e.target.checked ? [...selected, g.id] : selected.filter((i) => i !== g.id))
                  }
                />
                <span className="grow">{g.name.replaceAll('::', ' › ')}</span>
                <small>{num(g.count)}</small>
              </label>
            ))}
            <label>
              Baralho de destino
              <input
                placeholder="Manter os nomes e sub-baralhos originais"
                value={deck}
                onChange={(e) => name(e.target.value)}
              />
            </label>
          </section>
          {models.map((m) => (
            <ModelEditor
              key={m.id}
              model={m}
              update={(map) =>
                load({ ...pkg, models: models.map((v) => (v === m ? { ...v, map } : v)) })
              }
            />
          ))}
          <div className="panel line spread anki-submit wrap">
            <div className="grow">
              <b>
                {num(total)} {total === 1 ? 'nota selecionada' : 'notas selecionadas'}
              </b>
              <small>
                Uma nota gera um cartão. Significados idênticos podem compartilhar exemplos. Notas já
                importadas são ignoradas.
              </small>
            </div>
            <button
              className="primary"
              disabled={!total || models.some((m) => m.map.mode !== 'skip' && m.map.term === null)}
              onClick={submit}
            >
              <FileUp />
              Importar seleção
            </button>
          </div>
        </>
      )}
      {busy && (
        <section className="panel stack" role="status">
          <b>{busy}</b>
          <progress max={total || 1} value={progress?.done} />
          {progress && (
            <small>
              {num(progress.done)} de {num(total)} notas · {num(progress.media)} arquivos
            </small>
          )}
          <small>Mantenha o Nagi aberto até concluir.</small>
        </section>
      )}
      {message && (
        <p className="panel" role="alert">
          {message}
        </p>
      )}
    </div>
  )
}
