import { useState, type CSSProperties } from 'react'
import { Check, RotateCcw, Type } from 'lucide-react'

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
export function readLook(t: Target): Look {
  const fallback = defaults[t]
  try {
    const stored = JSON.parse(localStorage.getItem(name(t)) || 'null')
    if (!stored || !families.includes(stored.font) || !Object.hasOwn(colors, stored.theme))
      return fallback
    return { ...fallback, ...stored }
  } catch {
    return fallback
  }
}
export function useLook(t: Target) {
  const [look, set] = useState(() => readLook(t))
  function patch(p: Partial<Look>) {
    const next = { ...look, ...p }
    localStorage.setItem(name(t), JSON.stringify(next))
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
function Defaults({ target }: { target: Target }) {
  const [look, patch] = useLook(target)
  return <LookPanel target={target} look={look} patch={patch} />
}
export function AppearanceSettings() {
  const [tab, open] = useState<Target>('dictionary')
  return (
    <section className="panel look-settings">
      <h2>
        <Type /> Aparência do japonês
      </h2>
      <div className="look-tabs">
        {(['dictionary', 'book', 'captions'] as const).map((v, i) => (
          <button key={v} aria-pressed={tab === v} onClick={() => open(v)}>
            {['Dicionário', 'Livros', 'Legendas'][i]}
          </button>
        ))}
      </div>
      <Defaults key={tab} target={tab} />
      {tab === 'book' && <small>Livros já abertos mantêm o tamanho salvo em cada obra.</small>}
    </section>
  )
}
