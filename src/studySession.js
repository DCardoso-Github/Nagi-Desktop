// A checkpoint can only reorder the current scheduler output. It can never
// bring back a suspended card, undo a grade or bypass a daily limit.
export function resumeQueue(queue, checkpoint, now) {
  if (!checkpoint || new Date(checkpoint.time).toDateString() !== new Date(now).toDateString()) return
  const index = queue.findIndex(c => c.id === checkpoint.id &&
    c.reps === checkpoint.reps && c.deck === checkpoint.deck)
  if (index < 0) return
  if (!index) return queue
  return [queue[index], ...queue.slice(0, index), ...queue.slice(index + 1)]
}

export function recordResult(totals, name, grade) {
  const result = new Map(totals)
  const { answers = 0, again = 0 } = result.get(name) || {}
  result.set(name, { answers: answers + 1, again: again + Number(grade === 1) })
  return result
}

export function queueTitle(size, eligible, pending) {
  if (pending) return pending.toLocaleString('pt-BR') + (pending === 1 ? ' cartão disponível' : ' cartões disponíveis')
  if (!size) return 'Baralho vazio'
  return eligible ? 'Limite ou adiamento ativo' : 'Revisão em dia'
}
