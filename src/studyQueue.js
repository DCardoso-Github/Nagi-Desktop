import { rankSentences, lexicalScanner } from './sentenceIndex.js'

export function termScanner(levels) {
  const scan=lexicalScanner(levels)
  return (sentence,add)=>scan(sentence,match=>{
    if (!match.items.length || (match.term.length===1 && !/[\p{Script=Han}\p{Script=Katakana}]/u.test(match.term))) return
    add({...match,level:[...new Set(match.items.map(x=>x.level))].join(' / ')})
  })
}

// Always include both edges of the visible range, even in very long books.
export function spread(rows,limit) {
  if (rows.length<=limit) return rows
  return Array.from({length:limit},(_,i)=>rows[Math.round(i*(rows.length-1)/(limit-1))])
}

// Count different lines, not repetitions inside a single subtitle. Shortlist
// before evaluating context, which needs another segmentation of each line.
export function suggestions(hits, sentences, through, goal, knowledge) {
  const shortlist = []
  for (const hit of hits) {
    if (hit.kind !== 'term' || hit.state !== 'Sem cartão' || !hit.reading || !hit.places) continue
    const places = hit.places.filter(p=>p.line<=through && sentences[p.line]?.length<=2000 &&
      p.surface && sentences[p.line].startsWith(p.surface,p.at))
    const count = new Set(places.map(p=>p.line)).size
    if (!count || knowledge.state(hit.term, hit.reading) !== 'new') continue
    const onTarget = !!goal && hit.level.split(' / ').includes(goal)
    const score = Math.min(6, Math.log2(count)*2) + (onTarget ? 3 : 0)
    shortlist.push({hit, places, count, onTarget, score})
  }
  const order = (a,b) => b.score-a.score || a.places[0].line-b.places[0].line ||
    a.places[0].at-b.places[0].at
  return shortlist.sort(order).slice(0,40).map(item=>{
    const rows = spread([...new Map(item.places.map(p=>[p.line,p])).values()],64).map(p=>({body:sentences[p.line],line:p.line,hit:p}))
    const best = rankSentences(rows,item.hit,knowledge)[0]
    const score = item.score + (best.plusOne ? 4 : 0) - Math.min(3,best.unknown.length)*0.5
    return {...item, best, score}
  }).sort(order).slice(0,5)
}

// Practice is read-only. Prefer the actual missed example, then other
// recordings of that card. A subsequent successful review clears priority.
export function listeningQueue(cards, examples, reviews, deck = '', mistakesOnly = false) {
  const active = new Map(cards.filter(c=>!c.suspended && (!deck || c.deck === deck ||
    c.deck?.startsWith(deck+'::'))).map(c=>[c.id,c]))
  const last = new Map()
  for (const r of reviews) {
    if (active.has(r.card) && (!last.has(r.card) || last.get(r.card).stamp < r.stamp))
      last.set(r.card, r)
  }
  const queue = []
  for (const ex of examples) {
    const card = active.get(ex.card)
    if (!card || !ex.voice || !ex.sentence?.trim()) continue
    const review = last.get(ex.card)
    const missed = review?.grade === 1
    if (mistakesOnly && !missed) continue
    const priority = missed ? (review.example === ex.id ? 2 : 1) : 0
    queue.push({card, ex, missed, priority, stamp:review?.stamp || 0})
  }
  return queue.sort((a,b)=>b.priority-a.priority || b.stamp-a.stamp || b.ex.created-a.ex.created)
}
