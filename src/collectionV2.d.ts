import type { Work, Session, Data } from './core'
export type Op = Record<string, unknown>
export function collectionSettings(settings: Data['settings']): Record<string,Op>
export function project(works: Work[], sessions: Session[], source: Record<string,Op>, settings?:Data['settings']): Pick<Data,'works'|'sessions'>
export function available(w:Work, filter:string):boolean
export function studyReady(w:Work):boolean
export function withVideoCompletion(w: Work, report?:import('./episodeChapters').Report):Work
export class Evidence {
  finishVideo(position:number,duration:number,sections?:import('./episodeChapters').Section[]):void
  constructor(w:Work)
  tick(time:number|null,elapsed:number,rate?:number):void
  visit(position:number,text:string,manga?:boolean):void
  snapshot(session:string):Op
}
export function sessionDay(session:{stamp:number; day?:string; offset?:number}):string
