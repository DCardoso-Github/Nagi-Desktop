import type { Data, Work } from './core'
import type { Story } from './franchises.js'
export type Tile = {
  work: Work
  ids: string[]
  title: string
  badge: string
  format: string
  drill: boolean
  stamp: number
  origin: string
  cover: Work
  place: string
}
type Entry = {
  family: { title: string; id: string; formats: Set<string> }
  part: Story['parts'][number]
  story: Story
}
export function catalogGrid(
  works: Work[],
  sessions: Data['sessions'],
  settings?: Data['settings'],
): {
  get(id: string): Entry | undefined
  collection(list: Work[], combine?: boolean): Tile[]
  editions(id: string, format?: string): Tile[]
}
export function partLabel(meta?: Entry): string
export type Range = { page: number; pages: number; start: number; end: number }
export function rangeFor(length: number, page: number, capacity: number): Range
export function layoutFor(
  width: number,
  height: number,
  compact?: boolean,
): { columns: number; rows: number; capacity: number; landscape: boolean }
export function pager(root: HTMLElement, range: Range, go: (p: number) => void): void
export function progressOf(w: Work): number
