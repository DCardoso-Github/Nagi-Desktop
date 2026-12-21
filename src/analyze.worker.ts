import { inspect } from './language'
self.onmessage = ({ data }) => {
  const hits = inspect(data.lines, data.levels, data.patterns, [])
  const terms = hits.filter((x) => x.kind === 'term')
  self.postMessage({
    terms: terms.length,
    tokens: terms.reduce((n, x) => n + x.count, 0),
    grammar: hits.length - terms.length,
    kanji: new Set((data.lines as string[]).join('').match(/\p{Script=Han}/gu) || []).size,
    words: terms.map((x) => [x.term, x.reading, x.count]),
  })
}
