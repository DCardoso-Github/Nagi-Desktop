import { finished } from './audioFocus'
import { levelingEnabled } from './leveling'
import { listen } from '@tauri-apps/api/event'
import { call, notifyError } from './core'
export type Transport = Pick<
  HTMLMediaElement,
  'currentTime' | 'duration' | 'pause' | 'play' | 'paused' | 'volume' | 'muted' | 'playbackRate'
>
type Notice = { key: string; name: string; value: number | boolean | string }
export class Mpv implements Transport {
  readonly key = crypto.randomUUID()
  duration = 0
  paused = true
  private position = 0
  private level = 1
  private silent = false
  private rate = 1
  private ended = false
  private disposed = false
  private off?: () => void
  private queue: Promise<unknown> = Promise.resolve()
  constructor(
    private id: string,
    private report: (error: string) => void,
    private change: (v: Mpv) => void,
  ) {}
  private send(op: string, value?: unknown, extra?: object) {
    const run = this.queue.then(() => call('mpv', { key: this.key, op, value, ...extra }))
    this.queue = run.catch(() => {})
    return run
  }
  private set(op: string, value: unknown) {
    if (!this.disposed) void this.send(op, value).catch((e) => this.report(notifyError(e)))
  }
  async start(track: number, time: number, level: number, filter: string) {
    this.position = time
    this.off = await listen<Notice>('mpv-state', ({ payload: p }) => {
      if (p.key !== this.key || this.disposed) return
      switch (p.name) {
        case 'closed':
          finished(this)
          this.report('O mpv foi encerrado. Reabra a obra ou use o modo de compatibilidade.')
          return
        case 'time-pos':
          this.position = Number(p.value)
          break
        case 'duration':
          this.duration = Number(p.value)
          break
        case 'pause':
          this.paused = !!p.value
          break
        case 'eof-reached':
          this.ended = !!p.value
          if (this.ended) {
            this.paused = true
            finished(this)
          }
          break
        default:
          return
      }
      this.change(this)
    })
    if (this.disposed) {
      this.off()
      return
    }
    await this.send('start', null, { id: this.id, time, track, filter, normalize:levelingEnabled() })
    this.volume = level
  }
  close() {
    this.disposed = true
    this.off?.()
    void this.send('stop').catch(() => {})
  }
  track(n: number) {
    return this.send('track', n)
  }
  filter(name: string) {
    return this.send('filter', name)
  }
  frame() {
    return call<string>('mpv', { op: 'frame', key: this.key, id: this.id, time: this.position })
  }
  get currentTime() {
    return this.position
  }
  set currentTime(t: number) {
    this.position = Math.max(0, t)
    this.ended = false
    this.set('time', this.position)
  }
  get volume() {
    return this.level
  }
  set volume(v: number) {
    this.level = v
    this.set('volume', v)
  }
  get muted() {
    return this.silent
  }
  set muted(v: boolean) {
    this.silent = v
    this.set('muted', v)
  }
  get playbackRate() {
    return this.rate
  }
  set playbackRate(v: number) {
    this.rate = v
    this.set('speed', v)
  }
  async pauseAndWait() {
    this.paused = true
    this.change(this)
    await this.send('pause', true)
  }
  pause() {
    if (!this.disposed) {
      this.paused = true
      this.set('pause', true)
      this.change(this)
    }
  }
  async play() {
    if (this.ended) this.currentTime = 0
    await this.send('pause', false)
    this.paused = false
  }
}
