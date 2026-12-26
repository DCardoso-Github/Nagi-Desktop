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
// Index compound endings once. Match whole surfaces, even when ICU splits
// a potential, passive or causative verb into several auxiliary tokens.
const auxiliary = ['る','た','て','ない','なかった','なくて','ます','ました','ません','ませんでした','ている','ていた']
for (const [end, potential, negative] of [
  ['う','え','わ'],['く','け','か'],['ぐ','げ','が'],['す','せ','さ'],['つ','て','た'],
  ['ぬ','ね','な'],['ぶ','べ','ば'],['む','め','ま'],['る','れ','ら']
]) {
  for (const ending of auxiliary) {
    rule(potential+ending,end)
    rule(negative+'れ'+ending,end)
    rule(negative+'せ'+ending,end)
    rule(negative+'せられ'+ending,end)
    if (end!=='す') rule(negative+'され'+ending,end)
  }
}
for (const ending of auxiliary) {
  for (const stem of ['られ','させ','させられ']) rule(stem+ending,'る')
  for (const stem of ['でき','され','させ','させられ']) rule(stem+ending,'する')
  for (const stem of ['来られ','来させ','来させられ']) rule(stem+ending,'来る')
}
for (const tail of ['いる','いた','いない','いなかった','います','いました','しまう','しまった']) {
  for (const [form, end] of [['いて','く'],['いで','ぐ'],['して','す'],['して','する'],['って','う'],
    ['って','つ'],['って','る'],['んで','む'],['んで','ぬ'],['んで','ぶ'],['て','る'],['来て','来る'],['行って','行く']])
    rule(form+tail,end)
}
// A reversed suffix trie avoids trying every ending on every character.
const suffixes = new Map()
for (const group of endings.values()) for (const [surface,end] of group) {
  let node=suffixes
  for (let i=surface.length-1;i>=0;i--) {
    if (!node.has(surface[i])) node.set(surface[i],new Map())
    node=node.get(surface[i])
  }
  if (!node.has('')) node.set('',new Set())
  node.get('').add(end)
}

export function wordForms(surface) {
  const out=new Set([surface])
  let node=suffixes
  for (let i=surface.length-1;i>=0;i--) {
    node=node.get(surface[i])
    if (!node) break
    for (const end of node.get('') || []) {
      if (i || end.length>1) out.add(surface.slice(0,i)+end)
    }
  }
  return [...out]
}

export function searchStem(term) {
  if (term.endsWith('する')) return term.slice(0,-2) || 'し'
  return term.length > 1 && /[うくぐむぶぬすつるい]$/u.test(term) ? term.slice(0,-1) : term
}

export function readingAlias({term,reading}) {
  const alias = kana(reading)
  return alias !== term && /^[ぁ-ゖー]{2,}$/u.test(alias) ? alias : ''
}

const han = /[\p{Script=Han}々]/u
const lexical = /[\p{L}\p{N}]/u
const functionWords = new Set('は が に を へ と の で も から まで より や か ね よ な ぞ さ し だけ です ます でし まし だ た て ない ん だっ でしょ う'.split(' '))
const fallback = /[\p{Script=Han}々]+|[\p{Script=Katakana}ー]+|[\p{Script=Hiragana}]+|[\p{L}\p{N}]+/gu
function embedded(text, at, surface) {
  return surface.length===1 && han.test(surface) &&
    (han.test(text[at-1]||'') || han.test(text[at+1]||''))
}

// Analysis and vocabulary search never count a character inside a compound.
// A deliberate kanji lookup can request that character separately.
export function occurrence(sentence, term, kind='term') {
  if (!term) return
  const stem = searchStem(term)
  for(let at=sentence.indexOf(term);at>=0;at=sentence.indexOf(term,at+term.length))
    if (kind==='kanji' || !embedded(sentence,at,term)) return {surface:term,at}
  if (term===stem) return
  for (let at=sentence.indexOf(stem);at>=0;at=sentence.indexOf(stem,at+stem.length)) {
    for(let n=Math.min(sentence.length-at,stem.length+12);n>stem.length;n--) {
      const surface=sentence.slice(at,at+n)
      if (wordForms(surface).includes(term)) return {surface,at}
    }
  }
}

// The same lexical contract is used by coverage, occurrences and study picks.
// Sense is deliberately null unless the source supplies a unique sense.
export function lexicalScanner(entries) {
  const lexicon=new Map(), heads=new Set()
  for (const entry of entries) {
    if (!entry.term || (entry.kind && entry.kind!=='term')) continue
    const term=entry.term.normalize('NFKC')
    if (!lexicon.has(term)) lexicon.set(term,[])
    lexicon.get(term).push(entry)
    heads.add(term[0])
  }
  const segmenter=typeof Intl.Segmenter==='function' ? new Intl.Segmenter('ja',{granularity:'word'}) : null
  function lookup(text,at,min) {
    if (!heads.has(text[at].normalize('NFKC'))) return
    const alternatives=[]
    let end=at
    while(end<text.length && end-at<24 && lexical.test(text[end])) end++
    for(let n=end-at;n>=min;n--) {
      const surface=text.slice(at,at+n)
      if(embedded(text,at,surface)) continue
      const normalized=surface.normalize('NFKC')
      if (!lexicon.has(normalized) && !endings.has(normalized.slice(-1))) continue
      const forms=wordForms(normalized).filter(x=>lexicon.has(x))
      for(const term of forms) alternatives.push({term,surface})
    }
    if(!alternatives.length) return
    const {term,surface}=alternatives[0], items=lexicon.get(term)
    if (functionWords.has(surface) && surface===term) return
    const ambiguous=term!==surface && alternatives.some(x=>x.surface===surface && x.term!==term)
    const readings=new Set(items.map(x=>x.reading).filter(Boolean))
    const senses=new Set(items.map(x=>x.sense).filter(Boolean))
    return {at,end:at+surface.length,surface,term,lemma:term,items,ambiguous,alternatives,
      reading:!ambiguous && readings.size===1 ? [...readings][0] : undefined,
      sense:!ambiguous && senses.size===1 ? [...senses][0] : null}
  }
  return function scan(text,add) {
    const tokens=segmenter ? segmenter.segment(text) : text.matchAll(fallback)
    let consumed=0
    for(const token of tokens) {
      const raw=token.segment || token[0], stop=token.index+raw.length
      if (!lexical.test(raw)) continue
      let at=Math.max(consumed,token.index)
      while(at<stop) {
        const match=lookup(text,at,segmenter ? stop-at : 1)
        if (match) {
          add(match)
          at=match.end
        } else {
          // Without ICU a script run can contain several words or start
          // halfway through a verb. Resume at the next plausible boundary.
          let end=stop
          if (!segmenter) for (let i=at+1;i<stop;i++) {
            if (heads.has(text[i]) || functionWords.has(text[i])) {end=i;break}
          }
          const surface=text.slice(at,end)
          if(!functionWords.has(surface)) add({term:surface,lemma:surface,at,end,surface,
            items:[],alternatives:[],sense:null,reading:undefined,ambiguous:false})
          at=end
        }
      }
      consumed=Math.max(consumed,at)
    }
  }
}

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
  const scan=lexicalScanner(words)
  function state(term, reading) {
    const readings = lexicon.get(term.normalize('NFKC'))
    if (!readings) return 'new'
    if (reading && readings.has(kana(reading))) return readings.get(kana(reading)) ? 'known' : 'new'
    if (reading) return 'uncertain'
    if (readings.size > 1) return [...readings.values()].every(Boolean) ? 'known' : 'uncertain'
    return readings.values().next().value ? 'known' : 'new'
  }
  function analyze(text, unknown, known, onWord) {
    scan(text, match=>{
      const {term,ambiguous}=match
      const familiar=!ambiguous && state(term)==='known'
      onWord?.(term,familiar,match)
      if (familiar) known.add(term)
      else unknown.add(term)
    })
  }
  const signature=JSON.stringify([typeof Intl.Segmenter,...lexicon.keys()])
  return {state, analyze, scan, signature}
}

export function rankSentences(rows, target, index, alias = '') {
  const list = []
  const status = index.state(target.term, target.reading)
  for (const row of rows) {
    const sentence = row.body
    if (!sentence || sentence.length > 2000) continue
    const direct = row.hit || occurrence(sentence,target.term,target.kind)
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
    const clean = !/[�♪♫]|[「『][^」』]*$|[…、]$/u.test(sentence)
    const reason=plusOne ? "Só o termo alvo é novo" : byReading ? "Leitura possível" : known.size ? known.size+" termo(s) familiares no contexto" : "Pouco contexto familiar"
    list.push({...row, ...hit, reason, byReading, unknown:[...unknown], known:known.size, plusOne, score:score+(clean?3:0)})
  }
  return list.sort((a,b) => b.score-a.score)
}
