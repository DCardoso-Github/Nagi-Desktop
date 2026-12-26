import type {Entry} from './core'
export function profileRows<T extends Entry>(rows:T[],profile:string):T[]
export function preferences(storage:Storage):{profile:string;recall:boolean}
