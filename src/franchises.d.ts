import type { Data, Work } from './core'
export type Story = {
  key:string
  title:string
  format:string
  family:string
  axis:string
  grouped:boolean
  items:Work[]
  parts:{work:Work;title:string;season:number;number:number}[]
  related:{work:Work;title:string;format:string}[]
}
export function storyIndex(works:Work[],settings?:Data['settings']):Map<string,Story>
export function storyFor(w:Work,works:Work[],settings?:Data['settings']):Story
export function resumeOf(items:Work[]):Work
export function volumeFile(path:string):{number:number;title:string;directory:string;folder:string}|undefined
export function subdivisions(story:Story,linked:Set<string>):{key:string;title:string;ids:Set<string>}[]
