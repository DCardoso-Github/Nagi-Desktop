export type Study=Record<string,{updated:number,value:unknown}>
export function normalizeStudy(key:string,value:unknown):unknown
export function mergeStudy(...sets:unknown[]):Study
export function decodeStudy(value:unknown):unknown
export const scheduleDefaults:Record<string,boolean|number>
export type DeckTiming={retention:number;retry:number;maximum:number}
export function deckTiming(value:unknown):DeckTiming|undefined
