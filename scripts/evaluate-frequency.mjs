// Evaluation only. Never put the three comparison sources in the product.
import { readFileSync as read } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const norm = (s) => s.trim().normalize('NFKC')
const kana = (s) => norm(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
const lookup = new Map(
  read('src/frequency.tsv', 'utf8')
    .trim()
    .split('\n')
    .map((s) => s.trim().split('\t')),
)
const words = new Map(
  JSON.parse(read('src/study-reference.txt', 'utf8')).words.map(([, w, r]) => [norm(w), kana(r)]),
)
const root = process.argv[2] || '.tools'
for (const file of ['bccwj.tsv', 'cejc.tsv', 'jiten.csv']) {
  const buf = read(root + '/' + file)
  console.log(file, createHash('sha256').update(buf).digest('hex'))
  const ref = new Map()
  for (const row of buf.toString().split(/\r?\n/).slice(1)) {
    const csv = file.endsWith('.csv')
    const [a, r, b] = row.split(csv ? ',' : '\t', 3)
    if (!b) continue
    const term = norm(csv ? a : b),
      rank = Number(csv ? b : a),
      reading = kana(r)
    if (!Number.isInteger(rank) || rank < 1 || !reading || !term) continue
    const old = ref.get(term)
    // Keep only one unambiguous reading and best rank per spelling.
    if (old === null) continue
    ref.set(
      term,
      old && reading !== old.reading ? null : { reading, rank: Math.min(old?.rank ?? Infinity, rank) },
    )
  }
  for (const group of ['JLPT', 'external']) {
    let total = 0,
      found = 0
    const paired = new Map()
    for (const [w, x] of ref) {
      if (!x) continue
      if (group === 'JLPT' ? words.get(w) !== x.reading : words.has(w) || x.rank > 20000) continue
      total++
      const n = Number(lookup.get(w))
      if (!n) continue
      found++
      if (!paired.has(n) || paired.get(n).rank > x.rank) paired.set(n, { w, rank: x.rank })
    }
    const data = [...paired].sort(([a], [b]) => a - b)
    assert(data.length > 100)
    let ok = 0,
      discordant = 0
    for (let i = 0; i < data.length; i++)
      for (let j = i + 1; j < data.length; j++) {
        const delta = data[j][1].rank - data[i][1].rank
        if (delta > 0) ok++
        if (delta < 0) discordant++
      }
    const extremes = data
      .map(([n, x]) => [x.w, n, x.rank, Math.abs(Math.log(n / x.rank))])
      .sort((a, b) => b[3] - a[3])
      .slice(0, 5)
      .map((v) => v.slice(0, 3))
    console.log(
      JSON.stringify({
        group,
        found,
        total,
        lemmas: data.length,
        pairs: ok + discordant,
        agreement: ((100 * ok) / (ok + discordant)).toFixed(2),
        extremes,
      }),
    )
  }
}
