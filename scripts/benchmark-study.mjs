// node scripts/benchmark-study.mjs · synthetic, read-only data in memory
import { build } from 'esbuild'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
const { outputFiles } = await build({
  stdin: {
    contents: "export {orderNew} from './src/deckOptions'; export {analyze} from './src/reviewAnalysis'",
    resolveDir: process.cwd(),
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
})
const { analyze, orderNew } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const day = 86400000,
  now = Date.UTC(2026, 11, 25, 15)
function run(n, name, fn) {
  const samples = []
  fn()
  for (let i = 0; i < 30; i++) {
    const start = performance.now()
    fn()
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  console.log(n, name, { median: (samples[14] + samples[15]) / 2, p95: samples[28] })
}
for (const n of [50, 8000, 20000]) {
  const cards = Array.from({ length: n }, (_, i) => ({
    id: 'card' + i,
    term: String(i),
    kind: 'term',
    deck: 'A',
    level: 'N' + ((i % 5) + 1),
    created: i,
    frequency: ((i * 31) % 80000) + 1,
    reps: 0,
  }))
  const reviews = Array.from({ length: 5 * n }, (_, i) => {
    const stamp = now - Math.floor(i / n) * day - 1
    const previous = i >= n * 4 ? 0 : stamp - day
    const reviewMeta = JSON.stringify({
      at: stamp,
      targetAt: stamp,
      previous,
      previousDue: stamp,
      model: 'fsrs7',
      instant: 'sm113-int8',
      new: !previous,
      offset: 0,
      fsrs: 0.92,
      rwkv: 0.87,
    })
    return {
      stamp,
      id: String(i),
      grade: i % 11 === 0 ? 1 : 3,
      duration: 3000,
      card: cards[i % n].id,
      reviewMeta,
    }
  })
  run(n, 'orderNew', () =>
    assert.equal(orderNew(cards, { newOrder: 'jlpt', newTie: 'frequency' }, now).length, n),
  )
  const selection = JSON.stringify(cards.map((c) => c.id))
  run(n, 'selection', () => {
    const ids = new Set(JSON.parse(selection))
    assert.equal(cards.filter((c) => ids.has(c.id)).length, n)
  })
  run(n, 'analysis', () => assert.equal(analyze(cards, reviews, 0, now).pairs.length, n * 4))
}
