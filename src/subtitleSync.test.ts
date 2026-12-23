import { expect, it } from 'vitest'
import { adjacentCue } from './subtitleSync'
it('navigates timed audio across gaps, simultaneous captions and missing lines',()=>{
  const rows = [{s:2,e:4},undefined,{s:8,e:10},{s:8,e:10},{s:12,e:14}]
  expect(adjacentCue(rows,9,-1)).toBe(0)
  expect(adjacentCue(rows,9,1)).toBe(4)
  expect(adjacentCue(rows,6,-1)).toBe(0)
  expect(adjacentCue(rows,6,1)).toBe(2)
  expect(adjacentCue(rows,2,-1)).toBe(-1)
  expect(adjacentCue(rows,12,1)).toBe(-1)
})
import { alignSubtitles, speechIntervals, mapTime, syncKey, type Span } from './subtitleSync'
const sample: Span[] = Array.from({length:180},(_,i) => {
  const start = 24 + i*6 + (i*i%19)/6
  return [start, start + 0.7 + (i*13%23)/10]
})
it.each([[1,5.76],[1,-9.82],[24/25,2],[1001/960,-4.5],[1000/1001,0]])('matches rate %s and offset %s', async (rate,offset) => {
  const other: Span[] = sample.map(([s,e]) => [s*rate+offset, e*rate+offset])
  const sync = await alignSubtitles(sample, other.filter((_,i)=>i%11!==0))
  expect(sync.rate).toBe(rate)
  expect(sync.offset).toBeCloseTo(offset,1)
  expect(mapTime(sample[179][0],sync)).toBeCloseTo(other[179][0],1)
})
it('separates sources, detects speech across micro-pauses, ignores noise and rejects silence', async ()=>{
  const levels = Array(25*1120).fill(18)
  for(const [s,e] of sample) levels.fill(67,Math.round((s+4)*25),Math.round((e+4)*25))
  for(let i=0;i<levels.length;i+=17) levels[i]=18
  const sync = await alignSubtitles(sample,speechIntervals(levels))
  expect(sync.offset).toBeCloseTo(4,1)
  expect(syncKey('w',0,sample)).not.toEqual(syncKey('w',1,sample))
  expect(syncKey('w',0,sample)).not.toEqual(syncKey('w',0,sample.slice(1)))
  await expect(alignSubtitles(sample,speechIntervals(Array(200).fill(10)))).rejects.toThrow()
})
