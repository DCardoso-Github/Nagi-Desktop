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

import {correctCaption} from './japaneseCaption.js'
it('preserva a segunda ocorrência e os deslocamentos UTF-16 nos cartões',()=>{
  const text='）𠮷田は 練習を終え、午後の\n練習です。'
  expect(correctCaption(text,'練習',text.lastIndexOf('練習'))).toEqual({
    sentence:'𠮷田は練習を終え、午後の練習です。', target:'練習', offset16:'𠮷田は練習を終え、午後の'.length
  })
  expect(correctCaption('機\n会を作る','機\n会',0)?.target).toBe('機会')
  expect(correctCaption('またね！','失敗',0)).toBeNull()
})

it('removes speaker labels with nested readings before joining, preserving dialogue',()=>{
  const raw = '（砂藤(さとう)） だー！動くな死ぬって！ （峰田（みねた）） やだもう！ （峰田） こいつ動く！'
  const sentence='だー！動くな死ぬって！やだもう！こいつ動く！'
  expect(cleanSubtitle(raw)).toBe(sentence)
  expect(correctCaption(raw,'動く',raw.lastIndexOf('動く'))).toEqual({sentence,target:'動く',offset16:sentence.lastIndexOf('動く')})
  expect(cleanSubtitle('【ナレーション】昔々…\n（爆豪(ばくごう)） うっせえな')).toBe('昔々… うっせえな')
  expect(cleanSubtitle('（先生）今日は健康（けんこう）です。')).toBe('今日は健康（けんこう）です。')
  for (const s of ['（東京）は大都市だ。','（本当）かな？','（もう帰りたい）','（砂藤）','（2+3）を計算','（笑）そうだね','（砂藤（さとう）だよ！']) expect(cleanSubtitle(s)).toBe(s)
})
