export type Totals = Map<string, {answers:number; again:number}>
type Candidate = {id:string; reps:number; deck:string}
export function resumeQueue<T extends Candidate>(queue:T[], checkpoint:(Candidate & {time:number}) | undefined, now:number):T[]|undefined
export function recordResult(totals:Totals, name:string, grade:number):Totals
export function queueTitle(size:number, eligible:boolean, pending:number):string
