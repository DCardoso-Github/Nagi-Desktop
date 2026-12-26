import type { Work } from './core'
export function identify(w: Work): {
  base:Partial<import('./identity').Candidate>
  key: string
  display: string
  season: number
  known: boolean
  absolute: number
  part: number
  chapter: boolean
  video: boolean
  name: string
}
export function sameFamily(w: Work, a: Work): boolean
