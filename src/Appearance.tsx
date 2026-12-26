import { useEffect, useState, type CSSProperties } from 'react'
import { BookOpen, BookOpenText, Captions, Check, Palette, RotateCcw, Type, Undo2 } from 'lucide-react'
import { Picker } from './design/Picker'
import { Scale, Segments } from './design/Controls'
import { ReadingPreview } from './design/ReadingPreview'

type Target = 'dictionary' | 'book' | 'captions'
export const families = [
  'Noto Sans JP',
  'Noto Serif JP',
  'Yu Gothic',
  'Yu Mincho',
  'Meiryo',
  'BIZ UDGothic',
  'BIZ UDMincho',
]
const colors = {
  auto: 'Aplicativo',
  day: 'Claro',
  paper: 'Papel',
  night: 'Noite',
  black: 'Preto',
  forest: 'Floresta',
}
export type Look = {
  font: string
  size: number
  weight: number
  spacing: number
  theme: keyof typeof colors
  backdrop: boolean
  lift: number
}
const defaults: Record<Target, Look> = {
  dictionary: {
    font: families[0],
    size: 18,
    weight: 400,
    spacing: 1.75,
    theme: 'auto',
    backdrop: false,
    lift: 0,
  },
  book: {
    font: families[1],
    size: 26,
    weight: 400,
    spacing: 1.95,
    theme: 'auto',
    backdrop: false,
    lift: 0,
  },
  captions: {
    font: families[0],
    size: 36,
    weight: 600,
    spacing: 1.45,
    theme: 'black',
    backdrop: false,
    lift: 0,
  },
}
const name = (t: Target) => 'nagi.appearance.' + t
export function readLook(t: Target,scope=""): Look {
  const fallback = defaults[t]
  try {
    const stored = JSON.parse(localStorage.getItem(name(t)+scope) || localStorage.getItem(name(t)) || 'null')
    if (!stored || !families.includes(stored.font) || !Object.hasOwn(colors, stored.theme))
      return fallback
    return { ...fallback, ...stored }
  } catch {
    return fallback
  }
}
export function useLook(t: Target,scope="") {
  const [look, set] = useState(() => readLook(t,scope))
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === name(t)+scope || event.key === name(t) || event.key === null) set(readLook(t,scope))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [t,scope])
  function patch(p: Partial<Look>) {
    const next = { ...look, ...p }
    localStorage.setItem(name(t)+scope, JSON.stringify(next))
    set(next)
  }
  return [look, patch] as const
}
export function styleLook(v: Look): CSSProperties {
  const family = '"' + v.font + '", "Noto Sans JP", "Yu Gothic", Meiryo, sans-serif'
  return {
    '--jp': family,
    '--readingfont': family,
    '--jp-size': v.size + 'px',
    '--jp-weight': v.weight,
    '--jp-line': v.spacing,
    '--jp-lift': v.lift + 'vh',
  } as CSSProperties
}
export function LookPanel({
  target,
  look,
  patch,
  preview = true,
}: {
  target: Target
  look: Look
  patch: (p: Partial<Look>) => void
  preview?: boolean
}) {
  const sub = target === 'captions',
    book = target === 'book'
  return (
    <div className="look-controls">
      {preview && (
        <div className="look-example" style={styleLook(look)} data-palette={look.theme} lang="ja">
          <ruby>
            桜<rt>さくら</rt>
          </ruby>
          の花が咲き始めた。
        </div>
      )}
      {!sub && (
        <div className="look-colors" role="group" aria-label="Tema">
          {Object.entries(colors).map(([id, label]) => (
            <button
              type="button"
              aria-label={label}
              aria-pressed={look.theme === id}
              key={id}
              onClick={() => patch({ theme: id as Look['theme'] })}
            >
              <span data-palette={id}>{look.theme === id ? <Check /> : 'あ'}</span>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="look-fonts">
        <label>
          Fonte
          <select value={look.font} onChange={(e) => patch({ font: e.target.value })}>
            {families.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label>
          Estilo
          <select value={look.weight} onChange={(e) => patch({ weight: +e.target.value })}>
            {['Leve', 'Regular', 'Médio', 'Seminegrito', 'Negrito'].map((s, i) => (
              <option key={s} value={300 + i * 100}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="look-range">
        Tamanho <output>{look.size} px</output>
        <input
          type="range"
          aria-label="Tamanho da fonte"
          min={sub ? 18 : book ? 16 : 13}
          max={sub ? 62 : book ? 44 : 30}
          value={look.size}
          onChange={(e) => patch({ size: +e.target.value })}
        />
      </label>
      <label className="look-range">
        Entrelinhas <output>{look.spacing.toLocaleString('pt-BR')}×</output>
        <input
          type="range"
          aria-label="Entrelinhas"
          min={1.25}
          max={2.5}
          step={0.05}
          value={look.spacing}
          onChange={(e) => patch({ spacing: +e.target.value })}
        />
      </label>
      {sub && (
        <>
          <label className="look-range">
            Elevação <output>{look.lift}%</output>
            <input
              type="range"
              aria-label="Elevação"
              min={0}
              max={48}
              step={1}
              value={look.lift}
              onChange={(e) => patch({ lift: +e.target.value })}
            />
          </label>
          <label className="line">
            <input
              type="checkbox"
              checked={look.backdrop}
              onChange={(e) => patch({ backdrop: e.target.checked })}
            />{' '}
            Fundo na legenda
          </label>
        </>
      )}
      <button className="look-reset" onClick={() => patch(defaults[target])}>
        <RotateCcw />
        Restaurar padrão
      </button>
    </div>
  )
}

const scopes = [
  { value: 'dictionary', label: 'Dicionário', icon: <BookOpenText/> },
  { value: 'book', label: 'Livros', icon: <BookOpen/> },
  { value: 'captions', label: 'Legendas', icon: <Captions/> },
] as const
const weights = ['Leve', 'Regular', 'Médio', 'Seminegrito', 'Negrito']
  .map((label,i) => ({ label, value: 300 + i * 100 }))
const fonts = families.map(label => ({
  label, value: label, sample: <small aria-hidden lang="ja" style={{ fontFamily: '"' + label + '", sans-serif' }}>あア永</small>,
}))

function Typography({ target }: { target: Target }) {
  const [v, patch] = useLook(target)
  const [previous, remember] = useState<Look>()
  const sub = target === 'captions'
  const book = target === 'book'
  function apply(part: Partial<Look>) {
    remember(undefined)
    patch(part)
  }
  return <>
    <ReadingPreview look={v} captions={sub} style={styleLook(v)}>
      {sub ? '春が来たね。' : <>
        <ruby>桜<rt>さくら</rt></ruby>の花が咲き始めた。
        {book && <><br/>風に乗って、花びらが舞う。</>}
      </>}
    </ReadingPreview>
    <div className="n-cards">
      <section className="n-options">
        <h3><Type/>Tipografia</h3>
        <div className="n-fonts">
          <Picker label="Fonte" value={v.font} items={fonts} onChoose={font => apply({font})}/>
          <Picker label="Estilo" value={v.weight} items={weights} onChoose={weight => apply({weight})}/>
        </div>
        <Scale label="Tamanho" min={sub ? 18 : book ? 16 : 13} max={sub ? 62 : book ? 44 : 30}
          value={v.size} change={size => apply({size})} unit=" px"/>
        <Scale label="Entrelinhas" min={1.25} max={2.5} step={0.05}
          value={v.spacing} change={spacing => apply({spacing})} unit="×"/>
      </section>
      {sub ? <section className="n-options">
        <h3><Captions/>Posição e contraste</h3>
        <Scale label="Elevação" min={0} max={48} value={v.lift} change={lift => apply({lift})} unit="%"/>
        <button className="n-toggle" role="switch" aria-checked={v.backdrop} onClick={() => apply({backdrop: !v.backdrop})}>
          Fundo na legenda<i/>
        </button>
      </section> : <section className="n-options">
        <h3><Palette/>Tema de leitura</h3>
        <div className="n-themes" role="group" aria-label="Tema de leitura">
          {(Object.keys(colors) as Look['theme'][]).map(theme => (
            <button key={theme} aria-pressed={v.theme === theme} aria-label={colors[theme]}
              onClick={() => apply({theme})}>
              <span data-palette={theme} lang="ja" style={styleLook(v)}>
                あ{theme === v.theme && <Check/>}
              </span>
              {colors[theme]}
            </button>
          ))}
        </div>
      </section>}
    </div>
    <div className="n-bottom">
      <small>{book ? 'Livros abertos mantêm o tamanho salvo por obra.' : 'Alterações salvas automaticamente neste dispositivo.'}</small>
      {previous
        ? <button onClick={() => apply(previous)}><Undo2/>Desfazer restauração</button>
        : <button onClick={() => { remember(v); patch(defaults[target]) }}><RotateCcw/>Restaurar padrão</button>}
    </div>
  </>
}

export function AppearanceSettings() {
  const [tab, open] = useState<Target>('dictionary')
  return <section className="n-appearance">
    <div className="n-top">
      <h2>Aparência do japonês</h2>
      <Segments<Target> label="Aplicar em" options={scopes} value={tab} onChange={open}/>
    </div>
    <Typography key={tab} target={tab}/>
  </section>
}
