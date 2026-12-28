import type { Data } from './core'
import { decodeStudy, deckTiming, scheduleDefaults, type DeckTiming } from './studySync'

const prefix = 'nagi.15.personal.deck-options.'
type Source = {name: string; timing: DeckTiming}

// Queue preferences and the FSRS override inherit independently.
export function timingSource(deck: string): Source | undefined {
  try {
    for (let name = deck; name; name = parentDeck(name)) {
      const row = decodeStudy(localStorage.getItem(prefix + name)) as {timing?: unknown} | null
      const timing = deckTiming(row?.timing)
      if (timing) return {name, timing}
    }
  } catch { /* Storage unavailable. The scheduler still has its default. */ }
}

export function parentDeck(deck: string) {
  return deck.slice(0, Math.max(0, deck.lastIndexOf('::')))
}

export function defaultTiming(db: Data): DeckTiming {
  const row = decodeStudy(db.settings.find(s=>s.key==='review.schedule')?.value)
  return deckTiming({...scheduleDefaults,...(typeof row==='object' ? row : {})}) || deckTiming(scheduleDefaults)!
}

// Keep the lightweight Home projection in sync without loading card text in JavaScript.
export function retentionTargets() {
  const targets: Record<string, number> = Object.create(null)
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      const deck = key.slice(prefix.length)
      const source = timingSource(deck)
      if (source?.name === deck) targets[deck] = source.timing.retention
    }
  } catch { /* No overrides available */ }
  return targets
}
