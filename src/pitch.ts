export function morae(reading: string) {
  const a: string[] = []
  for (const c of reading.normalize('NFC')) {
    if (a.length && /[ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]/.test(c)) a[a.length - 1] += c
    else a.push(c)
  }
  return a
}
export function contour(reading: string, position: number) {
  const m = morae(reading)
  if (!m.length || !Number.isInteger(position) || position < 0 || position > m.length) return null
  const type =
    position === 0
      ? 'Heiban'
      : position === 1
        ? 'Atamadaka'
        : position === m.length
          ? 'Odaka'
          : 'Nakadaka'
  return {
    type,
    points: [...m, '・'].map((s, i) => ({
      s,
      high: position === 1 ? i === 0 : i > 0 && (!position || i < position),
    })),
  }
}
export type MetaItem = { dict: string; kind: string; info: string; reading?: string }
export const readingKana = (s: string) =>
  s.normalize('NFKC').replace(/[ァ-ヶ]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 96))

// Count sources, never the number of rows. A second entry can be a valid
// pronunciation or another rank from the same corpus.
export function readings(items: MetaItem[], reading: string) {
  const ranks = new Map<string, { specific: Set<string>; general: Set<string> }>()
  const patterns = new Map<number, string[]>()
  const annotations = new Map<number, Set<string>>()
  const read = readingKana(reading)
  for (const r of items) {
    if (r.dict === 'JLPT') continue
    try {
      const info = JSON.parse(r.info)
      const kana = readingKana(info?.reading || r.reading || '')
      if (kana && kana !== read) continue
      if (r.kind === 'pitch') {
        if (!Array.isArray(info?.pitches)) continue
        for (const pitch of info.pitches) {
          const n = pitch?.position
          if (!contour(read, n)) continue
          const list = patterns.get(n) || []
          if (!list.includes(r.dict)) list.push(r.dict)
          patterns.set(n, list)
          const notes = annotations.get(n) || new Set<string>()
          const parts: string[] = []
          for (const [key, label] of [
            ['devoice', 'ensurdecimento'],
            ['nasal', 'nasalização'],
            ['tags', 'marcas'],
          ]) {
            const bits = pitch[key]
            if (Array.isArray(bits) && bits.length) parts.push(label + ' ' + bits.join(', '))
          }
          if (parts.length) notes.add(r.dict + ' · ' + parts.join(' · '))
          annotations.set(n, notes)
        }
      } else if (r.kind === 'freq') {
        const f = info?.frequency ?? info
        const value = f?.displayValue || (f?.value ?? f)
        if (!['number', 'string'].includes(typeof value) || !String(value).trim()) continue
        const group = ranks.get(r.dict) || { specific: new Set<string>(), general: new Set<string>() }
        group[kana ? 'specific' : 'general'].add(String(value).trim())
        ranks.set(r.dict, group)
      }
    } catch {
      continue
    }
  }
  const records = Array.from(ranks, ([label, { specific, general }]) => ({
    label,
    specific: [...specific],
    general: [...general].filter((x) => !specific.has(x)),
    kanji: /kanji|漢字/i.test(label),
  }))
  const frequencies = records
    .filter((x) => !x.kanji)
    .map(({ label, specific, general }): [string, string] => [
      label,
      [...specific, ...general].join(' · '),
    ])
  const accents = [...patterns.entries()].sort(
    ([, a], [, b]) => b.length - a.length || Number(b.includes('NHK')) - Number(a.includes('NHK')),
  )
  return { frequencies, accents, annotations, records }
}
