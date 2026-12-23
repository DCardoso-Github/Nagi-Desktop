import { expect, it } from 'vitest'
import { cleanSubtitle, phrases } from './japaneseCaption'
import { parseSubs } from './core'
import { joinedCues } from './subtitleRange'

it('cleans a split word, ruby, tags and leftover speaker punctuation before capture',()=>{
  const cue=parseSubs('1\n00:00:01,000 --> 00:00:03,000\n）確かに 公主の<ruby>健康<rt>けんこう</rt></ruby>を考えると外に出る機\n会を増やしたほうが いいと思います')[0]
  expect(cue.body).toBe('確かに公主の健康を考えると外に出る機会を増やしたほうがいいと思います')
  expect(phrases(cue.body).some(s=>s.includes('機会'))).toBe(true)
  expect(cleanSubtitle('Keep &amp; preserve\nEnglish words.')).toBe('Keep & preserve English words.')
  expect(cleanSubtitle('（声）「今日は　いい日！」')).toBe('（声）「今日はいい日！」')
})
it('never writes wrapping characters or shifts UTF-16 targets when joining cues',()=>{
  const rows=['🌊今日は「いい天気！」','𠮷田さん、健康ですか？'].map((body,i)=>({body,s:i,e:i+1}))
  const span=joinedCues(rows,{anchor:0,edge:1})!
  const parts=phrases(span.cue.body)
  expect(parts.join('')).toBe(span.cue.body)
  expect(parts.every(p=>!/[（「『]$/u.test(p)&& !/^[、。！？）」』]/u.test(p))).toBe(true)
  expect(parts.join('').slice(span.offsets[1]+rows[1].body.indexOf('健康'))).toBe('健康ですか？')
})
