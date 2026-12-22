const key = 'nagi.audio.level'
export const levelingEnabled = () => localStorage.getItem(key) !== 'off'
export const setLeveling = (value: boolean) => localStorage.setItem(key, value ? 'on' : 'off')

// Measure before applying gain. Keep silence quiet and leave room for peaks.
// The limiter catches transients between measurements.
export function speechGain(samples: Float32Array, volume = 1) {
  let power = 0,
    peak = 0
  for (const s of samples) {
    power += s * s
    peak = Math.max(peak, Math.abs(s))
  }
  if (!power || !volume) return 1
  const rms = Math.sqrt(power / samples.length) / volume
  if (rms < 0.004) return 1
  return Math.max(0.55, Math.min(6, 0.17 / rms, (0.92 * volume) / peak))
}

const measured = new WeakMap<HTMLMediaElement, { src: string; gain: number }>()

// Measure a short, local recording once. Do not switch gain at each syllable
// or route the first few milliseconds to a different audio device.
export async function prepareSpeech(el: HTMLMediaElement) {
  const src = el.src
  if (
    !levelingEnabled() ||
    !el.crossOrigin ||
    measured.get(el)?.src === src ||
    !/^(asset:|https?:\/\/asset\.localhost\/).*\.wav(?:$|[?#])/i.test(src)
  )
    return
  try {
    const ctx = (context ??= new AudioContext())
    if (ctx.state === 'suspended') await ctx.resume()
    if (ctx.state !== 'running' || el.src !== src) return
    const response = await fetch(src, { signal: AbortSignal.timeout(1500) })
    const bytes = Number(response.headers.get('Content-Length'))
    if (!response.ok || !bytes || bytes > 4_500_000) {
      await response.body?.cancel()
      return
    }
    const pcm = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await response.arrayBuffer())
    if (el.src !== src) return
    const gain = speechGain(pcm.getChannelData(0))
    measured.set(el, { src, gain })
    if (!chains.has(el)) chains.set(el, connect(el, ctx))
    chains.get(el)?.preset(gain)
  } catch {
    // Stream the original when decoding or measuring is unavailable.
  }
}

let context: AudioContext | undefined
const watched = new WeakSet<HTMLMediaElement>()
const chains = new WeakMap<HTMLMediaElement, ReturnType<typeof connect>>()
function connect(el: HTMLMediaElement, ctx: AudioContext) {
  const meter = ctx.createAnalyser()
  meter.fftSize = 2048
  const buffer = new Float32Array(meter.fftSize)
  const gain = ctx.createGain(),
    limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -2
  limiter.ratio.value = 20
  limiter.attack.value = 0.002
  limiter.release.value = 0.12
  limiter.knee.value = 2
  const input = ctx.createMediaElementSource(el)
  input.connect(meter).connect(gain).connect(limiter).connect(ctx.destination)
  let timer: number | undefined
  function stop() {
    window.clearInterval(timer)
    timer = undefined
    gain.gain.cancelScheduledValues(ctx.currentTime)
    gain.gain.value = 1
  }
  function preset(value: number) {
    gain.gain.cancelScheduledValues(ctx.currentTime)
    gain.gain.value = levelingEnabled() ? value : 1
  }
  let envelope = 1
  function sample() {
    if (el.paused || el.ended) {
      stop()
      return
    }
    const clip = measured.get(el)
    if (clip?.src === el.src) {
      preset(clip.gain)
      return
    }
    meter.getFloatTimeDomainData(buffer)
    const target = el.muted || !levelingEnabled() ? 1 : speechGain(buffer, el.volume)
    // Longer material has no single level. Smooth the envelope, with
    // faster attenuation than recovery. Do not boost every short pause.
    envelope += (target - envelope) * (target < envelope ? 0.45 : 0.12)
    gain.gain.setTargetAtTime(envelope, ctx.currentTime, envelope > gain.gain.value ? 0.16 : 0.035)
  }
  function start() {
    if (timer != null) return
    const clip = measured.get(el)
    if (clip?.src === el.src) preset(clip.gain)
    envelope = 1
    timer = window.setInterval(sample, 32)
  }
  for (const event of ['emptied', 'pause', 'ended', 'error']) el.addEventListener(event, stop)
  el.addEventListener('seeking', () => {
    stop()
    if (!el.paused) start()
  })
  return { start, stop, preset }
}

export function normalizePlayback(el: HTMLMediaElement) {
  if (watched.has(el)) return
  watched.add(el)
  async function activate() {
    const existing = chains.get(el)
    if (!existing && !levelingEnabled()) return
    if (
      !el.crossOrigin ||
      !el.src ||
      !/^(blob:|asset:|data:|https?:\/\/(asset\.localhost|localhost|127\.0\.0\.1)([:/]|$))/.test(el.src)
    )
      return
    try {
      const ctx = (context ??= new AudioContext())
      if (ctx.state === 'suspended') await ctx.resume()
      if (el.paused || el.error || ctx.state !== 'running') return
      let chain = chains.get(el)
      if (!chain) {
        chain = connect(el, ctx)
        chains.set(el, chain)
      }
      chain.start()
    } catch {
      // Unsupported sources stay on their native audio path.
    }
  }
  el.addEventListener('playing', activate)
  if (!el.paused) void activate()
}
export function installLeveling() {
  document.addEventListener(
    'play',
    (e) => {
      if (e.target instanceof HTMLMediaElement) normalizePlayback(e.target)
    },
    true,
  )
}
