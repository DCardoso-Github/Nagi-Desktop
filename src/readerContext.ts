import type { Cue } from './core'

export type Passage={index:number;body:string;time?:number}
export function normalized(text:string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g,k=>String.fromCharCode(k.charCodeAt(0)-96))
    .replace(/\s+/gu,'')
}

export function passageIndex(rows:Passage[]) {
  return rows.filter(row=>row.body.trim()).map(row=>({...row,key:normalized(row.body)}))
}

export function findPassages(rows:ReturnType<typeof passageIndex>,query:string,before:number) {
  const needle=normalized(query)
  return needle ? rows.filter(row=>row.key.includes(needle))
    : rows.filter(row=>row.index<before).slice(-2)
}

// A recap must end at the current position, even during a gap between subtitles.
export function recapWindow(at:number) {
  return {s:Math.max(0,at-30),e:Math.max(0,at)}
}
export function passageCursor(cues:Cue[],at:number) {
  const next=cues.findIndex(c=>c.e>at)
  return next<0?cues.length:next
}

// Use the leading edge of the viewport for vertical (right-to-left) and
// horizontal text. A paragraph longer than the viewport can span two pages.
export function visibleParagraph(rects:DOMRect[],view:DOMRect,vertical:boolean) {
  const extent=vertical?view.width:view.height
  const probe=Math.min(36,extent*.15)
  let chosen=-1,best=Infinity
  rects.forEach((r,i)=>{
    const start=vertical?view.right-r.right:r.top-view.top
    const end=vertical?view.right-r.left:r.bottom-view.top
    if(end<=0||start>=extent)return
    const distance=Math.max(0,start-probe,probe-end)
    if(distance<best){chosen=i;best=distance}
  })
  return chosen
}
