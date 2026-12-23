export type Span = [number, number]
export function adjacentCue(rows: ({s:number;e:number}|undefined)[], time:number, direction:number): number
export type Timing = { offset: number; rate: number; score: number; strong: boolean }
export function speechIntervals(levels: number[]): Span[]
export function alignSubtitles(source: Span[], reference: Span[], cancelled?: () => boolean): Promise<Timing>
export function syncKey(work: string, track: string | number, spans: Span[]): string
export function readSync(key: string): Timing | null
export function mapTime(seconds: number, sync: Timing | null): number
export function syncSummary(sync: Timing): string
