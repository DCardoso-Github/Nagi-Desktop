import type { Data, Work } from './core'
import { collections } from './series'
import { eligible } from './reviewQueue'

export const indicators = [
  'Meta de imersão',
  'Sequência',
  'Revisões',
  'Atividade semanal',
  'Respostas hoje',
  'Novos cartões',
] as const
export type Indicator = (typeof indicators)[number]
export type Pin = { label: string; tab: string; seed: string }
export const defaultMetrics: Indicator[] = indicators.slice(0, 4)
export function matchesSection(w: Work, which: string) {
  if (which === 'Todas') return true
  if (which === 'Mangás') return w.kind === 'Mangá'
  if (which === 'Novels') return w.kind === 'Novel'
  if (which === 'Áudio') return w.kind === 'Escuta' || !!w.linkedAudio || !!w.narrated
  return !['Novel', 'Mangá', 'Escuta'].includes(w.kind)
}
export function reviewTotals(db: Data, now: number) {
  let due = 0,
    fresh = 0
  for (const card of db.cards)
    if (eligible(card, db.instant, now)) {
      if (card.reps > 0) due++
      else fresh++
    }
  return { due, fresh }
}
export function dashboardLists(db: Data) {
  const last = new Map<string, number>()
  for (const s of db.sessions)
    if (!s.manual || Number(s.seconds) > 0) last.set(s.work, Math.max(last.get(s.work) ?? 0, s.stamp))
  const when = (w: Work) => last.get(w.id) ?? 0
  const groups = collections(db.works, db.settings).map((series) => {
    const current = series.items
      .filter((w) => w.status === 'Em andamento' && when(w) > 0)
      .sort((a, b) => when(b) - when(a))[0]
    const newest = series.items.reduce((a, b) => ((a.added ?? 0) >= (b.added ?? 0) ? a : b))
    return {
      series,
      current,
      newest,
      viewed: series.items.filter(w=>when(w)>0).sort((a,b)=>when(b)-when(a))[0],
      update:
        !!current &&
        newest.id !== current.id &&
        (newest.added ?? 0) > when(current) &&
        !when(newest) &&
        newest.id !== current.linkedAudio,
    }
  })
  return {
    viewed: groups.filter(x => x.viewed).sort((a,b)=>when(b.viewed)-when(a.viewed))
      .map(x=>({...x, current:x.viewed, update:false})),
    arrivals: groups.filter(x=>x.newest.added && !!x.newest.path)
      .sort((a,b)=>b.newest.added!-a.newest.added!).map(x=>({...x,current:undefined,update:false})),
    ongoing: groups.filter((x) => x.current).sort((a, b) => when(b.current!) - when(a.current!)),
    recent: groups
      .filter(
        (x) => !x.current && !!x.newest.added && !when(x.newest) && x.newest.status !== 'Concluída',
      )
      .sort((a, b) => b.newest.added! - a.newest.added!),
  }
}
export type Route = { tab: string; seed: string }
export function lateral(from: Route, to: Route) {
  if (from.tab !== to.tab) return false
  if (from.tab === 'Biblioteca') {
    const level = (q: string) =>
        q.startsWith('id:') ? 'work' : q.startsWith('franchise:') ? 'franchise' : q.startsWith('pasta:') ? 'folder' : 'collection'
    return level(from.seed) === level(to.seed)
  }
  return ['Cartões', 'Configurações'].includes(from.tab)
}
export function choosePin(pins: Pin[], pin: Pin) {
  const same = (p: Pin) => p.label === pin.label
  return pins.some(same) ? pins.map((p) => (same(p) ? pin : p)) : [...pins, pin]
}
export function shiftItem<T>(items: T[], index: number, step: number) {
  const next = [...items]
  if (index + step >= 0 && index + step < items.length)
    next.splice(index + step, 0, ...next.splice(index, 1))
  return next
}
