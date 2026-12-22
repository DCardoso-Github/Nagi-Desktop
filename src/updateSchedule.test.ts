import { expect, it, vi } from 'vitest'
import { scheduleUpdates } from './updateSchedule'

it('checks on startup, reconnect and every four hours until disabled', () => {
  vi.useFakeTimers()
  const target = new EventTarget()
  const check = vi.fn()
  const stop = scheduleUpdates(check, target)
  try {
    expect(check).not.toHaveBeenCalled()
    vi.advanceTimersByTime(8000)
    expect(check).toHaveBeenCalledTimes(1)
    target.dispatchEvent(new Event('online'))
    expect(check).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(8 * 60 * 60 * 1000)
    expect(check).toHaveBeenCalledTimes(4)
    stop()
    vi.advanceTimersByTime(8 * 60 * 60 * 1000)
    target.dispatchEvent(new Event('online'))
    expect(check).toHaveBeenCalledTimes(4)
  } finally {
    stop()
    vi.useRealTimers()
  }
})
