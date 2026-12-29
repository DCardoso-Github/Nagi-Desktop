import { useState } from 'react'
import {preferred} from './preparation'
import { AudioLines, Captions, Check, FilePlus2, MonitorPlay, X } from 'lucide-react'
import { base } from './core'
export type Stream = {
  codec_type: string
  codec_name?: string
  channels?: number
  tags?: { language?: string; title?: string }
  disposition?: { default?: number; forced?: number; hearing_impaired?: number }
}
export function japanese(s: Stream) {
  return (
    /^(ja|jpn|jp|japanese|日本語)$/i.test(s.tags?.language || '') ||
    /日本語|japanese/i.test(s.tags?.title || '')
  )
}
export function trackDetails(s: Stream, n: number) {
  const lang = s.tags?.language?.toLowerCase() || ''
  const language: Record<string, string> = {
    ja: 'Japonês',
    jp: 'Japonês',
    jpn: 'Japonês',
    en: 'Inglês',
    eng: 'Inglês',
    pt: 'Português',
    por: 'Português',
    spa: 'Espanhol',
    es: 'Espanhol',
    fra: 'Francês',
    kor: 'Coreano',
    zho: 'Chinês',
    chi: 'Chinês',
    ger: 'Alemão',
    deu: 'Alemão',
    ita: 'Italiano',
    ara: 'Árabe', baq: 'Basco', eus: 'Basco', cat: 'Catalão', rus: 'Russo',
    fre: 'Francês', ind: 'Indonésio', vie: 'Vietnamita', tha: 'Tailandês',
    hin: 'Hindi', pol: 'Polonês', tur: 'Turco', dut: 'Holandês', nld: 'Holandês',
  }
  const title = s.tags?.title?.trim()
  const label = language[lang] || (lang && lang !== 'und' ? lang.toUpperCase() : 'Faixa ' + (n + 1))
  const codec =
    s.codec_name === 'eac3' ? 'E-AC-3' : s.codec_name === 'subrip' ? 'SRT' : s.codec_name?.toUpperCase()
  const channels =
    s.channels === 2 ? 'Estéreo' : s.channels === 1 ? 'Mono' : s.channels ? s.channels + ' canais' : ''
  const flags = [
    s.disposition?.forced ? 'Forçada' : '',
    s.disposition?.hearing_impaired && !/sdh/i.test(title || '') ? 'SDH' : '',
    s.disposition?.default ? 'Padrão' : '',
  ]
  return {
    name: [label, title !== label ? title : ''].filter(Boolean).join(' · '),
    info: [codec, channels, ...flags].filter(Boolean).join(' · '),
  }
}
export function describeTracks(streams: Stream[]) {
  const rows = streams.map(trackDetails)
  return rows.map(({ name, info }, i) => {
    const duplicate = rows.some((other, j) => j !== i && other.name === name)
    return { name, info: duplicate ? ['Faixa ' + (i + 1), info].filter(Boolean).join(' · ') : info }
  })
}
export type SubChoice = number | 'external' | 'auto'
export type TrackChoice = { audio: number; sub: SubChoice; hidden: boolean; delay: number }
export function loadTracks(id: string): Partial<TrackChoice> {
  try {
    return JSON.parse(localStorage.getItem('nagi.tracks.' + id) || '{}') || {}
  } catch {
    return {}
  }
}
export function saveTracks(id: string, changes: Partial<TrackChoice>) {
  localStorage.setItem('nagi.tracks.' + id, JSON.stringify({ ...loadTracks(id), ...changes }))
}
export function seriesTracks(id:string,key:string,streams:Stream[],external?:string) {
  const saved=loadTracks(id)
  try {
    const hints=JSON.parse(localStorage.getItem('nagi.series.'+key)||'{}')
    for(const type of ['audio','subtitle'] as const){
      const n=preferred(streams.filter(s=>s.codec_type===type).map(s=>s.tags),hints[type])
      if(n<0)continue
      if(type==='audio')saved.audio??=n
      else if(!external)saved.sub??=n
    }
  }catch{}
  return initialTracks(streams,saved,external)
}
export function rememberTrack(id:string,key:string,streams:Stream[],changes:Partial<TrackChoice>) {
  saveTracks(id,changes)
  const path='nagi.series.'+key
  let hints:Record<string,Stream['tags']>={}
  try{hints=JSON.parse(localStorage.getItem(path)||'{}')||{}}catch{}
  for(const type of ['audio','subtitle'] as const){
    const n=type==='audio'?changes.audio:changes.sub
    if(typeof n==='number')hints[type]=streams.filter(s=>s.codec_type===type)[n]?.tags
  }
  localStorage.setItem(path,JSON.stringify(hints))
}
export function initialTracks(
  streams: Stream[],
  saved: Partial<TrackChoice>,
  external?: string,
): TrackChoice {
  const a = streams.filter((x) => x.codec_type === 'audio')
  const s = streams.filter((x) => x.codec_type === 'subtitle')
  const jp = s.findIndex(japanese)
  const preferred = a.findIndex(japanese)
  const track = saved.audio
  const sub = saved.sub
  return {
    audio:
      typeof track === 'number' && a[track]
        ? track
        : preferred >= 0
          ? preferred
          : Math.max(
              0,
              a.findIndex((x) => x.disposition?.default),
            ),
    sub: typeof sub === 'number' && s[sub] ? sub : external ? 'external' : jp >= 0 ? jp : 'auto',
    hidden: saved.hidden === true,
    delay: Number.isFinite(saved.delay) ? saved.delay! : 0,
  }
}
type Props = {
  study?: React.ReactNode
  timing?: React.ReactNode
  streams: Stream[]
  audio: number
  sub: SubChoice
  hidden: boolean
  external: string
  chooseAudio: (index: number) => void
  chooseSub: (choice: SubChoice | 'off') => void
  browse: () => void
  opening: boolean
  hasTranscript: boolean
  close: () => void
  mpv?: () => void
  delay: number
  shift: (n: number) => void
}
export function TrackMenu({
  timing,
  study,
  streams,
  audio,
  sub,
  hidden,
  external,
  chooseAudio,
  chooseSub,
  browse,
  opening,
  hasTranscript,
  close,
  mpv,
  delay,
  shift,
}: Props) {
  const audioRows = streams.filter((x) => x.codec_type === 'audio'),
    subRows = streams.filter((x) => x.codec_type === 'subtitle')
  const [query, search] = useState('')
  const key = (s: string) => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
  const matches = (items: Stream[]) => describeTracks(items)
    .map((row,i) => ({ ...row, i }))
    .filter(({name,info,i}) => key([name,info,items[i].tags?.language].join(' ')).includes(key(query)))
  const sounds = matches(audioRows)
  const subtitles = matches(subRows)
  const row = (selected: boolean, name: string, info: string, action: () => void, key: string) => (
    <button
      type="button"
      key={key}
      className="track-item"
      aria-pressed={selected}
      disabled={opening}
      onClick={action}
    >
      <span>
        <b>{name}</b>
        {info && <small>{info}</small>}
      </span>
      {selected && <Check />}
    </button>
  )
  return (
    <section className="tracks-pop reader-sheet" aria-label="Faixas do arquivo">
      <div className="look-title">
        <span className="sheet-symbol"><AudioLines/></span><b>Áudio e legendas</b>
        <button className="icon" aria-label="Fechar faixas" onClick={close}>
          <X />
        </button>
      </div>
      {audioRows.length+subRows.length>6 && <input type="search" className="filter-streams" aria-label="Filtrar faixas" placeholder="Idioma, formato ou tipo de legenda" value={query} onChange={e=>search(e.target.value)}/>}
      <div className="track-body">
        {!query && study}
        {query&&!sounds.length&&!subtitles.length&&<small role="status">Nenhuma faixa interna encontrada.</small>}
        <div className="track-head">
          <AudioLines />
          Áudio <small>{sounds.length}</small>
        </div>
        {sounds.map(({ name, info, i }) => {
          return row(i === audio, name, info, () => chooseAudio(i), 'a' + i)
        })}
        {!audioRows.length && <small>Arquivo sem áudio.</small>}
        <div className="track-head">
          <Captions />
          Legendas <small>{subtitles.length + Number(!!external) + Number(hasTranscript)}</small>
        </div>
        {row(
          hidden || (sub === 'auto' && !hasTranscript),
          'Desativadas',
          '',
          () => chooseSub('off'),
          'off',
        )}
        {external &&
          row(
            !hidden && sub === 'external',
            'Arquivo externo',
            base(external),
            () => chooseSub('external'),
            'external',
          )}
        {hasTranscript &&
          row(!hidden && sub === 'auto', 'Transcrição local', '', () => chooseSub('auto'), 'auto')}
        {subtitles.map(({ name, info, i }) => {
          return row(!hidden && sub === i, name, info, () => chooseSub(i), 's' + i)
        })}
        <button className="track-browse" disabled={opening} onClick={browse}>
          <FilePlus2 />
          Carregar legenda…
        </button>
        {timing}
        <div className="track-sync">
          <span>Atraso da legenda</span>
          <button aria-label="Adiantar legenda" onClick={() => shift(Math.round(delay * 10 - 1) / 10)}>
            −
          </button>
          <button title="Zerar atraso" onClick={() => shift(0)}>
            {delay.toFixed(1).replace('.', ',')} s
          </button>
          <button aria-label="Atrasar legenda" onClick={() => shift(Math.round(delay * 10 + 1) / 10)}>
            +
          </button>
        </div>
        {mpv && (
          <button className="track-browse" onClick={mpv}>
            <MonitorPlay />
            Abrir no mpv externo
          </button>
        )}
      </div>
    </section>
  )
}
