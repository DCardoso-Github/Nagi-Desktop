import { storyIndex } from './franchises.js'

// Build the hierarchy before filtering. An individual result can be resumed
// without changing the part offered by the other formats of its franchise.
export function catalogGrid(works, sessions, settings = []) {
  const index = storyIndex(works, settings),
    stamps = new Map(),
    families = new Map(),
    byId = new Map()
  for (const s of sessions)
    if (!s.manual || s.seconds > 0)
      stamps.set(s.work, Math.max(stamps.get(s.work) || 0, Number(s.stamp) || 0))
  const rank = (p) => stamps.get(p.work.id) || 0
  function preferred(parts) {
    const available = parts.filter((p) => p.work.path && !p.work.remote && p.work.fileOnline !== 0)
    const pool = available.length ? available : parts
    const last = pool.reduce((a, b) => (rank(b) > rank(a) ? b : a))
    if (rank(last)) return last
    const started = pool.filter(
      (p) => p.work.status === 'Em andamento' && (p.work.position || p.work.progress),
    )
    if (started.length) return started.sort((a, b) => b.work.changed - a.work.changed)[0]
    const ordered = [...pool].sort((a, b) => (a.season || 1) - (b.season || 1) || a.number - b.number)
    return ordered.find((p) => p.work.status !== 'Concluída') || ordered[0]
  }
  for (const story of new Set(index.values())) {
    const key = story.family
    if (!families.has(key))
      families.set(key, {
        id: story.items[0].id,
        title: story.title,
        units: new Map(),
        formats: new Set(),
      })
    const family = families.get(key)
    const format = story.format
    const film = format === 'Filmes',
      video = story.axis === 'episode' && !film
    const book = story.axis === 'volume'
    for (const part of story.parts) {
      const w = part.work
      if (w.linkedBook && w.linkedBook !== w.id && index.has(w.linkedBook)) continue
      const season = part.season || 1
      const unitKey = JSON.stringify([story.key, film || book ? w.id : video ? season : 0])
      if (!family.units.has(unitKey)) {
        const label = film
          ? 'Filme'
          : video
            ? 'Temporada ' + season
            : book && part.number
              ? 'Volume ' + part.number
              : story.axis === 'chapter' && w.kind === 'Mangá'
                ? 'Capítulos'
                : format
        const title = film ? w.title : book ? part.title || w.title : w.adaptationTitle || story.title
        family.units.set(unitKey, {
          parts: [],
          label,
          title,
          format,
          order: video ? season : book ? part.number : 0,
        })
      }
      const unit = family.units.get(unitKey)
      unit.parts.push(part)
      family.formats.add(format)
      byId.set(w.id, { family, unit, part, story })
    }
  }
  const get = (id) => byId.get(id) || byId.get(index.get(id)?.items.find((w) => w.id === id)?.linkedBook)
  const units = (family, format = '') =>
    Array.from(family.units.values())
      .filter((u) => !format || u.format === format)
      .sort((a, b) => priority(a.format) - priority(b.format) || a.order - b.order)
  function entry(group, parts, title, badge, format, drill) {
    const part = preferred(parts)
    const w = part.work
    const ids = parts.flatMap((p) => [p.work.id, ...(p.work.linkedAudio ? [p.work.linkedAudio] : [])])
    return {
      work: w,
      ids,
      title: title || w.title,
      badge,
      format,
      drill,
      stamp: rank(part),
      origin: 'cover-' + group.id + '-' + (drill ? 'all' : parts[0].work.id),
      cover: w.cover || w.autoCover ? w : parts.find((p) => p.work.cover || p.work.autoCover)?.work || w,
      place: partLabel(get(w.id)),
    }
  }
  function collection(filtered, combine = true) {
    const groups = new Map()
    for (const w of filtered) {
      const meta = get(w.id)
      if (!meta) continue
      const { family, part, unit } = meta
      const key = combine ? family : unit
      if (!groups.has(key)) groups.set(key, { family, parts: new Set(), units: new Set() })
      const g = groups.get(key)
      g.parts.add(part)
      g.units.add(unit)
    }
    return Array.from(groups.values(), ({ family, parts, units: matches }) => {
      const group = Array.from(parts)
      const unit = matches.values().next().value
      const drill = combine && family.units.size > 1
      const labels = new Set(Array.from(matches, (u) => u.format))
      const badge = drill
        ? labels.size > 1
          ? 'Franquia'
          : unit.format === 'Filmes'
            ? matches.size + ' filmes'
            : unit.format === 'Novel' || unit.format === 'Mangá'
              ? matches.size + ' volumes'
              : matches.size + ' temporadas'
        : group.length > 1
          ? group.length +
            (unit.parts[0].work.kind === 'Escuta' || unit.label === 'Capítulos'
              ? ' capítulos'
              : ' episódios')
          : unit.format === 'Filmes'
            ? 'Filme'
            : unit.format
      const title = drill
        ? family.title
        : unit.format === 'Filmes' || !combine
          ? unit.title
          : group.length === 1 && unit.label === 'Capítulos'
            ? group[0].work.title
            : family.title
      return entry(
        family,
        group,
        title,
        drill && matches.size === 1 ? unit.label : badge,
        [...labels].join(' · '),
        drill,
      )
    })
  }
  function editions(id, format = '') {
    const family = get(id)?.family || families.get('franchise:' + id)
    if (!family) return []
    return units(family, format).map((u) => entry(family, u.parts, u.title, u.label, u.format, false))
  }
  return { get, collection, editions }
}
function priority(f) {
  return { Anime: 0, Vídeo: 0, Filmes: 1, Novel: 2, Mangá: 3, Escuta: 4 }[f] ?? 5
}

export function partLabel(meta) {
  if (!meta) return ''
  const { story, part } = meta
  if (story.format === 'Filmes') return 'Filme'
  return [
    part.season ? 'T' + part.season : '',
    part.number
      ? (story.axis === 'episode' ? 'Ep. ' : story.axis === 'volume' ? 'Vol. ' : 'Cap. ') + part.number
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function rangeFor(length, page, capacity) {
  const pages = Math.max(1, Math.ceil(length / capacity))
  const current = Math.max(0, Math.min(Math.trunc(page) || 0, pages - 1))
  return {
    page: current,
    pages,
    start: current * capacity,
    end: Math.min(length, (current + 1) * capacity),
  }
}
export function layoutFor(width, height, compact = false) {
  const landscape = height < 520 && width >= 540
  const columns =
    width < 540
      ? 2
      : width < 750
        ? 3
        : width < 950
          ? 4
          : width < 1190
            ? 5
            : width < 1480
              ? 6
              : width < 1820
                ? 7
                : 8
  // Two rows of 2:3 jackets plus the header, captions, gutters and paging.
  // Keep the phone's two-row touch layout even when it needs a short scroll.
  const jacket = Math.min(256, width * 0.92 / columns - Math.max(12, width * 0.012))
  const rows = height >= (compact ? 720 : 454 + 3 * jacket) ? 2 : 1
  return { columns, rows, capacity: columns * rows, landscape }
}
export function pager(root, range, go) {
  root.replaceChildren()
  if (range.pages <= 1) return
  const button = (label, text, disabled, action) => {
    const el = document.createElement('button')
    el.type = 'button'
    el.ariaLabel = label
    el.setAttribute('aria-label', label)
    el.textContent = text
    el.disabled = disabled
    el.onclick = action
    return el
  }
  const select = document.createElement('select')
  select.setAttribute('aria-label', 'Ir para a página')
  for (let i = 0; i < range.pages; i++) select.add(new Option(i + 1 + ' / ' + range.pages, '' + i))
  select.value = String(range.page)
  select.onchange = () => go(+select.value)
  root.append(
    button('Página anterior', '‹', !range.page, () => go(range.page - 1)),
    select,
    button('Próxima página', '›', range.page + 1 === range.pages, () => go(range.page + 1)),
  )
}
export function progressOf(w) {
  const time = ['Vídeo', 'Escuta'].includes(w.kind)
  const total = time ? w.playback?.duration : w.units
  return w.status === 'Concluída'
    ? 100
    : total > 0
      ? Math.min(100, (100 * Math.max(0, (w.position || 0) + (time ? 0 : 1))) / total)
      : 0
}
