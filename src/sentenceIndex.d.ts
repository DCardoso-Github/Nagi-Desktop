type Word = { term: string; reading?: string; kind?: string; sense?:string; known?: boolean }
type Lexeme = Occurrence & {end:number;lemma:string;term:string;reading?:string;sense:string|null;ambiguous:boolean;alternatives:{term:string;surface:string}[]}
export function lexicalScanner(entries:Word[]):(text:string,add:(match:Lexeme)=>void)=>void
export type Knowledge = {
  scan:ReturnType<typeof lexicalScanner>
  signature:string
  state: (term: string, reading?: string) => 'new' | 'known' | 'uncertain'
  analyze: (text: string, unknown: Set<string>, known: Set<string>, onWord?: (term:string, familiar:boolean)=>void) => void
}
type Occurrence = { at: number; surface: string }
export type Sentence = { body: string; line: number; hit?: Occurrence }
export type Ranked<T = Sentence> = T & Occurrence & {
  byReading: boolean; plusOne: boolean; known: number; unknown: string[]; score: number; reason:string
}
export function knowledge(words: Word[]): Knowledge
export function searchStem(term: string): string
export function readingAlias(word: Word): string
export function wordForms(surface: string): string[]
export function occurrence(sentence: string, term: string, kind?:string): Occurrence | undefined
export function rankSentences<T extends Sentence>(rows: T[], target: Word, index: Knowledge, alias?: string): Ranked<T>[]
