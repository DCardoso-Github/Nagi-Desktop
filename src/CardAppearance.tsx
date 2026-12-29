import {dictionaryText} from './glossary'
import { useState, useLayoutEffect, useRef, type ReactNode, type CSSProperties } from 'react'
import { Check, SlidersHorizontal, RotateCcw, X } from 'lucide-react'
import { visibleArticle } from './mining'
import { families } from './Appearance'

const palettes = [
  ['auto', 'Aplicativo', '#8b72f7'],
  ['snow', 'Neve', '#f4f6ff'],
  ['tea', 'Chá', '#c1e2ca'],
  ['paper', 'Papel', '#f0ddbb'],
  ['sakura', 'Sakura', '#ffccd9'],
  ['night', 'Noite', '#292643'],
  ['ocean', 'Oceano', '#123e50'],
  ['ink', 'Tinta', '#17191d'],
  ['fuji', 'Fuji', '#e7dcff'],
  ['sun', 'Yuzu', '#ffeaa2'],
  ['sky', 'Céu', '#bdeaff'],
  ['clay', 'Argila', '#f6c0a3'],
  ['plum', 'Ameixa', '#512545'],
  ['moss', 'Musgo', '#1c4537'],
  ['coal', 'Grafite', '#30353c'],
  ['indigo', 'Índigo', '#16285f'],
]
const initial = {
  palette: 'auto',
  font: families[0],
  word: 46,
  phrase: 25,
  gloss: 16,
  weight: 500,
  layout: 'lado',
  fit: 'auto',
  links: true,
  memo: true,
  blur: false,
  background: '',
  ink: '',
  pitch: true,
  reading: true,
  source: true,
  frequencies: false,
  translation: true,
  accent: '',
  emphasis: 'cor',
}
type Style = typeof initial
const colors: Record<string, string> = {
  snow: '#395cdb',
  tea: '#127054',
  paper: '#ae551b',
  sakura: '#bb3167',
  night: '#beabff',
  ocean: '#61dcca',
  ink: '#ffbe79',
  fuji: '#6e3aba',
  sun: '#895100',
  sky: '#006989',
  clay: '#993f22',
  plum: '#ffacd1',
  moss: '#a1e7a5',
  coal: '#f0cb84',
  indigo: '#8ed4ff',
}
const storageKey = 'nagi.flash.style.v1'
const where = (deck?: string) => storageKey + (deck ? ':' + deck : '')
function get(deck?: string): Style | null {
  try {
    const data = JSON.parse(localStorage.getItem(where(deck)) || 'null')
    if (!data || !families.includes(data.font) || !palettes.some(([k]) => k === data.palette))
      return null
    return { ...initial, ...data, fit: data.fit === 'cover' ? 'auto' : (data.fit ?? 'auto') }
  } catch {
    return null
  }
}
const fields = [
  ['word', 'Palavra', 30, 68],
  ['phrase', 'Frase', 18, 42],
  ['gloss', 'Definição', 13, 26],
] as const
const switches = [
  ['reading', 'Leitura'],
  ['pitch', 'Pitch accent'],
  ['frequencies', 'Frequência'],
  ['translation', 'Tradução'],
  ['source', 'Obra'],
  ['links', 'Atalhos de expressões'],
  ['memo', 'Nota pessoal'],
  ['blur', 'Desfocar imagens'],
] as const

export function CardFrame({ deck, children }: { deck: string; children: (v: Style) => ReactNode }) {
  const [section, selectSection] = useState(0)
  const [editing, toggle] = useState(false)
  const [profile, save] = useState(() => get(deck))
  const [base, change] = useState(() => get() || initial)
  const look = profile || base
  const preview = useRef<HTMLElement>(null)
  const [swatches, paint] = useState({ paper: '#ffffff', letters: '#1d1c32' })
  useLayoutEffect(() => {
    if (!editing || !preview.current) return
    const css = getComputedStyle(preview.current)
    const read = (name: string, fallback: string) => {
      const color = css.getPropertyValue(name).trim()
      return /^#[\da-f]{6}$/i.test(color) ? color : fallback
    }
    paint({ paper: read('--card-bg', '#ffffff'), letters: read('--card-fg', '#1d1c32') })
  }, [look, editing])
  const color =
    look.accent ||
    colors[look.palette] ||
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() ||
    '#7755ec'
  function set(p: Partial<Style>) {
    const next = { ...look, ...p }
    localStorage.setItem(where(profile ? deck : undefined), JSON.stringify(next))
    if (profile) save(next)
    else change(next)
  }
  function scope(on: boolean) {
    if (on) {
      localStorage.setItem(where(deck), JSON.stringify(base))
      save(base)
    } else {
      localStorage.removeItem(where(deck))
      save(null)
    }
  }
  const style = {
    '--term-size': look.word + 'px',
    '--sentence-size': look.phrase + 'px',
    '--def-size': look.gloss + 'px',
    '--jp-weight': look.weight,
    '--card-jp':
      Array.from(new Set([look.font, 'Noto Sans JP', 'Yu Gothic', 'Meiryo']))
        .map((f) => '"' + f + '"')
        .join(', ') + ', sans-serif',
    '--card-fit': look.fit === 'contain' ? 'contain' : 'cover',
    '--tone': color,
    ...(look.background ? { '--card-bg': look.background } : {}),
    ...(look.ink ? { '--card-fg': look.ink } : {}),
  } as CSSProperties
  return (
    <div className={'card-frame' + (editing ? ' customizing' : '')}>
      <section
        className="context-card"
        ref={preview}
        data-palette={look.palette}
        data-custom={!!(look.background || look.ink)}
        data-layout={look.layout}
        data-fit={look.fit}
        data-emphasis={look.emphasis}
        style={style}
      >
        <button
          type="button"
          className="paint-card"
          aria-label="Personalizar cartão"
          title="Personalizar cartão"
          aria-expanded={editing}
          onClick={() => toggle(!editing)}
        >
          <SlidersHorizontal />
        </button>
        {children(look)}
      </section>
      {editing && (
        <aside className="card-controls" aria-label="Aparência dos cartões">
          <div className="line spread">
            <b>Personalizar</b>
            <button
              className="icon"
              title="Concluir"
              aria-label="Concluir personalização"
              onClick={() => toggle(false)}
            >
              <X />
            </button>
          </div>
          {deck && (
            <label className="card-scope" title={deck}>
              <input type="checkbox" checked={!!profile} onChange={(e) => scope(e.target.checked)} />
              Só neste baralho
            </label>
          )}
          <nav aria-label="Personalizar aparência">
            {['Visual','Texto','Campos'].map((item,i)=>
              <button key={item} type="button" aria-pressed={section===i} onClick={()=>selectSection(i)}>{item}</button>)}
          </nav>
          <div className="look-options" hidden={section!==0}>
          <div className="palette-title">
            Tema <small>{palettes.find((p) => p[0] === look.palette)?.[1]}</small>
          </div>
          <div className="card-swatches">
            {palettes.map(([k, label, c]) => (
              <button
                key={k}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={look.palette === k}
                style={{
                  background: c,
                  color: ['auto', 'night', 'ocean', 'ink', 'plum', 'moss', 'coal', 'indigo'].includes(k)
                    ? 'white'
                    : '#222',
                }}
                onClick={() => set({ palette: k, accent: '', background: '', ink: '' })}
              >
                {look.palette === k && <Check />}
              </button>
            ))}
          </div>
          <label>
            Imagem
            <select value={look.layout} onChange={(e) => set({ layout: e.target.value })}>
              <option value="lado">Ao lado</option>
              <option value="topo">No topo</option>
              <option value="texto">Oculta</option>
            </select>
          </label>
          {look.layout !== 'texto' && (
            <label>
              Enquadramento
              <select value={look.fit} onChange={(e) => set({ fit: e.target.value })}>
                <option value="auto">Automático</option>
                <option value="fill">Preencher</option>
                <option value="contain">Inteira</option>
              </select>
            </label>
          )}
          </div>
          <div className="look-options" hidden={section!==1}>
          <label>
            Fonte
            <select value={look.font} onChange={(e) => set({ font: e.target.value })}>
              {families.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label>
            Peso
            <select value={look.weight} onChange={(e) => set({ weight: +e.target.value })}>
              {[400, 500, 600, 700].map((v, i) => (
                <option value={v} key={v}>
                  {['Regular', 'Médio', 'Seminegrito', 'Negrito'][i]}
                </option>
              ))}
            </select>
          </label>
          {fields.map(([key, title, min, max]) => (
            <label key={key} className="card-range">
              {title}
              <span>{look[key]} px</span>
              <input
                aria-label={'Tamanho · ' + title}
                type="range"
                min={min}
                max={max}
                value={look[key]}
                onChange={(e) => set({ [key]: +e.target.value })}
              />
            </label>
          ))}
          <label>
            Destaque
            <select value={look.emphasis} onChange={(e) => set({ emphasis: e.target.value })}>
              <option value="cor">Cor</option>
              <option value="marca">Marcador</option>
              <option value="linha">Sublinhado</option>
            </select>
          </label>
          <label>
            Cor de destaque
            <input type="color" value={color} onChange={(e) => set({ accent: e.target.value })} />
          </label>
          <div className="card-colors">
            <label>
              Fundo
              <input
                type="color"
                value={swatches.paper}
                onChange={(e) => set({ background: e.target.value })}
              />
            </label>
            <label>
              Texto
              <input
                type="color"
                value={swatches.letters}
                onChange={(e) => set({ ink: e.target.value })}
              />
            </label>
          </div>
          </div>
          <div className="look-options" hidden={section!==2}>
          {switches.map(([k, title]) => (
            <label key={k}>
              {title}
              <input
                type="checkbox"
                checked={look[k]}
                onChange={(e) => set({ [k]: e.target.checked })}
              />
            </label>
          ))}
          </div>
          <button className="textbtn" onClick={() => set(profile ? base : initial)}>
            <RotateCcw />
            Restaurar padrão
          </button>
        </aside>
      )}
    </div>
  )
}
// Parse only the visible copy. Editing, matching and exporting retain the source.
const circled = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟㊱㊲㊳㊴㊵㊶㊷㊸㊹㊺㊻㊼㊽㊾㊿'
function marker(line: string) {
  const enclosed = circled.indexOf(line[0])
  if (enclosed !== -1) return { n: String(enclosed + 1), len: 1 }
  const other = '❶❷❸❹❺❻❼❽❾❿'.indexOf(line[0])
  if (other !== -1) return { n: String(other + 1), len: 1 }
  const kanji = '㊀㊁㊂㊃㊄㊅㊆㊇㊈㊉'.indexOf(line[0])
  if (kanji !== -1) return { n: String(kanji + 1), len: 1 }
  const m = line.match(
    /^(?:([0-9０-９]{1,2})(?:\uFE0F?\u20E3|[.．)）](?![0-9０-９]))|[（(]([0-9０-９]{1,2})[)）]|🔟)/u,
  )
  if (m) return { n: (m[1] || m[2] || '10').normalize('NFKC'), len: m[0].length }
}

export function glossRows(value: string) {
  return visibleArticle(dictionaryText(value) || value)
    .split(/\r\n?|\n|(?<=[。！？）」])\s*(?=[①-⑳❶-❿])/u)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const first = marker(line)
      let body = first ? line.slice(first.len).trimStart() : line
      const repeat = marker(body)
      if (repeat && first?.n === repeat.n) body = body.slice(repeat.len).trimStart()
      const tag = body.match(/^(［[^］]{1,14}］|\[[^\]]{1,14}\])\s*(.+)$/u)
      return { n: first?.n, tag: tag?.[1], body: tag?.[2] || body }
    })
}

export function glossPreview(value: string) {
  const rows = glossRows(value)
  const titles = rows
    .filter((r) => r.n)
    .map((r) => r.body.split(/(?<=。)(?=[「『→⇔])/u)[0])
    .filter(Boolean)
  return (
    (titles.length
      ? titles.join(' · ')
      : rows
          .filter((r, i) => i !== 0 || rows.length < 2 || !r.body.includes('【'))
          .map((r) => r.body)
          .join(' ')) || value
  )
}

function textParts(text: string, sense: boolean) {
  // Separate trailing examples and cross-references, keeping quotations that
  // are part of a grammatical explanation in the explanation itself.
  const split = sense ? text.search(/(?<=[。！？])(?=[「『→⇔⇒])/u) : -1
  const main = split < 0 ? text : text.slice(0, split)
  const tail = split < 0 ? '' : text.slice(split)
  const extra = tail.match(/^((?:「[^」]+」|『[^』]+』)+)(.*)$/u)
  return (
    <>
      {main}
      {extra && <span className="sense-quote">{extra[1]}</span>}
      {(extra ? extra[2] : tail) && <span className="sense-reference">{extra ? extra[2] : tail}</span>}
    </>
  )
}
export function GlossText({ value }: { value: string }) {
  const rows = glossRows(value)
  return (
    <div className="gloss-text" lang="ja">
      {rows.map(({ n, tag, body }, i) => {
        const standalone = !tag && body.match(/^[［\[]([^\]］]{1,16})[\]］]$/u)
        const badge=tag?.slice(1,-1) || (standalone?standalone[1]:'')
        const style = n
          ? 'sense'
          : i === 0 && rows.length > 1 && body.includes('【')
              ? 'head'
              : /^[→⇔⇒↔☞]/u.test(body)
                ? 'reference'
                : /^(?:「.+」|『.+』)$/u.test(body)
                  ? 'example'
                  : 'body'
        return (
          <div className={'gloss-' + style} key={i}>
            {n && <span className="sense-n">{n}</span>}
            <span>
              {badge && <em>{badge}</em>}
              {!standalone && textParts(body, !!n || !!badge || style==='body')}
            </span>
          </div>
        )
      })}
    </div>
  )
}
