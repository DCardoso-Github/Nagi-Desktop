type Word = { term: string; reading?: string; kind?: string; known?: boolean }
export type Knowledge = {
  state: (term: string, reading?: string) => 'new' | 'known' | 'uncertain'
  analyze: (text: string, unknown: Set<string>, known: Set<string>, onWord?: (term:string, familiar:boolean)=>void) => void
}
type Occurrence = { at: number; surface: string }
export type Sentence = { body: string; line: number; hit?: Occurrence }
export type Ranked<T = Sentence> = T & Occurrence & {
  byReading: boolean; plusOne: boolean; known: number; unknown: string[]; score: number
}
export function knowledge(words: Word[]): Knowledge
export function searchStem(term: string): string
export function readingAlias(word: Word): string
export function wordForms(surface: string): string[]
export function occurrence(sentence: string, term: string): Occurrence | undefined
export function rankSentences<T extends Sentence>(rows: T[], target: Word, index: Knowledge, alias?: string): Ranked<T>[]
