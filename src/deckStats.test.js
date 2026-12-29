import {test,expect} from 'vitest'
import {deckStats} from './deckStats.js'
test('separa coleção, suspensos e histórico do baralho, usando o intervalo para maturidade',()=>{
  const now=Date.now(),day=86400000
  const cards=[{}, {reps:1,stability:.4}, {reps:2,stability:25,due:now,last_review:now-20*day},
    {reps:3,stability:19,due:now,last_review:now-21*day},{suspended:1}].map((c,id)=>({...c,id}))
  const reviews=[{card:1,stamp:now,grade:3},{card:2,stamp:now-day,grade:1},
    {card:2,stamp:now-40*day,grade:4},{card:9,stamp:now,grade:2}]
  expect(deckStats(cards,reviews,now)).toEqual({counts:[1,1,1,1,1],today:1,answers:2,correct:1})
})
