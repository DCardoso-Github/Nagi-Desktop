// node scripts/frequency.mjs [path to ja-frequency-2026.tsv.gz]
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const raw = read(process.argv[2] || '.tools/ja-frequency-2026.tsv.gz')
assert.equal(
  createHash('sha256').update(raw).digest('hex'),
  'e3b279559ea7f276fd2d1c5410755be654177734e5d249e1dd03eef0581ea67d',
)
const lines = gunzipSync(raw).toString().trim().split(/\r?\n/).slice(1)
assert.equal(lines.length, 80000)
const norm = (s) => s.normalize('NFKC').trim()
const readings = new Map()
const words = JSON.parse(read('src/study-reference.txt')).words
for (const [, term, reading] of words) {
  const set = readings.get(term) || new Set()
  set.add(reading)
  readings.set(term, set)
}
const ranks = new Map()
for (const [i, line] of lines.entries()) {
  const [rank, lemma, , variants = ''] = line.split('\t')
  assert.equal(Number(rank), i + 1)
  for (const term of [lemma, ...variants.split(',')].map(norm).filter(Boolean)) {
    ranks.set(term, ranks.has(term) && ranks.get(term) !== rank ? '' : rank)
  }
}
// A shared spelling cannot identify a particular reading in these cases.
for (const [term, set] of readings) if (set.size > 1) ranks.delete(term)
for (const w of [
  '生',
  '上',
  '下',
  '中',
  '角',
  '方',
  'はし',
  'ハシ',
  'かみ',
  'あめ',
  'いる',
  'きる',
  'あう',
  'みる',
  'はな',
  'あける',
  '今日',
  '明日',
  '昨日',
  '一日',
  '人気',
  '大人',
  '市場',
])
  ranks.delete(w)
const rows = [...ranks].filter(([, v]) => v)
const lookup = new Map(rows)
assert.equal(lookup.get('分かる'), lookup.get('わかる'))
assert.notEqual(lookup.get('箸'), lookup.get('橋'))
assert(!lookup.has('生'))
write('src/frequency.tsv', rows.map(([key, value]) => key + '\t' + value).join('\n') + '\n')
for (const level of ['N5', 'N4', 'N3', 'N2', 'N1', 'all']) {
  const group = words.filter((w) => w[0] === level || level === 'all')
  console.log(level, group.filter((w) => lookup.has(norm(w[1]))).length, group.length)
}
console.log('Forms', rows.length)
