export type Job = { id: string; file: string; online: boolean; mal?: number; anilist?: number; episode?: number }
export type Mark = { type: 'op' | 'ed' | 'recap'; start: number; end: number; source: 'file' | 'aniskip' | 'estimate' | 'personal' }
export type Section = { label: string; type: string; start: number; end: number; source: string }
export type Report = { duration?: number; original?: Section[]; marks: Mark[]; sections?: Section[]; issue?: 'file' | 'network' }
export function activeChapter(marks: Mark[], time: number): Mark | undefined
export function chapterName(type: Mark['type']): string
export function createChapterIndex(
  invoke: (name: string, args: object) => Promise<unknown>,
  storage: Storage,
): {
  history(job: Job): Promise<Report>
  read(job: Job): Report | undefined
  analyze(job: Job, force?: boolean): Promise<Report>
  observe(jobs: Job[]): void
  subscribe(fn: () => void): () => void
}
