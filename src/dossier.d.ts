import type { Work } from './core'
export function identify(w: Work): {
  key: string
  display: string
  season: number
  known: boolean
  absolute: number
  part: number
  video: boolean
  name: string
}
export function sameFamily(w: Work, a: Work): boolean
