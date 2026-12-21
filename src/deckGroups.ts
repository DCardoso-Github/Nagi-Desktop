import type { Card, Data, Example } from './core'

// An example identifies its source media. Only the card owns deck membership.
function build(db: Data) {
  const examplesByCard = new Map<string, Example[]>()
  for (const e of db.examples) {
    const group = examplesByCard.get(e.card) ?? []
    group.push(e)
    examplesByCard.set(e.card, group)
  }
  const groups = new Map<string, Set<Card>>()
  for (const item of db.settings)
    if (item.key.startsWith('learn:deck:')) groups.set(item.key.slice(11), new Set())
  const membership = new Map<string, string[]>()
  for (const card of db.cards) {
    const names = [card.deck]
    membership.set(card.id, names)
    for (const name of names) {
      if (!name) continue
      const group = groups.get(name) ?? new Set<Card>()
      group.add(card)
      groups.set(name, group)
    }
  }
  return {
    groups,
    names: [...groups.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })),
    membership,
    examples(card: Card, deck: string, work: string) {
      if (deck && card.deck !== deck) return []
      return (examplesByCard.get(card.id) || []).filter((e) => !work || e.work === work)
    },
  }
}

const index = new WeakMap<Data, ReturnType<typeof build>>()
export function deckGroups(db: Data) {
  const groups = index.get(db) ?? build(db)
  index.set(db, groups)
  return groups
}
