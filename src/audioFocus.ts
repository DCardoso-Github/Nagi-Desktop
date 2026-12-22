import { listen } from '@tauri-apps/api/event'
import { isTauri } from '@tauri-apps/api/core'
import { call } from './core'
import type { Transport } from './Mpv'

type Player = Transport & { pauseAndWait?: () => Promise<void> }
type Lease = { key: string; player: Player; suspended: boolean; preview: boolean; cleanup?: () => void }
const leases = new Map<Player, Lease>()
const byKey = (key: string) => Array.from(leases.values()).find((l) => l.key === key)
const send = (op: string, key: string, data: object = {}) => call('audioFocus', { op, key, ...data })
let ready: Promise<unknown> | undefined
function connect() {
  return (ready ??= Promise.all([
    listen<string>('nagi-yield', async ({ payload: key }) => {
      const lease = byKey(key)
      const playing = !!lease && !lease.player.paused
      if (lease) {
        lease.suspended = true
        const p = lease.player
        if (p.pauseAndWait) await p.pauseAndWait()
        else p.pause()
        if (lease.preview) {
          lease.cleanup?.()
          leases.delete(p)
        }
      }
      await send('ack', key, { playing })
    }),
    listen<string>('nagi-resume', async ({ payload: key }) => {
      const lease = byKey(key)
      if (!lease || (lease.player instanceof HTMLMediaElement && !lease.player.isConnected)) {
        await send('release', key)
        return
      }
      lease.suspended = false
      try {
        await lease.player.play()
      } catch {
        release(lease.player)
      }
    }),
  ]))
}
function release(p: Player) {
  const lease = leases.get(p)
  if (!lease) return
  lease.cleanup?.()
  leases.delete(p)
  void send('release', lease.key).catch(() => {})
}
export function pauseMedia(p?: Player | null) {
  if (!p) return
  p.pause()
  release(p)
}
export function finished(p: Player) {
  if (!leases.get(p)?.suspended) release(p)
}
export async function playMedia(p: Player, preview = false, manualRelease = false) {
  if (!isTauri()) return p.play()
  const key = crypto.randomUUID()
  const lease: Lease = { key, player: p, suspended: false, preview }
  if (leases.has(p)) pauseMedia(p)
  leases.set(p, lease)
  try {
    await connect()
    if (leases.get(p) !== lease) return
    await send('claim', key, { preview })
    if (leases.get(p) !== lease) {
      await send('release', key)
      return
    }
    if (p instanceof HTMLMediaElement && !manualRelease) {
      const end = () => {
        if (leases.get(p) === lease) finished(p)
      }
      const events = ['ended', 'error', 'emptied']
      events.forEach((name) => p.addEventListener(name, end))
      lease.cleanup = () => events.forEach((name) => p.removeEventListener(name, end))
    }
    if (!lease.suspended) await p.play()
  } catch (e) {
    if (leases.get(p) === lease) release(p)
    throw e
  }
}
export async function creditedTime(reading: boolean, elapsed: number) {
  return isTauri() ? call<number>('audioFocus', { op: 'tick', reading, elapsed }) : reading ? elapsed : 0
}
