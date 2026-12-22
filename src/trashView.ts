export type Kind = 'card' | 'deck' | 'work'
export type Sort = 'new' | 'old' | 'name'
export type Item = {
  kind: Kind
  id: string
  name: string
  reading: string
  deck: string
  batch: string
  stamp: number
  amount: number
}

const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase()
export const itemKey = (r: Item) => r.kind + '/' + r.id

// Never include both a deleted deck and one of its children in a batch action.
export function trashView(list: Item[], tab: Kind | 'all', query: string, order: Sort, batch?: string) {
  const term = normalize(query)
  const matches = (r: Item) => !term || normalize([r.name, r.reading, r.deck].join(' ')).includes(term)
  const parents = new Set(list.filter(r => r.kind === 'deck' && matches(r)).map(r => r.id))
  const rows = list.filter(r => {
    if (batch && r.batch !== batch) return false
    if (tab === 'all') {
      if (r.batch && parents.has(r.batch)) return false
    } else if (r.kind !== tab) return false
    return matches(r)
  })
  const collator = new Intl.Collator('ja', {numeric:true, sensitivity:'base'})
  return rows.sort((a,b) => {
    if (order !== 'name') {
      if ((a.stamp > 1) !== (b.stamp > 1)) return a.stamp > 1 ? -1 : 1
      if (a.stamp !== b.stamp) return (a.stamp-b.stamp)*(order==='new'?-1:1)
    }
    return collator.compare(a.name,b.name)
  })
}
