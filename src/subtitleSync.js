// Time-only alignment. Neither Japanese text nor a translation is required.
const limit = 6 * 3600, hz = 50
const rates = [1, 24/25, 25/24, 960/1001, 1001/960, 1000/1001, 1001/1000]
const round = n => Math.round(n * 1000) / 1000

// In a pause, go to the nearest cue in that direction. Inside a sentence
// skip the current sentence, including duplicate cues at the same timestamp.
export function adjacentCue(rows, time, direction) {
  let before = -1, active = -1, after = -1
  for (let i=0; i<rows.length; i++) {
    const row = rows[i]
    if (!row || !Number.isFinite(row.s)) continue
    if (row.s > time+0.025) { after = i; break }
    if (active >= 0 && rows[active].s < row.s-0.025) before = active
    active = i
  }
  if (direction > 0) return after
  return active >= 0 && time >= rows[active].e ? active : before
}

// The native decoders return one log level per 40 ms, never the full PCM.
export function speechIntervals(levels) {
  const spans = [], histogram = new Int32Array(101)
  let start = -1, last = -1, hits = 0
  const at = i => Math.min(100, Math.max(0, levels[i] | 0))
  function finish() {
    if (hits >= 4) spans.push([start / 25, (last + 1) / 25])
    start = -1
    hits = 0
  }
  // Local noise floor and upper envelope within 12 s. Bridge short pauses.
  for (let i = 0, right = 0; i < levels.length; i++) {
    while (right < Math.min(i+151, levels.length)) histogram[at(right++)]++
    if (i > 150) histogram[at(i-151)]--
    const count = right - Math.max(0, i-150)
    let low = 0, high = 100, n = 0
    while (low < 100 && (n += histogram[low]) < count * 0.18) low++
    n = 0
    while (high > 0 && (n += histogram[high]) < count * 0.08) high--
    const threshold = Math.max(32, low + Math.max(4, (high-low)*0.38), high-20)
    if (at(i) >= threshold) {
      if (start < 0) start = i
      last = i
      hits++
    } else if (start >= 0 && i-last > 5) finish()
  }
  finish()
  return spans
}

function spans(rows) {
  const list = rows.filter(([s,e]) => Number.isFinite(s) && s >= 0 && e <= limit && e-s >= 0.12 && e-s <= 25)
    .sort((a,b) => a[0]-b[0])
  const out = []
  for (const [s,e] of list) {
    const last = out[out.length-1]
    if (last && s <= last[1]+0.04) last[1] = Math.max(last[1], e)
    else out.push([s,e])
  }
  if (out.length < 4) throw Error('Poucos trechos distintos. Escolha outra faixa ou uma legenda com mais falas.')
  return out
}

// Cross-correlate the activity masks. Prefix sums make each candidate cost
// one subtraction per cue, independent of the length of the dialogue.
export async function alignSubtitles(source, reference, cancelled = () => false) {
  const a = spans(source), b = spans(reference)
  const length = Math.ceil(Math.max(a[a.length-1][1], b[b.length-1][1])*hz) + 1
  const prefix = new Int32Array(length+1)
  for (const [s,e] of b) prefix.fill(1, Math.round(s*hz)+1, Math.round(e*hz)+1)
  for (let i=1; i<=length; i++) prefix[i] += prefix[i-1]
  const density = prefix[length]/length
  const step = Math.max(1, Math.ceil(a.length/1200))
  const range = Math.min(300*hz, Math.ceil(length*0.65))
  const peaks = new Float32Array(2*range+1).fill(-1)
  let score = -1, shift = 0, rate = 1
  for (const ratio of rates) {
    if (ratio !== 1 && Math.abs(ratio-1)*length < 12) continue
    const edges = []
    let frames = 0
    for (let i=0; i<a.length; i+=step) {
      const s = Math.round(a[i][0]*hz*ratio), e = Math.round(a[i][1]*hz*ratio)
      edges.push(s,e)
      frames += e-s
    }
    if (frames <= 0 || density >= 0.97) continue
    const penalty = ratio === 1 ? 0 : 0.012
    const normal = Math.sqrt(Math.max(1,frames*(1-frames*step/length)*prefix[length]*(1-density)/step))
    function test(d) {
      let overlap = 0
      for (let j=0; j<edges.length; j+=2) {
        const s = edges[j]+d, e = edges[j+1]+d
        if (s >= length) break
        if (e > 0) overlap += prefix[Math.min(length,e)] - prefix[Math.max(0,s)]
      }
      const value = (overlap - frames*density)/normal - penalty
      if (value > peaks[d+range]) peaks[d+range] = value
      if (value > score) { score = value; shift = d; rate = ratio }
      return value
    }
    let best = -1, coarse = 0
    for (let d=-range; d<=range; d+=5) {
      const value = test(d)
      if (value > best) { best = value; coarse = d }
    }
    for (let d=Math.max(-range,coarse-5); d<=Math.min(range,coarse+5); d++) test(d)
    await new Promise(resolve => setTimeout(resolve,0))
    if (cancelled()) throw Error('Análise cancelada.')
  }
  let second = -1
  for (let i=0; i<peaks.length; i++) if (Math.abs(i-range-shift)>hz*2) second = Math.max(second,peaks[i])
  if (score < 0.12 || score-second < 0.014 && score < 0.75)
    throw Error('Sem correspondência segura. Tente outra referência ou confira a edição do vídeo.')
  return { offset: shift/hz, rate, score: Math.min(1,score), strong: score >= 0.46 && score-second > 0.04 }
}

export function syncKey(work, track, spans) {
  let h = 0
  for (const [s,e] of spans) for (const t of [s,e]) h = Math.imul(h ^ Math.round(t*1000),16777619)
  return 'nagi.subsync.1.'+work+'.'+track+'.'+spans.length+'.'+(h>>>0)
}
export function readSync(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    if (value && rates.includes(value.rate) && Number.isFinite(value.offset) && Math.abs(value.offset)<=300) return value
  } catch { /* damaged or disabled storage */ }
  return null
}
export function mapTime(seconds, sync) {
  return sync ? round(seconds*sync.rate+sync.offset) : seconds
}
export function syncSummary(sync) {
  const offset = sync.offset
  const label = offset === 0 ? 'Sem deslocamento' : (offset>0?'Atrasar ':'Adiantar ')+Math.abs(offset).toFixed(2).replace('.',',')+' s'
  return label + (sync.rate===1 ? '' : ' · duração × '+sync.rate.toFixed(5).replace('.',','))
}
