// Shared offline practice. Only a graded review can change a card's schedule.
export function reinforcement(cards, reviews, deck = '', includeHard = false) {
  const byCard = new Map()
  for (const review of reviews) {
    if (!(review.grade >= 1 && review.grade <= 4)) continue
    const prior = byCard.get(review.card)
    if (!prior || prior.stamp < review.stamp) byCard.set(review.card,review)
  }
  const list = []
  for (const card of cards) {
    if (card.suspended || card.kind !== 'term' || !card.term || !card.reading) continue
    if (deck && card.deck !== deck && !card.deck?.startsWith(deck+'::')) continue
    const last = byCard.get(card.id)
    if (last?.grade === 1 || (includeHard && last?.grade === 2))
      list.push({card,grade:last.grade,stamp:last.stamp})
  }
  return list.sort((a,b)=>a.grade-b.grade || b.stamp-a.stamp)
}

export function alreadyAttached(examples, card, work, sentence, position) {
  return examples.some(e=>e.card===card && e.work===work && e.sentence===sentence &&
    Math.abs(e.pos-position)<0.001)
}

export function pauseLength(duration, rate) {
  if (!Number.isFinite(duration) || duration<=0) return 2
  return Math.min(30,Math.max(1,duration / (rate>0 ? rate : 1)))
}

const units = s=>Array.from(s.normalize('NFKC').toLowerCase()
  .replace(/[ァ-ヶ]/gu,c=>String.fromCharCode(c.charCodeAt(0)-96))
  .replace(/[\p{P}\p{Z}\s]/gu,''))
export const canDictate = text=> {
  const n=units(text).length
  return n>0 && n<=400
}

// Align individual edits so an omitted kana doesn't mark the whole suffix wrong.
// Report written differences, not a judgement about possible alternative spellings.
function compare(expected, typed) {
  const lines = Array.from({length:expected.length+1},()=>new Uint16Array(typed.length+1))
  for (let i=0;i<=expected.length;i++) lines[i][0]=i
  for (let j=1;j<=typed.length;j++) lines[0][j]=j
  for (let i=1;i<=expected.length;i++) {
    for (let j=1;j<=typed.length;j++)
      lines[i][j]=Math.min(lines[i-1][j]+1, lines[i][j-1]+1,
        lines[i-1][j-1]+Number(expected[i-1]!==typed[j-1]))
  }
  let i=expected.length, j=typed.length
  const edits=lines[i][j], parts=[]
  while (i || j) {
    const same=i && j && expected[i-1]===typed[j-1]
    if (i && j && lines[i][j]===lines[i-1][j-1]+Number(!same)) {
      parts.push({answer:typed[--j],expected:expected[--i],wrong:!same})
    } else if (i && lines[i][j]===lines[i-1][j]+1) {
      parts.push({answer:'',expected:expected[--i],wrong:true})
    } else parts.push({answer:typed[--j],expected:'',wrong:true})
  }
  return {edits,parts:parts.reverse()}
}

export function checkDictation(ex, card, answer) {
  const typed=units(answer)
  if (!canDictate(ex.sentence) || !typed.length || typed.length>400) return null
  const literal=compare(units(ex.sentence),typed)
  // Only substitute the selected, uninflected occurrence with its own reading.
  const {sentence,target,offset16}=ex
  if (!literal.edits || !target || target!==card.term || !Number.isInteger(offset16) ||
      offset16<0 || !sentence.startsWith(target,offset16) || !/^[ぁ-ゖァ-ヶー]+$/u.test(card.reading||'')) return literal
  const alternate=units(sentence.slice(0,offset16)+card.reading+sentence.slice(offset16+target.length))
  if (alternate.length>400) return literal
  const reading=compare(alternate,typed)
  return reading.edits<literal.edits ? reading : literal
}
