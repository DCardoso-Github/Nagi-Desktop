import { useState } from 'react'
import { SlidersHorizontal, BookOpen, Image as ImageIcon, RotateCcw, X, Check } from 'lucide-react'
import './design/mangaView.css'

export const defaults = {
  rtl: true,
  fit: 'page',
  spread: false,
  upscale: false,
  contrast: 100,
  brightness: 100,
  paper: 'black',
  method: 'line',
  sharpness: 55,
  gray: false,
  invert: false,
  gap: 0,
  hide: true,
  tap: true,
  rememberZoom: false,
}
type Config = typeof defaults
type Props = { config: Config; pdf: boolean; change: (opts: Partial<Config>) => void; close: () => void }
export function MangaPreferences({ config: c, pdf, change, close }: Props) {
  const [image, tab] = useState(false)
  function toggle(
    key: 'rtl' | 'spread' | 'gray' | 'invert' | 'tap' | 'hide' | 'rememberZoom',
    label: string,
  ) {
    return (
      <button
        className="mr-toggle"
        role="switch"
        aria-checked={c[key]}
        onClick={() => change({ [key]: !c[key] })}
      >
        {label}
        <span />
      </button>
    )
  }
  function choices(title: string, value: string, options: string[][], set: (s: string) => void) {
    return (
      <div className="mr-group" role="group" aria-label={title}>
        <b>{title}</b>
        <div>
          {options.map(([id, text]) => (
            <button key={id} aria-pressed={id === value} onClick={() => set(id)}>
              {text}
            </button>
          ))}
        </div>
      </div>
    )
  }
  function slider(
    key: 'gap' | 'contrast' | 'brightness' | 'sharpness',
    label: string,
    min: number,
    max: number,
  ) {
    return (
      <label className="mr-slider">
        {label}
        <output>
          {c[key]}
          {key === 'gap' ? ' px' : '%'}
        </output>
        <input
          type="range"
          aria-label={label}
          value={c[key]}
          min={min}
          max={max}
          onChange={(e) => change({ [key]: +e.target.value })}
        />
      </label>
    )
  }
  return (
    <aside aria-label="Leitura de mangá" className="mr-menu">
      <header>
        <SlidersHorizontal />
        Leitura de mangá
        <button aria-label="Fechar ajustes" onClick={close}>
          <X />
        </button>
      </header>
      <nav>
        <button aria-pressed={!image} onClick={() => tab(false)}>
          <BookOpen /> Leitura
        </button>
        <button aria-pressed={image} onClick={() => tab(true)}>
          <ImageIcon /> Imagem
        </button>
      </nav>
      <div className="mr-body" key={String(image)}>
        {!image ? (
          <>
            {choices(
              'Sentido',
              c.rtl ? 'r' : 'l',
              [
                ['r', 'Direita → esquerda'],
                ['l', 'Esquerda → direita'],
              ],
              (v) => change({ rtl: v === 'r' }),
            )}
            {choices(
              'Ajuste da página',
              c.fit,
              [
                ['page', 'Inteira'],
                ['width', 'Largura'],
                ['height', 'Altura'],
              ],
              (fit) => change({ fit }),
            )}
            {!pdf && toggle('spread', 'Página dupla')}
            {!pdf && c.spread && slider('gap', 'Espaço entre páginas', 0, 40)}
            {toggle('rememberZoom', 'Manter zoom ao virar')}
            {toggle('tap', 'Virar ao tocar nas laterais')}
            {toggle('hide', 'Ocultar controles após 2 segundos')}
            <small>
              Use as setas para virar as páginas. Sobre um balão, pressione Shift para consultar o
              dicionário.
            </small>
          </>
        ) : (
          <>
            <div className="mr-papers" role="group" aria-label="Fundo">
              {['black', 'gray', 'cream', 'white'].map((paper, i) => (
                <button key={paper} aria-pressed={c.paper === paper} onClick={() => change({ paper })}>
                  <span style={{ background: ['#10121b', '#595b64', '#eee7d7', '#fff'][i] }}>
                    {paper === c.paper && <Check />}
                  </span>
                  {['Preto', 'Cinza', 'Papel', 'Branco'][i]}
                </button>
              ))}
            </div>
            {pdf ? (
              <small>
                A ampliação de imagem se aplica aos volumes de imagens. Use o zoom para PDFs.
              </small>
            ) : (
              choices(
                'Ampliação local',
                c.upscale ? c.method : 'none',
                [
                  ['none', 'Original'],
                  ['soft', 'Suave 2×'],
                  ['line', 'Traços 2×'],
                ],
                (v) => change({ upscale: v !== 'none', method: v === 'none' ? c.method : v }),
              )
            )}
            {!pdf && c.upscale && slider('sharpness', 'Nitidez', 0, 100)}
            {slider('contrast', 'Contraste', 65, 165)}
            {slider('brightness', 'Brilho', 50, 150)}
            {toggle('gray', 'Escala de cinza')}
            {toggle('invert', 'Inverter cores')}
          </>
        )}
      </div>
      <footer>
        <button onClick={() => change(defaults)}>
          <RotateCcw />
          Restaurar padrão
        </button>
        <button onClick={close}>Concluir</button>
      </footer>
    </aside>
  )
}
