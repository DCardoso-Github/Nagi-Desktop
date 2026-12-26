import { seriesTitle } from './seasonTitle'
import { base, type Work } from './core'
export type Identity = {
  title: string
  kind: string
  author?: string
  year?: string
  season?: number
  chapter?: number
  episode?: number
  volume?: number
  origin: string
  evidence?: string
}
export type Candidate = {
  author?:string
  staff?:{role:string;node?:{name?:{full?:string}}}[]
  studios?:{name:string}[]
  provider: string
  key: string
  title: string
  kind: string
  alt?: string
  english?: string
  synonyms?: string[]
  cover?: string
  year?: string | number
  format?: string
  genres?: string[]
  synopsis?: string
  score?: number
  chapters?: number
  mal?: number
  total?: number
  words?: number
  difficulty?: number
  alias?: string
}
export type Tags = {
  title?: string
  date?: string
  album?: string
  artist?: string
  album_artist?: string
  creator?: string
}
const canon = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\p{S}\s]/gu, '')
const clean = (s: string) =>
  s
    .normalize('NFKC')
    .replace(
      /\[[^\]]*\]|【[^】]*】|\((?:[^)]*(?:1080|2160|720|DVD|BDRip|x26[45]|HEVC|WEB-DL)[^)]*)\)/gi,
      ' ',
    )
    .replace(/\b(?:2160p|1080p|720p|x26[45]|HEVC|WEB-DL|BluRay)\b.*$/i, '')
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const generic =
  /^(?:season|temporada|vol(?:ume)?|disc|cd|s|シーズン|book|video|vídeo|anime|audiobook|audio|manga|mangá|novel|epub|books|download)s?\s*\d*$/i
export function identifyName(
  w: Pick<Work, 'path' | 'kind' | 'series' | 'edition' | 'title'>,
  tags: Tags = {},
  inferNumber = true,
): Identity {
  const file = base(w.path).replace(/\.[^.]+$/, '')
  const raw = clean(file)
  const folder = clean(w.series || '')
  const year = tags.date?.match(/^(?:19|20)\d{2}/)?.[0] || file.match(/[(\[]((?:19|20)\d{2})[)\]]/)?.[1]
  const name = raw.replace(/\((?:19|20)\d{2}\)/, '').trim()
  const video = w.kind === 'Vídeo',
    audio = w.kind === 'Escuta'
  const se = video ? name.match(/\bs(\d{1,2})\s*e(\d{1,4})\b/i) : null
  const season =
    se?.[1] ||
    (video ? name.match(/第\s*(\d+)\s*期/)?.[1] : undefined) ||
    w.edition?.match(/^(?:season|temporada|シーズン|s)\s*0*(\d+)/i)?.[1]
  const ep = video
    ? se ||
      name.match(
        /(?:^|\s)(?:ep(?:isode)?|e|episódio|parte)\s*[-#]?\s*(\d+)\b|第\s*(\d+)\s*話|(?:^|\s+-\s+)(\d{1,3})(?:v\d+)?(?:\s|$)/i,
      )
    : null
  const parenthesized = !audio && !video && inferNumber
    ? name.match(/\(\s*(\d{1,3})\s*\)$/)
    : null
  const vol = !video
    ? name.match(
        /(?:\bvol(?:ume)?\s*|(?:\s|^)v\s*|第\s*)(\d+)\s*巻|(?:\bvol(?:ume)?\s*|(?:\s|^)v\s*)(\d+)\b|(\d+)巻/i,
      )
    : null
  const chapter = !video
    ? name.match(/(?:^|\s)(?:ch(?:apter)?|cap(?:ítulo)?)\s*[-#]?\s*(\d+)\b|第\s*(\d+)\s*[章話]/i)
    : null
  // Only a trailing, distinct number can be a part. Ignore years, resolutions and codec tags.
  const bare =
    inferNumber && !ep && !vol && !chapter && !generic.test(name)
      ? name.match(/(?:^|\s+[-–—]\s*|\s+(?=0\d))(\d{1,3})(?:v\d+)?$/i)
      : null
  const episode = se?.[2] || ep?.[1] || ep?.[2] || ep?.[3] || (video ? bare?.[1] : undefined)
  const volume = vol?.[1] || vol?.[2] || vol?.[3] || parenthesized?.[1] || (!video && !audio ? bare?.[1] : undefined)
  const chapterNumber = chapter?.[1] || chapter?.[2] || (audio ? bare?.[1] : undefined)
  const mark = ep || vol || chapter || parenthesized || bare
  const stem = (mark ? name.slice(0, mark.index) || name.slice(mark[0].length) : name)
    .replace(/第\s*\d+\s*期\s*$/, '')
    .replace(/[\s(（\[【-]+$/, '')
    .replace(/^[\s)）\]】:-]+/, '')
    .trim()
  const embedded = (audio ? tags.album || tags.title : video ? undefined : tags.title)?.trim()
  const hierarchy =
    folder && !generic.test(folder) && ((!!season && video) || !stem || /^\d+$/.test(stem))
  const trimmed =
    embedded && volume
      ? clean(embedded)
          .replace(/\s*\([^()]*?(?:文庫|新書|ノベルス|ブックス)\)\s*$/u, '')
          .replace(/^(?:第\s*\d+\s*巻|vol(?:ume)?\s*\d+)\s*/i, '')
          .replace(/\s*(?:第\s*\d+\s*巻|vol(?:ume)?\s*\d+)$/i, '')
          .trim()
      : embedded
  const embeddedTitle =
    trimmed && volume && canon(trimmed) === canon(stem) + Number(volume) ? stem : trimmed
  const title = seriesTitle(embeddedTitle || (hierarchy ? folder : stem) || name || w.title, video ? Number(season) : null)
  return {
    title,
    kind: w.kind,
    origin: embedded ? (audio ? 'Tags de áudio' : 'EPUB') : hierarchy ? 'Pasta' : 'Arquivo',
    author: tags.creator || tags.album_artist || tags.artist,
    year,
    chapter: chapterNumber ? Number(chapterNumber) : undefined,
    season: season ? Number(season) : undefined,
    episode: episode ? Number(episode) : undefined,
    volume: volume ? Number(volume) : undefined,
  }
}
export function partCounter({ kind, season, episode, volume, chapter }: Partial<Identity>) {
  return [
    season && season > 1 ? '第' + season + '期' : '',
    volume != null ? '第' + volume + '巻' : '',
    episode != null ? '第' + episode + '話' : '',
    chapter != null ? '第' + chapter + (kind === 'Mangá' ? '話' : '章') : '',
  ]
    .filter(Boolean)
    .join(' ')
}

// Keep the matched catalog identity separate from the name of each file.
export function libraryTitle(local: Identity, result?: Partial<Candidate>, custom = '') {
  const names = [result?.title, result?.alt, local.title, custom].filter((v): v is string => !!v?.trim())
  const japanese = names.find((s) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s))
  const name = (custom.trim() || japanese || names[0] || '').trim()
  const suffix = partCounter(local)
  if (!suffix) return name
  const title = name.replace(/(?:\s*第\s*[0-9０-９]+\s*[期巻話章])+$/u, '').trim()
  return [seriesTitle(title, local.season), suffix].filter(Boolean).join(' ')
}

export function matchTitle(local: Identity, candidates: Candidate[]) {
  const title = canon(local.title)
  const allowed: Record<string, string[]> = {
    Vídeo: ['Anime', 'Série', 'Filme'],
    Anime: ['Anime'], Série: ['Série', 'Anime'], Filme: ['Filme', 'Anime'],
    Mangá: ['Mangá'],
    Novel: ['Novel'],
    Escuta: ['Novel'],
  }
  const options = candidates.filter((x) => allowed[local.kind]?.includes(x.kind))
  const matches = options.filter(
    (x) =>
      [x.title, x.alt, x.english, ...(x.synonyms || [])].some((s) => s && canon(s) === title) &&
      (!local.year || !x.year || String(x.year) === local.year) &&
      !(local.episode && x.total && local.episode > x.total),
  )
  // A serial and its pilot one-shot often share the exact Japanese title.
  // A numbered volume belongs to the serial. Keep homonyms for manual review.
  const exact = local.kind === 'Mangá' && local.volume != null &&
    matches.some((x) => /^one[ _-]?shot$/i.test(x.format || ''))
    ? matches.filter((x) => !/^one[ _-]?shot$/i.test(x.format || ''))
    : matches
  // NDL can return periodicals, recordings or photographs with the very same title.
  const candidate = exact.length === 1 ? exact[0] : undefined
  const supportsEdition =
    candidate?.provider !== 'NDL Search' ||
    !!(
      local.author &&
      canon(local.author) &&
      canon(candidate.alt || '').includes(canon(local.author))
    ) ||
    !!(local.year && String(candidate.year) === local.year)
  const selected =
    title.length >= 2 && supportsEdition && (local.season || 1) <= 1 ? candidate : undefined
  const ranked = [...exact, ...matches, ...options]
  const choices = [...new Set(ranked)].slice(0, 6)
  return { selected, choices }
}
export const localInfo = (w: Work): Identity | undefined =>
  w.identity ? JSON.parse(w.identity) : undefined
export function workSection(kind: string) {
  if (kind === 'Escuta') return 'Escuta'
  return ['Mangá', 'Novel'].includes(kind) ? 'Leitura' : 'Vídeo'
}
