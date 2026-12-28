import type { Work } from './core'
export function paintStills(
  root: HTMLElement,
  works: Work[],
  fetchFrame: (work: Work, time: number) => Promise<string>,
): () => void

export function stillTime(work: import('./core').Work, fallback?:number): number

export function partProgress(work: Work, seconds?: number): number
export function previewFrame(work: Work, time: number, fetchFrame: (work: Work, time: number) => Promise<string>): Promise<string>
export function partLayout(width: number, height: number, book?: boolean): {columns: number; capacity: number}
