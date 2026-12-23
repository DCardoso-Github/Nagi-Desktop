// JLREQ §3.1 and Appendix C. Keep layout hints out of dictionary input,
// saved sentences, clipboard text and UTF-16 selection offsets.
const jp = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々〆ー]/u
const noEnd = /[（〔［｛〈《「『【〖〘〚‘“(\[{]$/u
const noStart = /^[）〕］｝〉》」』】〗〙〛’”)\]}、。，．！？：；?!,.:;％%‰℃々〻ゝゞヽヾ・ーぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰ-ㇿｧ-ｯｰ\u3099\u309a]/u
const paired = /^[…‥―—]/u
const entities = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', lrm:'', rlm:'' }

export function cleanSubtitle(value) {
  const raw = value.replace(/<br\s*\/?>|\\[Nn]/gi,'\n')
    .replace(/\\h/g,' ')
    .replace(/\{\\[^}]*\}/g,'')
    .replace(/<(rt|rp)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<\/?[a-z][^>]*>|<\d{2}:[\d:.]+>/gi,'')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(all,k)=>{
      if (k[0]!=='#')return Object.prototype.hasOwnProperty.call(entities,k) ? entities[k] : all
      const n=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1))
      return n>0 && n<=0x10ffff && !(n>=0xd800 && n<=0xdfff) ? String.fromCodePoint(n) : all
    })
    .normalize('NFC')
    .replace(/[\uFEFF\u200B\u200E\u200F\u2060\u202A-\u202E]/g,'')
    .replace(/\s+/gu,' ').trim()
  if (!jp.test(raw)) return raw
  // Leftovers from stripped speaker labels. Keep meaningful pairs and quotes.
  return raw.replace(/^[)）]+\s*(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}「『])/u,'')
    .replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー。、！？」』]) (?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー「『（])/gu,'')
    .replace(/ (?=[、。！？：；」』）])/gu,'').replace(/([（「『]) /gu,'$1')
}

const tokenizer=typeof Intl.Segmenter==='function'? new Intl.Segmenter('ja',{granularity:'word'}) : null
const particles=/^(?:は|を|に|と|が|も|の|へ|で|から|まで|や|って|ね|よ|か|て|た|てい|した|れ|ます|です|ない|いる|だ|な|ん)$/u
export function phrases(value) {
  if(!value || !jp.test(value) || value.length>2000) return [value]
  const words=tokenizer?Array.from(tokenizer.segment(value),s=>s.segment):
    value.match(/\p{Script=Han}{1,5}|[\p{Script=Katakana}ー]{1,7}|[A-Za-z0-9]+|./gu)||[value]
  const result=[]
  for(const word of words) {
    const prior=result[result.length-1]||''
    const bind=prior && !/\s/u.test(word) && !/\s$/u.test(prior) && (
      noEnd.test(prior) || noStart.test(word) || paired.test(word) && prior.endsWith(word[0]) ||
      (particles.test(word) && prior.length+word.length<=7) ||
      (/\p{Script=Han}$/u.test(prior) && /^\p{Script=Han}/u.test(word) && prior.length+word.length<=4) ||
      (/[0-9０-９]$/u.test(prior) && /^[0-9０-９年月日時分秒人巻話回本]/u.test(word)))
    if(bind)result[result.length-1]+=word
    else result.push(word)
  }
  return result
}

/** Keep the selected occurrence, including after supplementary characters.
 * Measure the cleaned prefix so removed spaces are not counted. */
export function correctCaption(value, word, offset16) {
  const sentence = cleanSubtitle(value)
  const target = cleanSubtitle(word)
  if (!sentence || !target) return null
  const start = offset16 >= 0 && value.startsWith(word,offset16) ? offset16 : value.indexOf(word)
  const anchor = start < 0 ? 0 : cleanSubtitle(value.slice(0,start)).length
  let best = -1
  for(let i=sentence.indexOf(target);i>=0;i=sentence.indexOf(target,i+1)){
    if(best < 0 || Math.abs(i-anchor) < Math.abs(best-anchor)) best = i
  }
  return best < 0 ? null : {sentence,target,offset16:best}
}
