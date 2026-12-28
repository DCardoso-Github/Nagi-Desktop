// Public identifiers are always typed. A title alone never joins two editions.
export const sources = {
  anilist: 'AniList',
  'mal-anime': 'MyAnimeList · Anime',
  'mal-manga': 'MyAnimeList · Mangá',
  tvmaze: 'TVmaze',
  'tmdb-tv': 'TMDB · Série',
  'tmdb-movie': 'TMDB · Filme',
  isbn: 'openBD · ISBN',
}
export const fields = {
  title: 'Título original',
  alt: 'Outro título',
  format: 'Formato',
  year: 'Ano',
  status: 'Situação',
  start: 'Estreia / edição',
  end: 'Término',
  country: 'País',
  language: 'Idioma',
  duration: 'Duração',
  total: 'Total de partes',
  volumes: 'Volumes',
  chapters: 'Capítulos',
  pages: 'Páginas',
  score: 'Nota pública',
  genres: 'Gêneros',
  themes: 'Temas',
  synopsis: 'Sinopse',
  studio: 'Estúdio',
  producers: 'Produção',
  author: 'Autoria',
  illustrator: 'Ilustração',
  publisher: 'Editora',
  imprint: 'Selo',
  isbn: 'ISBN',
  edition: 'Edição',
  narrator: 'Narração',
  contents: 'Sumário',
  staff: 'Equipe',
  cast: 'Personagens e vozes',
  relations: 'Obras relacionadas',
  mal: 'MyAnimeList',
  seasons: 'Temporadas',
  parts: 'Partes',
  more: 'Próxima página',
  words: 'Termos',
  difficulty: 'Nível da fonte',
  cover: 'Capa',
}
const arr = (v) => (Array.isArray(v) ? v : [])
const many = (v) => (Array.isArray(v) ? v : v ? [v] : [])
const object = (v) => {
  try {
    return (typeof v === 'string' ? JSON.parse(v) : v) || {}
  } catch {
    return {}
  }
}
export const clean = (v) =>
  typeof v === 'string' || typeof v === 'number'
    ? String(v)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&#039;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\r/g, '')
        .trim()
        .slice(0, 6000)
    : ''
const uniq = (v) => [...new Set(v.map(clean).filter(Boolean))].slice(0, 60)
const sep = (a) => uniq(a).join(' · ')
const names = (a) => sep(arr(a).map((v) => v?.name || v))
const date = (v) =>
  v?.year
    ? [v.year, v.month && String(v.month).padStart(2, '0'), v.day && String(v.day).padStart(2, '0')]
        .filter(Boolean)
        .join('-')
    : clean(v).slice(0, 10)
const label = (n) => n?.native || n?.full || n?.romaji || n?.name
const present = (x) => (Array.isArray(x) ? x.length > 0 : x !== '' && x != null && x !== 'null')
const positive = (n) => (Number.isSafeInteger(+n) && +n > 0 && +n < 100000 ? +n : 0)
const minutes = (n) => (positive(n) ? n + ' min' : clean(n))
export function isbn13(value) {
  let id = String(value || '')
    .normalize('NFKC')
    .replace(/^isbn(?:-1[03])?:?\s*/i, '')
    .replace(/[-\s‐‑－]/g, '')
  if (/^\d{9}[\dX]$/i.test(id)) {
    if ([...id].reduce((s, c, i) => s + (10 - i) * (c.toUpperCase() === 'X' ? 10 : +c), 0) % 11)
      return ''
    id = '978' + id.slice(0, 9)
    const n = [...id].reduce((s, c, i) => s + +c * (i % 2 ? 3 : 1), 0)
    id += (10 - (n % 10)) % 10
  }
  return /^97[89]\d{10}$/.test(id) && [...id].reduce((s, c, i) => s + +c * (i % 2 ? 3 : 1), 0) % 10 === 0
    ? id
    : ''
}
export function binding(value) {
  const k = String(value || '')
    .trim()
    .replace(/^.*?-(?=anilist:|mal:|tmdb:|tvmaze:)/i, '')
    .replace(/^https:\/\/(?:www\.)?anilist\.co\/(?:anime|manga)\/(\d+).*$/i, 'anilist:$1')
    .replace(/^https:\/\/(?:www\.)?myanimelist\.net\/(anime|manga)\/(\d+).*$/i, 'mal:$1:$2')
    .replace(/^https:\/\/(?:www\.)?themoviedb\.org\/(movie|tv)\/(\d+).*$/i, 'tmdb:$1:$2')
    .replace(/^https:\/\/(?:www\.)?tvmaze\.com\/shows\/(\d+).*$/i, 'tvmaze:$1')
    .replace(/^(mal|tmdb):/, '$1-')
  const book = isbn13(k)
  if (book) return 'isbn:' + book
  return /^(?:anilist|mal-anime|mal-manga|tvmaze|tmdb-tv|tmdb-movie):[1-9]\d{0,8}$/.test(k) ? k : ''
}
export function identify(w) {
  const identity = w.details?.identity || {}
  const story = object(w.details?.story || w.story)
  const local = object(identity.local || w.identity),
    candidate = object(identity.result)
  const m = { ...object(w.metadata || w.details?.catalog?.metadata), ...candidate }
  const pref = w.personal?.dossier || {}
  const video = ['Anime', 'Série', 'Vídeo', 'Filme'].includes(w.kind)
  const key =
    binding(pref.key) ||
    binding(w.personal?.catalog) ||
    (!video && binding(local.isbn)) ||
    binding(m.key) ||
    binding(m.alias) ||
    binding(w.identityKey) ||
    binding(story.catalog) ||
    binding(m.mal ? 'mal:' + (video ? 'anime' : 'manga') + ':' + m.mal : '')
  const title = String(w.title).normalize('NFKC')
  const known = key === 'mal-anime:49918' || key === 'anilist:139630'
  const season = positive(
    pref.season || local.season || story.season || title.match(/第\s*(\d+)\s*期/u)?.[1] || (known ? 6 : 0),
  )
  const chapterNumber = w.kind === 'Mangá' && positive(local.chapter || title.match(/第\s*(\d+)\s*[話章]/u)?.[1])
  const raw = positive(
    pref.part ||
      chapterNumber ||
      story.number ||
      local.episode ||
      local.volume ||
      local.chapter ||
      title.match(/第\s*(\d+)\s*[話巻章]/u)?.[1] ||
      w.part,
  )
  const part = known && season === 6 && raw >= 114 && raw <= 138 && !pref.part ? raw - 113 : raw
  // Official season directory https://heroaca.com/episodes/6th/ . Never infer an offset for other shows.
  const absolute =
    positive(
      pref.absolute ||
        (typeof local.absolute === 'number' ? local.absolute : undefined) ||
        (typeof w.absolute === 'number' ? w.absolute : undefined),
    ) || (known && season === 6 && part >= 1 && part <= 25 ? part + 113 : 0)
  const linked = binding(m.key) || binding(m.alias)
  const base = (linked || pref.key) && key !== linked && key !== binding(m.alias) ? {} : m
  const series = String(w.title)
    .replace(/(?:\s*第\s*[0-9０-９]+\s*[巻話章期])+$/u, '')
    .trim()
  const name = known && season === 6 ? '僕のヒーローアカデミア' : series || w.title
  return {
    key,
    video,
    chapter: !!chapterNumber,
    season,
    part,
    absolute,
    pref,
    local,
    base,
    name,
    known,
    display: known && season === 6 ? name + ' 第6期' + (part ? ' 第' + part + '話' : '') : w.title,
  }
}
export function sameFamily(w, other) {
  if (w.id === other.id) return true
  if (w.kind !== other.kind) return false
  const hint = object(w.details?.story || w.story), otherHint = object(other.details?.story || other.story)
  if (hint.manual === '-' || otherHint.manual === '-') return false
  const group = w.franchiseId || hint.franchiseId
  const second = other.franchiseId || otherHint.franchiseId
  if (group && second && group !== second) return false
  const a = identify(w),
    b = identify(other)
  if ([a.key, b.key].some((k) => k.startsWith('tmdb-movie:'))) return a.key === b.key
  if (a.season === b.season && a.key && b.key && a.key !== b.key && !(a.known && b.known)) return false
  if (w.editionId && other.editionId && w.editionId !== other.editionId && a.season === b.season)
    return false
  if (w.adaptationId && other.adaptationId && w.adaptationId === other.adaptationId) return true
  if (
    w.franchiseId &&
    w.franchiseId === other.franchiseId &&
    a.season &&
    b.season &&
    a.season !== b.season &&
    a.name === b.name
  )
    return true
  if (w.personal?.group && w.personal.group === other.personal?.group) return true
  return !!a.key && a.key === b.key
}
function credits(a) {
  return uniq(arr(a).map((s) => [s?.role, label(s?.node?.name) || s?.name].filter(Boolean).join(' · ')))
}
function compact(data) {
  return Object.fromEntries(
    Object.entries(data)
      .filter(([k]) => Object.prototype.hasOwnProperty.call(fields, k))
      .map(([k, v]) => [k, Array.isArray(v) || typeof v === 'boolean' ? v : clean(v)])
      .filter(([, v]) => present(v)),
  )
}
export function offline(w) {
  const { base: m, local } = identify(w)
  return compact({
    ...m,
    alt: sep([m.alt, m.english]),
    duration: minutes(m.duration),
    genres: names(m.genres),
    studio: names(m.studios),
    staff: credits(m.staff),
    author: m.author || local.author,
    publisher: m.publisher || local.publisher,
    isbn: local.isbn || m.isbn,
    year: m.year || local.year,
    edition: w.edition || local.edition,
    total: m.total || m.episodes || w.total,
    score: m.score ? m.score + ' / 10' : '',
    pages: m.pages || local.pages,
  })
}
const rel = (key, title, role, format) => ({
  key: binding(key),
  title: clean(title),
  role: clean(role),
  format: clean(format),
})
function episode(row, source) {
  let mal = source === 'mal-anime'
  return {
    n: positive(mal ? row.mal_id : (row.episode_number ?? row.number)),
    season: positive(row.season ?? row.season_number),
    title: clean(row.title_japanese || row.name || row.title),
    alt: clean(row.title || row.title_romanji),
    date: date(row.aired || row.airdate || row.air_date),
    duration: minutes(row.runtime),
    extra: !!(row.recap || row.filler || row.type?.includes('special')),
  }
}
export function normalize(key, section, raw) {
  if (!binding(key)) throw Error('Identificador inválido.')
  const [source, id] = key.split(':')
  const mal = source.startsWith('mal-'),
    tmdb = source.startsWith('tmdb-')
  const r = mal ? raw?.data : source === 'anilist' ? raw?.data?.Media : raw
  if (!r || raw?.errors?.length) throw Error('A fonte não retornou esta obra.')
  if (source === 'isbn') {
    const book = r[0],
      s = book?.summary,
      o = book?.onix?.DescriptiveDetail || {}
    if (isbn13(s?.isbn) !== id || !s.title) throw Error('Edição não encontrada no openBD.')
    const text = (code) =>
      many(book.onix?.CollateralDetail?.TextContent).find((c) => String(c.TextType) === code)?.Text
    const person = (role) =>
      sep(
        many(o.Contributor)
          .filter((c) => many(c.ContributorRole).includes(role))
          .map((c) => c.PersonName?.content || c.PersonName),
      )
    const pub = clean(s.pubdate)
    return compact({
      title: s.title,
      alt: s.series,
      publisher: s.publisher,
      start: pub.replace(/^(\d{4})(\d{2})(\d{2})?$/, (_, y, m, d) =>
        [y, m, d].filter(Boolean).join('-'),
      ),
      isbn: id,
      pages: many(o.Extent).find((e) => e.ExtentUnit === '03')?.ExtentValue,
      edition: s.volume,
      author: person('A01') || s.author,
      illustrator: person('A12'),
      narrator: person('E07'),
      imprint: book.onix?.PublishingDetail?.Imprint?.ImprintName,
      contents: text('04'),
      synopsis: text('03') || text('02'),
    })
  }
  if (section === 'parts') {
    const list = tmdb ? r.episodes : r
    if (!Array.isArray(list)) throw Error('Lista de episódios indisponível.')
    return compact({
      parts: list.slice(0, 2500).map((row) => episode(row, source)),
      more: !!raw.pagination?.has_next_page,
    })
  }
  if (source === 'anilist') {
    if (String(r.id) !== id) throw Error('O catálogo retornou outra obra.')
    const cast = arr(r.characters?.edges).map((e) =>
      sep([label(e.node?.name), ...arr(e.voiceActors).map((v) => label(v.name))]),
    )
    if (section === 'credits') return compact({ cast: uniq(cast) })
    return compact({
      title: label(r.title),
      alt: sep([r.title?.romaji, r.title?.english]),
      format: r.format,
      mal: r.idMal,
      status: r.status,
      country: r.countryOfOrigin,
      start: date(r.startDate),
      end: date(r.endDate),
      synopsis: r.description,
      genres: names(r.genres),
      themes: names(
        arr(r.tags)
          .filter((t) => t.rank >= 70 && !t.isMediaSpoiler && !t.isGeneralSpoiler)
          .slice(0, 7),
      ),
      score: r.averageScore ? r.averageScore + ' / 100' : '',
      total: r.episodes || r.volumes,
      duration: minutes(r.duration),
      chapters: r.chapters,
      studio: names(r.studios?.nodes),
      staff: credits(r.staff?.edges),
      relations: arr(r.relations?.edges)
        .filter((e) => e.node && !e.node.isAdult)
        .map(({node,relationType}) => ({...rel('anilist:' + node.id, label(node.title), relationType, node.format),
          ...(node.coverImage?.large ? {cover:node.coverImage.large} : {}), ...(node.startDate?.year ? {start:date(node.startDate)} : {})})),
    })
  }
  if (section === 'credits') {
    if (mal)
      return compact({
        cast: uniq(
          arr(r).map((v) =>
            sep([
              v.character?.name,
              ...arr(v.voice_actors)
                .filter((a) => a.language === 'Japanese')
                .map((a) => a.person?.name),
            ]),
          ),
        ),
      })
    return compact({
      staff: credits(
        arr(r.crew)
          .filter((c) => /Director|Writer|Screenplay|Author|Producer/.test(c.job))
          .map((c) => ({ role: c.job, name: c.name })),
      ),
      cast: uniq(
        arr(r.cast || r).map((v) => sep([v.character?.name || v.character, v.name || v.person?.name])),
      ),
    })
  }
  if (String(mal ? r.mal_id : r.id) !== id || r.adult) throw Error('O catálogo retornou outra obra.')
  if (mal) {
    const period = r.aired || r.published
    return compact({
      title: r.title_japanese || r.title,
      alt: sep([r.title, r.title_english]),
      format: r.type,
      status: r.status,
      synopsis: r.synopsis,
      genres: names(r.genres),
      themes: names(r.themes),
      studio: names(r.studios),
      producers: names(r.producers),
      author: names(r.authors),
      score: r.score ? r.score + ' / 10' : '',
      duration: r.duration,
      total: r.episodes || r.volumes,
      chapters: r.chapters,
      start: date(period?.from),
      end: date(period?.to),
      relations: arr(r.relations).flatMap((s) =>
        arr(s.entry).map((e) => rel('mal:' + e.type + ':' + e.mal_id, e.name, s.relation, e.type)),
      ),
    })
  }
  const score = r.vote_average || r.rating?.average
  return compact({
    title: r.original_name || r.original_title || r.name,
    alt: r.title || r.name,
    format: source === 'tmdb-movie' ? 'Filme' : r.type || 'Série',
    start: date(r.first_air_date || r.release_date || r.premiered),
    end: date(r.last_air_date || r.ended),
    country: sep(arr(r.origin_country)) || r.network?.country?.name,
    language: r.original_language || r.language,
    status: r.status,
    genres: names(r.genres),
    synopsis: r.overview || r.summary,
    duration: minutes(r.runtime || r.averageRuntime || r.episode_run_time?.[0]),
    score: score ? Number(score).toFixed(1) + ' / 10' : '',
    total: r.number_of_episodes,
    studio: names(r.production_companies),
    author: names(r.created_by),
    seasons: arr(r.seasons).map((s) => ({
      n: positive(s.season_number),
      count: positive(s.episode_count),
    })),
  })
}

export function changed(before, after, fill = false) {
  return Object.keys(after).filter(
    (k) =>
      present(after[k]) &&
      (!fill || !present(before[k])) &&
      JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  )
}
export function enriched(old, values, entity, fill = false, at = Date.now()) {
  const data = { ...old?.data },
    origin = { ...old?.origin }
  const expires = at + 7 * 86400000
  for (const k of Object.keys(values)) {
    if (!present(values[k]) || (fill && present(data[k]))) continue
    data[k] = values[k]
    origin[k] = { entity: values[alternate] || entity, at, expires }
  }
  return { data, origin, at, expires }
}
// Derived metadata stays on this device. Only explicit choices go into the study journal.
let db
function cache() {
  if (!db)
    db = new Promise((resolve, reject) => {
      const q = indexedDB.open('nagi-catalog-v3', 1)
      q.onupgradeneeded = () => q.result.createObjectStore('snapshots')
      q.onsuccess = () => resolve(q.result)
      q.onerror = () => reject(q.error)
    })
  return db
}
export async function cached(key) {
  try {
    const c = await cache()
    return await new Promise((resolve, reject) => {
      const req = c.transaction('snapshots').objectStore('snapshots').get(key)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return undefined
  }
}
export async function persist(changes) {
  const c = await cache()
  return new Promise((resolve, reject) => {
    const tx = c.transaction('snapshots', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(Error('Não foi possível guardar a ficha neste aparelho.'))
    const store = tx.objectStore('snapshots')
    for (const [k, v] of changes)
      if (v) store.put(v, k)
      else store.delete(k)
  })
}
const alternate = Symbol('source')
const flights = new Map(),
  next = new Map()
export async function query(api, key, section = 'core', page = 1) {
  if (!api.online() || !key || key !== binding(key))
    throw Error('Confira a identificação e a consulta online nos ajustes.')
  const k = [key, section, page].join('/')
  if (flights.has(k)) return flights.get(k)
  const [source, id] = key.split(':'),
    group = source.split('-')[0]
  const run = (async () => {
    const due = Math.max(Date.now(), next.get(group) || 0)
    next.set(group, due + (group === 'mal' ? 1100 : group === 'anilist' ? 2100 : 650))
    if (due > Date.now()) await new Promise((res) => setTimeout(res, due - Date.now()))
    if (!api.online()) throw Error('Consulta online desativada.')
    try {
      return normalize(key, section, await api.fetch({ source, id, section, page }))
    } catch (e) {
      next.set(group, Date.now() + 6000)
      if (source.startsWith('mal-') && section !== 'parts' && api.online()) {
        const alternateSource = 'via-' + source.slice(4)
        const raw = await api.fetch({ source: alternateSource, id, section, page })
        const work = raw?.data?.Media
        if (String(work?.idMal) === id && work.type === (source === 'mal-anime' ? 'ANIME' : 'MANGA')) {
          const found = binding('anilist:' + work.id)
          const values = normalize(found, section, raw)
          values[alternate] = found
          return values
        }
      }
      throw Error('Não foi possível consultar ' + sources[source] + '. Os dados salvos foram mantidos.')
    }
  })()
  flights.set(k, run)
  try {
    return await run
  } finally {
    flights.delete(k)
  }
}
export function pack(w, snap) {
  const { base, local, pref, key } = identify(w)
  const original = offline(w)
  const data = { ...original, ...snap?.data }
  const origin = { ...snap?.origin }
  for (const k of Object.keys(original))
    if (!origin[k]) origin[k] = { entity: base.provider || 'Registro local' }
  if (pref.key === key)
    for (const [k, v] of Object.entries(pref.edits || {}))
      if (Object.prototype.hasOwnProperty.call(fields, k) && clean(v)) {
        data[k] = clean(v)
        origin[k] = { entity: 'Edição pessoal', at: pref.at }
      }
  return { data, origin }
}
export function manualUpdate(old, values, key, onlyFill, at, selection) {
  const picked = Object.fromEntries(selection.map((k) => [k, values[k]]))
  return enriched(old, picked, values[alternate] || key, onlyFill, at)
}
export function episodeKey(w, data) {
  const { key } = identify(w)
  if (key.startsWith('anilist:') && identify(w).video && data.format !== 'MOVIE')
    return binding('mal:anime:' + data.mal)
  return /^(mal-anime|tvmaze|tmdb-tv):/.test(key) ? key : ''
}
export function buildParts(w, works, data, episodes, season, resolve, story) {
  const m = identify(w)
  const movie = story?.format === 'Filmes'
  const book = !m.video && !m.chapter && ['Novel', 'Mangá'].includes(w.kind)
  // Keep the catalogue's numbering local to its own season or arc. The shelf
  // already resolved the complete sequence, including different catalogue IDs.
  if (movie) return story.parts.map(({ work, title }, index) => ({
    w: work, n: index + 1, partTitle: title, abs: 0,
  }))
  const parts = new Map(story?.parts.map(p => [p.work.id, p]))
  const list = works.filter(
    (x) =>
      (resolve || (story?.grouped && parts.has(x.id)) || sameFamily(w, x)) &&
      (book || !season || (parts.get(x.id)?.season || (resolve ? resolve(x).season : identify(x).season || 1)) === season),
  )
  const ep = episodes.filter((e) => !e.season || !season || e.season === season)
  const rows = list.map((a) => {
    const i = identify(a)
    const part = parts.get(a.id)
    const n = part?.number || (resolve ? resolve(a).part : i.part) || (list.length === 1 && +data.total === 1 ? 1 : 0)
    return { w: a, n, abs: i.absolute, partTitle: book ? part?.title : undefined, detail: ep.find((e) => n && n === e.n) }
  })
  const used = new Set(rows.map((r) => r.n))
  const count =
    positive(data.seasons?.find?.((s) => s.n === season)?.count) ||
    (!data.seasons && !/^(tvmaze|tmdb-tv):/.test(m.key) && positive(data.total))
  const target = Math.max(...rows.map((r) => r.n), Math.min(500, count || 0))
  const gaps = new Set(ep.filter((e) => e.n).map((e) => e.n))
  const start = book && target > (count || 0) && rows.length
    ? Math.min(...rows.filter(row=>row.n).map(row=>row.n)) : 1
  for (let n = start; n <= Math.min(500, target); n++) gaps.add(n)
  for (const n of gaps)
    if (!used.has(n))
      rows.push({
        n,
        detail: ep.find((e) => e.n === n),
        abs: m.known && season === 6 && n <= 25 ? 113 + n : 0,
      })
  for (const detail of ep.filter((e) => !e.n)) rows.push({ n: 0, detail })
  return rows.sort((a, b) => (a.n || 99999) - (b.n || 99999))
}
