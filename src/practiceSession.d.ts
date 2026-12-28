export function sessionEstimate(
  reviews: import('./core').Data['reviews'],
  now: number,
  size: number,
): string
export type Mode = 'listen' | 'shadow' | 'write' | 'reinforce'
export const activities: Record<Mode, [string, string]>
export function lastPractice(): { mode: Mode; clip: string; retry?: boolean } | undefined
export function remember(mode: Mode, clip?: string, retry?: boolean): void
export function difficultClips(): Set<string>
export function rateClip(previous: Set<string>, id: string, again: boolean): Set<string>
export function sampleError(sentence: string, file?: File): string
