export function sessionEstimate(
  reviews: import('./core').Data['reviews'],
  now: number,
  size: number,
): string
export type Mode = 'listen' | 'shadow' | 'write' | 'reinforce'
export const activities: Record<Mode, [string, string]>
export function lastPractice(): { mode: Mode; clip: string } | undefined
export function remember(mode: Mode, clip?: string): void
export function sampleError(sentence: string, file?: File): string
