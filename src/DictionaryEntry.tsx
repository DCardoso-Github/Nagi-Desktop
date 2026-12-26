import { useCallback, useMemo, useState, useRef, useEffect } from 'react'
import { ChevronDown, Maximize2, Minimize2 } from 'lucide-react'
import { call, type Entry } from './core'
import { dictionaryFlow, type Form } from './senseNavigation'

export function useEntry(entries: Entry[], initialRef = '') {
  const flow = useMemo(() => dictionaryFlow(entries), [entries])
  const [ref, setRef] = useState(initialRef)
  const current = flow.items.find((e) => e.ref === ref) ?? flow.items[0]
  const groupIndex = flow.groups.findIndex((g) => g.source.items.includes(current))
  const group = flow.groups[groupIndex]
  return {
    ...flow,
    ...group,
    groupIndex,
    current,
    pick: useCallback((e: Entry) => setRef(e.ref), []),
    reset: () => setRef(''),
  }
}

export function ReadingPicker({
  forms,
  change,
  disabled,
}: {
  forms: Form[]
  change: (key: string) => void
  disabled?: boolean
}) {
  if (forms.length <= 1) return null
  const groups = new Map<string, Form[]>()
  for (const f of forms) {
    const label = f.surface || f.term
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(f)
  }
  const option = (f: Form) => (
    <option key={f.key} value={f.key}>
      {f.term}
      {f.kind !== 'kanji' && f.reading && f.reading !== f.term ? ' ・ ' + f.reading : ''}
      {f.kind === 'kanji' ? ' · Kanji' : f.kind === 'grammar' ? ' · Gramática' : ''}　(
      {f.sources.length} {f.sources.length === 1 ? 'fonte' : 'fontes'})
    </option>
  )
  return (
    <label className="readingpick" title="Ir para uma grafia ou leitura nesta lista">
      <span>{forms.length} formas</span>
      <ChevronDown />
      <select
        aria-label="Ir para grafia e leitura"
        value=""
        disabled={disabled}
        onChange={(e) => {
          change(e.target.value)
          e.currentTarget.blur()
        }}
      >
        <option value="" disabled>
          Ir para…
        </option>
        {groups.size === 1
          ? forms.map(option)
          : Array.from(groups, ([surface, rows]) => (
              <optgroup key={surface} label={surface}>
                {rows.map(option)}
              </optgroup>
            ))}
      </select>
    </label>
  )
}
type ImageInfo = NonNullable<Entry['images']>[number]
export function Figure({ info, term, select }: { info: ImageInfo; term: string; select?: () => void }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [url, setUrl] = useState(''),
    [zoom, open] = useState(false)
  useEffect(() => {
    let current = true
    const io = new IntersectionObserver(
      ([node]) => {
        if (!node.isIntersecting) return
        io.disconnect()
        call<string>('dictionaryImage', { id: info.id })
          .then((src) => {
            if (current) setUrl(src)
          })
          .catch(() => {
            if (current) setUrl('error')
          })
      },
      { rootMargin: '180px' },
    )
    io.observe(anchor.current!)
    return () => {
      current = false
      io.disconnect()
    }
  }, [info.id])
  const title = info.caption || 'Ilustração de ' + term
  return (
    <button
      ref={anchor}
      type="button"
      className={'lexfigure' + (zoom ? ' zoom' : '') + (info.icon ? ' glyph' : '')}
      title={title}
      aria-label={(zoom ? 'Reduzir ' : 'Ampliar ') + title}
      aria-expanded={zoom}
      disabled={!url || url === 'error'}
      onClick={() => {
        select?.()
        open(!zoom)
        requestAnimationFrame(() => anchor.current?.scrollIntoView({ block: 'nearest' }))
      }}
    >
      {url === 'error' ? (
        <small>Imagem indisponível</small>
      ) : url ? (
        <>
          <img src={url} alt={title} onError={() => setUrl('error')} />
          {zoom ? <Minimize2 /> : <Maximize2 />}
        </>
      ) : null}
    </button>
  )
}
export function Illustrations({ item, select }: { item: Entry; select?: () => void }) {
  if (!item.images?.length) return null
  return (
    <div className="lexfigures">
      {item.images.map((info) => (
        <Figure key={info.id} info={info} term={item.term} select={select} />
      ))}
    </div>
  )
}
export function VoicePicker({
  audio,
  disabled,
}: {
  audio: ReturnType<typeof import('./usePronunciation').usePronunciation>
  disabled?: boolean
}) {
  if (!audio.options.length) return null
  return (
    <label className="pronchoice" title={audio.label}>
      <span>{audio.source}</span>
      <ChevronDown />
      <select
        aria-label="Gravação da palavra"
        value={audio.id}
        disabled={disabled}
        onChange={(e) => {
          audio.set(e.target.value)
          e.currentTarget.blur()
        }}
      >
        <option value="">Automático · {audio.fallback}</option>
        {audio.options.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </select>
    </label>
  )
}
