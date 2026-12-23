import { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, Captions, Check, ChevronDown, LoaderCircle, RotateCcw, TimerReset } from 'lucide-react'
import { call, choose, notifyError, parseSubs, subs, type Cue } from './core'
import { describeTracks, type Stream, type SubChoice } from './Tracks'
import { alignSubtitles, mapTime, readSync, speechIntervals, syncKey, syncSummary, type Span, type Timing } from './subtitleSync'

const intervals = (rows: Cue[]): Span[] => rows.map(c => [c.s,c.e])
export function useSubtitleTiming(id: string, track: SubChoice, original: Cue[]) {
  const key = useMemo(() => syncKey(id, track, intervals(original)), [id, track, original])
  const [version, refresh] = useState(0)
  const current = useMemo(() => readSync(key), [key, version])
  const cues = useMemo(() => !current ? original : original.map(row => ({
    ...row, s: Math.max(0,mapTime(row.s,current)), e: mapTime(row.e,current)
  })).filter(row => row.e > row.s), [original,current])
  function save(next: Timing | null) {
    if (next) localStorage.setItem(key, JSON.stringify(next))
    else localStorage.removeItem(key)
    refresh(v => v+1)
  }
  return { key, cues, current, save }
}

type Props = {
  id: string; rows: Cue[]; streams: Stream[]; track: SubChoice; audio: number
  current: Timing | null; apply: (result: Timing | null) => void
}
export function SubtitleTiming({ id, rows, streams, track, audio, current, apply }: Props) {
  const sounds = describeTracks(streams.filter(t => t.codec_type === 'audio'))
  const tracks = describeTracks(streams.filter(t => t.codec_type === 'subtitle'))
    .map((t,i) => ({...t,i})).filter(t => t.i !== track)
  const [ref, select] = useState(sounds.length ? 'audio' : String(tracks[0]?.i ?? 'file'))
  const [busy, pending] = useState(false)
  const [result, preview] = useState<Timing | null>(null)
  const [error, report] = useState('')
  const retired = useRef(false)
  useEffect(() => { retired.current = false; return () => { retired.current = true } }, [])
  function change(value: string) { select(value); preview(null); report('') }
  async function analyze() {
    pending(true); report(''); preview(null)
    try {
      let reference: Span[]
      if (ref === 'audio') {
        reference = speechIntervals(await call<number[]>('subtitleAudio', {id, index: audio}))
      } else {
        const path = ref === 'file' ? await choose(subs) : null
        if (ref === 'file' && !path) return
        const raw = path ? await call<string>('subtitleReference',{path})
          : await call<string>('subs',{id,index:Number(ref)})
        reference = intervals(parseSubs(raw))
      }
      if (!retired.current) preview(await alignSubtitles(intervals(rows),reference,()=>retired.current))
    } catch(e) { report(notifyError(e)) }
    finally { pending(false) }
  }
  const sound = ref === 'audio'
  return <details className="sub-timing" onToggle={e => {
    if(e.currentTarget.open) e.currentTarget.scrollIntoView({block:'nearest'})
  }}>
    <summary><TimerReset/> Sincronizar legenda <ChevronDown/></summary>
    <div className="timing-content">
      {current && <div className="timing-active"><Check/> {syncSummary(current)}</div>}
      <div className="timing-mode">
        <button disabled={busy || !sounds.length} aria-pressed={sound} onClick={()=>change('audio')}><AudioLines/> Áudio</button>
        <button disabled={busy} aria-pressed={!sound} onClick={()=>change(String(tracks[0]?.i ?? 'file'))}><Captions/> Outra legenda</button>
      </div>
      {sound ? <small>Áudio do vídeo · {sounds[audio]?.name}. A análise é feita neste dispositivo.</small> :
        <><select aria-label="Legenda de referência" disabled={busy} value={ref} onChange={e=>change(e.target.value)}>
          {tracks.map(t => <option key={t.i} value={t.i}>{[t.name,t.info].filter(Boolean).join(' · ')}</option>)}
          <option value="file">Escolher arquivo SRT, VTT ou ASS…</option>
        </select><small>Use uma legenda já sincronizada, mesmo em outro idioma.</small></>}
      <div role="status">
        {error || (result && <><b>{syncSummary(result)}</b><small>{result.strong ? 'Boa correspondência.' : 'Correspondência parcial. Confira após aplicar.'} Substitui o atraso manual.</small></>)}
      </div>
      {result ? <button className="timing-confirm" onClick={()=>{ apply(result); preview(null) }}><Check/> Aplicar ajuste</button>
        : <button className="timing-confirm" disabled={busy} onClick={analyze}>{busy ? <><LoaderCircle className="spin"/> Analisando…</> : 'Analisar sincronização'}</button>}
      {current && <button disabled={busy} onClick={()=>{ apply(null); change(ref) }}><RotateCcw/> Restaurar tempos originais</button>}
    </div>
  </details>
}
