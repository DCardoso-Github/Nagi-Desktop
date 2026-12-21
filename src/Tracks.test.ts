import { describe, it, expect } from 'vitest'
import { describeTracks, initialTracks, trackDetails, type Stream } from './Tracks'
const streams: Stream[] = [
  { codec_type: 'video', codec_name: 'h264' },
  { codec_type: 'audio', codec_name: 'aac', tags: { language: 'por' }, disposition: { default: 1 } },
  { codec_type: 'audio', codec_name: 'eac3', tags: { language: 'jpn' }, channels: 2 },
  { codec_type: 'subtitle', tags: { language: 'jpn' }, codec_name: 'subrip' },
  { codec_type: 'subtitle', tags: { language: 'jpn', title: 'SDH' }, codec_name: 'subrip' },
]
describe('faixas de reprodução', () => {
  it('distingue faixas com o mesmo idioma e nome pela posição no arquivo', () => {
    const rows = describeTracks([streams[3], streams[4], streams[3]])
    expect(rows.map((row) => row.info)).toEqual(['Faixa 1 · SRT', 'SRT', 'Faixa 3 · SRT'])
  })
  it('prioriza o japonês e numera cada tipo separadamente', () => {
    expect(initialTracks(streams, {})).toEqual({ audio: 1, sub: 0, hidden: false, delay: 0 })
    expect(trackDetails(streams[2], 1)).toEqual({ name: 'Japonês', info: 'E-AC-3 · Estéreo' })
    expect(trackDetails(streams[4], 1).name).toBe('Japonês · SDH')
  })
  it('mantém escolha explícita, visibilidade e atraso', () => {
    expect(initialTracks(streams, {}, 'jp.srt').sub).toBe('external')
    const prefs = { audio: 0, sub: 1, hidden: true, delay: -0.5 }
    expect(initialTracks(streams, prefs, 'jp.srt')).toEqual(prefs)
  })
  it('ignora uma faixa removida e mantém a externa disponível', () => {
    expect(initialTracks(streams, { audio: 22, sub: 9 }, 'extra.srt')).toMatchObject({
      audio: 1,
      sub: 'external',
    })
    expect(initialTracks([], { sub: 'external' }).sub).toBe('auto')
  })
})
