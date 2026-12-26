// Shared by the reader and the dictionary on Windows and Android. Keep offsets
// in the original string: card highlighting uses UTF-16, even after emoji.
const kana = s => (s || '').trim().normalize('NFKC')
  .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
const endings = new Map()
function rule(surface, ending) {
  let group = endings.get(surface.slice(-1))
  if (!group) endings.set(surface.slice(-1), group = [])
  group.push([surface, ending])
}
for (const [end, polite, negative, past, connective] of [
  ['う','い','わ','った','って'], ['く','き','か','いた','いて'],
  ['ぐ','ぎ','が','いだ','いで'], ['む','み','ま','んだ','んで'],
  ['ぶ','び','ば','んだ','んで'], ['ぬ','に','な','んだ','んで'],
  ['す','し','さ','した','して'], ['つ','ち','た','った','って'],
  ['る','り','ら','った','って'], ['る','','','た','て'],
  ['する','し','し','した','して'],
]) {
  rule(past, end)
  rule(connective, end)
  for (const tail of ['ます','ました','ません','ませんでした','たい','たかった'])
    rule(polite + tail, end)
  for (const tail of ['ない','なかった','なくて']) rule(negative + tail, end)
}
for (const tail of ['かった','くない','くなかった','くて']) rule(tail, 'い')
for (const tail of ['行った','行って']) rule(tail, '行く')
for (const tail of ['来た','来て','来ない','来ます','来ました']) rule(tail, '来る')
for (const group of endings.values()) group.sort((a,b) => b[0].length - a[0].length)

export function wordForms(surface) {
  const out = [surface]
  for (const [suffix, end] of endings.get(surface.slice(-1)) || []) {
    if (surface.endsWith(suffix) && (surface.length > suffix.length || end.length > 1))
      out.push(surface.slice(0, -suffix.length) + end)
  }
  return out
}

export function searchStem(term) {
  if (term.endsWith('する')) return term.slice(0,-2) || 'し'
  return term.length > 1 && /[うくぐむぶぬすつるい]$/u.test(term) ? term.slice(0,-1) : term
}

export function readingAlias({term,reading}) {
  const alias = kana(reading)
  return alias !== term && /^[ぁ-ゖー]{2,}$/u.test(alias) ? alias : ''
}

// Test complete forms, never just a stem (e.g. 食べ物 is not 食べる).
export function occurrence(sentence, term) {
  if (!term) return
  const stem = searchStem(term)
  const literal = sentence.indexOf(term)
  if (literal >= 0) return { surface:term, at:literal }
  if (term === stem) return
  for (let at = sentence.indexOf(stem); at >= 0; at = sentence.indexOf(stem, at + stem.length)) {
    for (let n = Math.min(sentence.length-at, stem.length+8); n > stem.length; n--) {
      const surface = sentence.slice(at, at+n)
      if (wordForms(surface).includes(term)) return {surface, at}
    }
  }
}

const functionWords = new Set('は が に を へ と の で も から まで より や か ね よ な ぞ さ し だけ です ます でし まし だ た て ない ん だっ でしょ う'.split(' '))
const lexical = /[\p{L}\p{N}]/u
const fallback = /[\p{Script=Han}々]+|[\p{Script=Katakana}ー]+|[\p{Script=Hiragana}]+|[\p{L}\p{N}]+/gu

export function knowledge(words) {
  const lexicon = new Map()
  for (const word of words) {
    if (!word.term || (word.kind && word.kind !== 'term')) continue
    const spelling = word.term.normalize('NFKC')
    let readings = lexicon.get(spelling)
    if (!readings) lexicon.set(spelling, readings = new Map())
    const reading = kana(word.reading || word.term)
    readings.set(reading, word.known || readings.get(reading) || false)
  }
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ja', {granularity:'word'}) : null
  function state(term, reading) {
    const readings = lexicon.get(term.normalize('NFKC'))
    if (!readings) return 'new'
    if (reading && readings.has(kana(reading))) return readings.get(kana(reading)) ? 'known' : 'new'
    if (reading) return 'uncertain'
    if (readings.size > 1) return [...readings.values()].every(Boolean) ? 'known' : 'uncertain'
    return readings.values().next().value ? 'known' : 'new'
  }
  function analyze(text, unknown, known, onWord) {
    const tokens = segmenter ? segmenter.segment(text) : text.matchAll(fallback)
    let end = 0
    for (const token of tokens) {
      const at = token.index, raw = token.segment || token[0]
      if (at < end || !lexical.test(raw)) continue
      let match
      for (let n = Math.min(16,text.length-at); n >= raw.length; n--) {
        const surface = text.slice(at,at+n)
        if (!lexicon.has(surface) && !endings.has(surface.slice(-1))) continue
        const forms = wordForms(surface).filter(x => lexicon.has(x))
        if (!forms.length) continue
        const term = forms[0]
        if (functionWords.has(raw) && n === raw.length) break
        // A single inflection can belong to multiple verbs (買った, etc.).
        const ambiguous = term !== surface && new Set(forms).size > 1
        match = {term, ambiguous}
        end = at+n
        break
      }
      if (!match && functionWords.has(raw)) continue
      const term = match?.term || raw
      const familiar = !match?.ambiguous && state(term) === 'known'
      onWord?.(term, familiar)
      if (familiar) known.add(term)
      else unknown.add(term)
    }
  }
  return {state, analyze}
}

export function rankSentences(rows, target, index, alias = '') {
  const list = []
  const status = index.state(target.term, target.reading)
  for (const row of rows) {
    const sentence = row.body
    if (!sentence || sentence.length > 2000) continue
    const direct = row.hit || occurrence(sentence,target.term)
    const hit = direct || occurrence(sentence,alias)
    if (!hit || !hit.surface || !sentence.startsWith(hit.surface,hit.at)) continue
    const unknown = new Set(), known = new Set()
    index.analyze(sentence.slice(0,hit.at), unknown, known)
    index.analyze(sentence.slice(hit.at+hit.surface.length), unknown, known)
    unknown.delete(target.term)
    known.delete(target.term)
    // A kana-only match can represent a homophone. Let the reader decide.
    const byReading = !direct
    const plusOne = !byReading && !target.uncertain && target.state !== 'Dominado' &&
      status === 'new' && !unknown.size && known.size > 0
    const size = Array.from(sentence).length
    const score = (plusOne ? 1000 : 0) - (byReading ? 50 : 0) - unknown.size*30 -
      (known.size+unknown.size === 0 ? 100 : 0) - Math.min(80,Math.abs(size-18)) / 4
    list.push({...row, ...hit, byReading, unknown:[...unknown], known:known.size, plusOne, score})
  }
  return list.sort((a,b) => b.score-a.score)
}
