// Current inventory is independent of today's limits and the filtered queue.
export function deckStats(cards,reviews,now){
  const counts=[0,0,0,0,0], ids=new Set()
  for(const c of cards){
    ids.add(c.id)
    const interval=c.last_review>0 && c.due>c.last_review
      ? (c.due-c.last_review)/86400000 : c.stability
    const stage=c.suspended?4:!c.reps?0:c.stability<1?1:interval>=21?3:2
    counts[stage]++
  }
  const midnight=new Date(now).setHours(0,0,0,0)
  const start=new Date(midnight)
  start.setDate(start.getDate()-29)
  let today=0, answers=0, correct=0
  for(const r of reviews){
    if(!ids.has(r.card) || !(r.stamp>=+start && r.stamp<=now))continue
    if(r.stamp>=midnight)today++
    answers++
    if(r.grade>1)correct++
  }
  return {counts,today,answers,correct}
}
