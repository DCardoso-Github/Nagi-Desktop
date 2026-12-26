import type { Work } from './core'
export function paintStills(
  root: HTMLElement,
  works: Work[],
  fetchFrame: (work: Work, time: number) => Promise<string>,
): () => void
