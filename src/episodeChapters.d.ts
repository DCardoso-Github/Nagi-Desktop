export type Job = { id: string; file: string; online: boolean; mal?: number; episode?: number }
export type Mark = { type: 'op' | 'ed'; start: number; end: number; source: 'file' | 'aniskip' }
export type Report = { marks: Mark[]; issue?: 'file' | 'network' }
export function activeChapter(marks: Mark[], time: number): Mark | undefined
export function chapterName(type: Mark['type']): string
export function createChapterIndex(
  invoke: (name: string, args: object) => Promise<unknown>,
  storage: Storage,
): {
  read(job: Job): Report | undefined
  analyze(job: Job, force?: boolean): Promise<Report>
  observe(jobs: Job[]): void
  subscribe(fn: () => void): () => void
}
