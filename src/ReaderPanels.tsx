import { useState, type ReactNode } from 'react'
import {
  BookOpen,
  Captions,
  Check,
  ChevronRight,
  Headphones,
  MonitorPlay,
  MoveHorizontal,
  MoveVertical,
  Palette,
  Pause,
  Play,
  Scissors,
  Settings2,
  Type,
  X,
  AudioLines,
} from 'lucide-react'
import { LookPanel, type Look } from './Appearance'
import { ClipMargins } from './ClipSelection'
import { syncLabel } from './subtitleRange'
import './readerPanels.css'

type LookProps = { look: Look; patch: (p: Partial<Look>) => void; close: () => void }
function Sheet({
  title,
  icon,
  close,
  children,
  closeLabel,
  className,
}: {
  title: string
  icon: ReactNode
  close: () => void
  closeLabel: string
  className: string
  children: ReactNode
}) {
  return (
    <section className={className + ' panel reader-sheet'} aria-label={title}>
      <div className="look-title">
        <span className="sheet-symbol">{icon}</span>
        <b>{title}</b>
        <button type="button" className="icon" aria-label={closeLabel} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </section>
  )
}
function Switch({
  label,
  hint,
  active,
  change,
}: {
  label: string
  hint: string
  active: boolean
  change: (v: boolean) => void
}) {
  return (
    <button
      type="button"
      className="reader-setting"
      role="switch"
      aria-label={label}
      aria-checked={active}
      onClick={() => change(!active)}
    >
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      <i aria-hidden="true" />
    </button>
  )
}
export function BookOptions({
  look,
  patch,
  close,
  vertical,
  orient,
  furigana,
  ruby,
  focus,
  dim,
  margin,
  pad,
}: LookProps & {
  vertical: boolean
  orient: (v: boolean) => void
  furigana: boolean
  ruby: (v: boolean) => void
  focus: boolean
  dim: (v: boolean) => void
  margin: number
  pad: (v: number) => void
}) {
  const [type, setType] = useState(false)
  return (
    <Sheet
      className="reader-look"
      title="Aparência do leitor"
      icon={<BookOpen />}
      close={close}
      closeLabel="Fechar aparência"
    >
      <div className="sheet-tabs">
        <button aria-pressed={!type} onClick={() => setType(false)}>
          <BookOpen />
          Leitura
        </button>
        <button aria-pressed={type} onClick={() => setType(true)}>
          <Palette />
          Tema e fonte
        </button>
      </div>
      <div className="sheet-content" key={String(type)}>
        {type ? (
          <LookPanel target="book" preview={false} look={look} patch={patch} />
        ) : (
          <>
            <h4>Sentido do texto</h4>
            <div className="book-orientation">
              {[false, true].map((v) => (
                <button key={String(v)} aria-pressed={vertical === v} onClick={() => orient(v)}>
                  <span
                    aria-hidden="true"
                    lang="ja"
                    style={{ fontFamily: look.font, writingMode: v ? 'vertical-rl' : 'horizontal-tb' }}
                  >
                    春の風
                  </span>
                  <b>
                    {v ? <MoveVertical /> : <MoveHorizontal />}
                    {v ? 'Vertical' : 'Horizontal'}
                    {vertical === v && <Check />}
                  </b>
                </button>
              ))}
            </div>
            <label className="look-range">
              Margens <output>{margin}%</output>
              <input
                type="range"
                aria-label="Margens"
                min={1}
                max={22}
                value={margin}
                onChange={(e) => pad(e.target.valueAsNumber)}
              />
            </label>
            <div className="setting-pair">
              <Switch
                label="Furigana"
                hint="Mostrar as leituras incluídas no livro."
                active={furigana}
                change={ruby}
              />
              <Switch
                label="Foco na frase"
                hint="Atenuar o texto ao redor da frase atual."
                active={focus}
                change={dim}
              />
            </div>
            <small className="sheet-tip">
              <kbd>Shift</kbd> Consulte a palavra sob o cursor.
            </small>
          </>
        )}
      </div>
    </Sheet>
  )
}
const filters = [
  ['off', 'Original'],
  ['anime', 'Anime4K · 2×'],
  ['line', 'FSRCNNX · 2×'],
  ['sharp', 'Nitidez adaptativa'],
]
export function PlaybackOptions({
  look,
  patch,
  close,
  video,
  filter,
  setFilter,
  tracks,
  trackName,
  subtitleName,
  autoPause,
  changePause,
  delay,
  shift,
  margins,
  hear,
}: LookProps & {
  video: boolean
  filter?: string
  setFilter: (v: string) => void
  tracks: () => void
  trackName: string
  subtitleName: string
  autoPause: boolean
  changePause: (v: boolean) => void
  delay: number
  shift: (n: number) => void
  margins: Parameters<typeof ClipMargins>[0]
  hear?: () => void
}) {
  const [section, select] = useState('Geral')
  return (
    <Sheet
      className="options"
      title="Ajustes de reprodução"
      icon={<Settings2 />}
      close={close}
      closeLabel="Fechar ajustes"
    >
      <div className="sheet-tabs">
        {['Geral', 'Legendas', 'Recorte'].map((name, i) => (
          <button key={name} aria-pressed={section === name} onClick={() => select(name)}>
            {[video ? <MonitorPlay /> : <Headphones />, <Captions />, <Scissors />][i]}
            {name}
          </button>
        ))}
      </div>
      <div className="sheet-content" key={section}>
        {section === 'Geral' && (
          <>
            <button className="sheet-tracks" onClick={tracks}>
              <AudioLines />
              <span>
                <b>Áudio e legendas</b>
                <small>
                  {trackName} · {subtitleName==='Sem legendas'?subtitleName:'CC '+subtitleName}
                </small>
              </span>
              <ChevronRight />
            </button>
            {filter && (
              <>
                <h4>
                  Imagem <small>{filters.find(([id])=>id===filter)?.[1]} · mpv</small>
                </h4>
                <div className="sheet-filters" role="group" aria-label="Filtro do vídeo">
                  {filters.map(([id, name]) => (
                    <button key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}>
                      {name}
                      {filter === id && <Check />}
                    </button>
                  ))}
                </div>
                <small className="image-hint" role="status">{({
                  off:'Vídeo sem filtros de imagem.',
                  anime:'Amplia a imagem e realça os contornos da animação.',
                  line:'Amplia a imagem em 2× com reconstrução de detalhes.',
                  sharp:'Ajusta a nitidez sem ampliar a imagem.'
                } as Record<string,string>)[filter]}</small>
              </>
            )}
            <Switch
              label="Pausar no fim da fala"
              hint="Aguardar antes de seguir para a próxima fala."
              active={autoPause}
              change={changePause}
            />
          </>
        )}
        {section === 'Legendas' && (
          <>
            <div className="delay-setting">
              <label>
                Sincronia
                <input
                  aria-label="Atraso da legenda (s)"
                  type="number"
                  step=".1"
                  value={delay}
                  onChange={(e) => shift(+e.target.value)}
                />
              </label>
              <button title="Zerar atraso" onClick={() => shift(0)}>
                {delay ? syncLabel(delay) + ' · Zerar' : 'Sem atraso'}
              </button>
            </div>
            <h4>
              <Type />
              Texto da legenda
            </h4>
            <LookPanel target="captions" preview={false} look={look} patch={patch} />
          </>
        )}
        {section === 'Recorte' && (
          <>
            <h4>
              <Scissors />
              Margens de áudio
            </h4>
            <small>Inclua um pouco do áudio antes e depois da fala para preservar a pronúncia.</small>
            <ClipMargins {...margins} />
            <button className="sheet-action" onClick={hear} disabled={!hear}>
              <Play />
              Ouvir recorte
            </button>
            {!hear && <small>Selecione uma fala na transcrição para ouvir o recorte.</small>}
            <small className="sheet-tip">
              <kbd>T</kbd> Marque a primeira e a última fala na transcrição para juntá-las.
            </small>
          </>
        )}
      </div>
    </Sheet>
  )
}
