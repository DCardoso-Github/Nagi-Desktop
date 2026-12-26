import type {Transport} from './Mpv'
import type {Cue,Work} from './core'
export function checkpoint(media:Transport|null,selection?:number[]):Work['playback']
export function restoreRange(cues:Cue[],selection?:number[]):{anchor:number;edge:number}|undefined
