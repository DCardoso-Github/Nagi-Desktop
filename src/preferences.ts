import { useState } from 'react'
import { setting } from './jlpt'
import type { Data } from './core'
export function movePreferences(db: Data, old: string, name: string) {
  const root = 'nagi.15.' + (setting(db, 'showcase') === '1' ? 'demo.' : 'personal.')
  const moved = (s: string) => (s === old || s.startsWith(old + '::') ? name + s.slice(old.length) : s)
  const key = root + 'deck-options.'
  for (const item of Object.keys(localStorage)) {
    if (!item.startsWith(key)) continue
    const dest = key + moved(item.slice(key.length))
    if (dest === item) continue
    localStorage.setItem(dest, localStorage.getItem(item)!)
    localStorage.removeItem(item)
  }
  const pins: { seed?: string; label: string }[] = JSON.parse(
    localStorage.getItem(root + 'pins') || '[]',
  )
  for (const p of pins)
    if (p.seed?.match(/^(deck|start):/)) {
      p.label = moved(p.label)
      p.seed = p.seed.split(':')[0] + ':' + p.label
    }
  localStorage.setItem(root + 'pins', JSON.stringify(pins))
  const last = localStorage.getItem('nagi.deck')
  if (last) localStorage.setItem('nagi.deck', moved(last))
}
export function usePreference<T>(db: Data, name: string, initial: T): [T, (value: T) => void] {
  const key = 'nagi.15.' + (setting(db, 'showcase') === '1' ? 'demo.' : 'personal.') + name
  const [, render] = useState(0)
  let current = initial
  try {
    const raw = localStorage.getItem(key)
    if (raw !== null) current = JSON.parse(raw)
  } catch {}
  return [
    current,
    (value) => {
      if(value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(value))
      render((t) => t + 1)
    },
  ]
}
