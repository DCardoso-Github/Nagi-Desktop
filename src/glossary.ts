import type { Entry } from './core'

export type RubyPart = { base: string; kana?: string }
const isKana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u
export function rubyParts(term: string, reading: string): RubyPart[] {
  const plain = [{ base: term }]
  if (!term || !reading || term === reading || !isKana.test(reading) || !/\p{Script=Han}/u.test(term))
    return plain
  const group = [{ base: term, kana: reading }]
  const runs = term.match(/[\p{Script=Han}々ヶ]+|[^\p{Script=Han}々ヶ]+/gu) || []
  if (runs.length > 12 || reading.length > 60) return group
  // Only assign furigana to a kanji run if its boundaries are unambiguous.
  let start = 0
  const result: RubyPart[] = []
  for (let i = 0; i < runs.length; i++) {
    const base = runs[i]
    if (!/[\p{Script=Han}々ヶ]/u.test(base)) {
      if (!reading.startsWith(base, start)) return group
      result.push({ base })
      start += base.length
      continue
    }
    const tail = runs[i + 1]
    const end = !tail
      ? reading.length
      : i + 2 === runs.length
        ? reading.length - tail.length
        : reading.indexOf(tail, start + 1)
    if (end <= start || (tail && i + 2 < runs.length && reading.indexOf(tail, end + 1) >= 0))
      return group
    result.push({ base, kana: reading.slice(start, end) })
    start = end
  }
  return start === reading.length ? result : group
}

// Older dictionary archives store markup as plain text. Never interpret imported HTML.
export function dictionaryText(value: string) {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/&lt;(?=\/?[a-z])/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<rp\b[^>]*>[^<]*<\/rp>/gi, '')
    .replace(/<rt\b[^>]*>\s*([^<>]+?)\s*<\/rt>/gi, '（$1）')
    .replace(/<br\b[^>]*>|<\/(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\/?>/gi, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    // A few grammar archives also include site navigation and ad placeholders.
    .replace(/^[ \t]*\(adsbygoogle\s*=\s*window\.adsbygoogle\b.*$/gim, '')
    .replace(/^[ \t]*(?:·[ \t]*)?(?:nihongo kyoushi|edewakaru) link[ \t·]*$/gim, '')
    .replace(/^[ \t]*(?:https?:\/\/)?(?:www\.)?google\.com\/search\?.*$/gim, '')
    .replace(/^[ \t]*(?:https?:\/\/|www\.|(?:[\w-]+\.)+[\w-]+\/)\S+[ \t]*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Keep the raw entry and its reference untouched. These transformations are
// for presentation only, including old indexes with flattened inline tags.
export function glossary(e: Entry) {
  let text = dictionaryText(e.definition) || e.definition.trim()
  if (/[\p{Script=Han}\p{Script=Hiragana}]/u.test(text)) {
    if (e.source.startsWith('Pixiv')) {
      const bits = text.split(' · ')
      const i = bits.findIndex((x) => x.includes('。') && x.length > 5)
      if (i > 0 && i < 24 && bits[0].startsWith('←'))
        text = bits.slice(i).concat(bits.slice(0, i)).join(' · ')
      text = text.replaceAll(' · ', '　')
    } else {
      text = text.replace(/ · (?=[①-⑳❶-❿㊀-㊉])/gu, '\n').replace(/ · /gu, '')
    }
  }
  const lines = text
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
  const first = lines[0] || ''
  if (lines.length > 1 && first.length <= 60 && first.includes(e.term) && /【.*】$/.test(first))
    lines.shift()
  let tag = ''
  if (
    lines.length > 1 &&
    /^(?:［[^］]{1,14}］|〘[^〙]{1,14}〙|｟[^｠]{1,14}｠|（[^）]{1,14}）)$/u.test(lines[0])
  )
    tag = lines.shift()!.slice(1, -1)
  let body = lines.join('\n')
  const mark = body.match(/^([①-⑳❶-❿㊀-㊉])\s*(?=\S)/u)
  if (mark) body = body.slice(mark[0].length)
  return {
    tag,
    number: mark
      ? mark[1].charCodeAt(0) - (mark[1] >= '㊀' ? 0x327f : mark[1] >= '❶' ? 0x2775 : 0x245f)
      : 0,
    body,
  }
}
export function formLabel(surface: string, term: string) {
  if (term === surface) return ''
  if (/れてきた$/.test(surface)) return 'Passiva · てくる · passado'
  if (/れていた$/.test(surface)) return 'Passiva · ている · passado'
  if (/れている$/.test(surface)) return 'Passiva · ている'
  if (/れる$/.test(surface)) return 'Forma れる'
  if (/ませんでした$/.test(surface)) return 'Passado negativo formal'
  if (/ました$/.test(surface)) return 'Passado formal'
  if (/なかった$/.test(surface)) return 'Passado negativo'
  if (/(?:ない|ません)$/.test(surface)) return 'Negativo'
  if (/ます$/.test(surface)) return 'Forma polida'
  if (/(?:た|だ)$/.test(surface)) return 'Passado'
  if (/(?:て|で)$/.test(surface)) return 'Forma て'
  return ''
}

// Give the main text priority over the popup when space around the anchor
// is tight. A wide popup can shrink on smaller WebView windows.
export function positionPane(
  viewWidth: number,
  viewHeight: number,
  wide: boolean,
  anchor?: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  vertical = false,
) {
  const pad = 14,
    gap = 14,
    bar = 55
  const width = Math.min(viewWidth - pad * 2, wide ? 764 : 548)
  const height = Math.min(viewHeight - bar - pad, wide ? 716 : 658)
  const cx = (viewWidth - width) / 2,
    cy = bar + (viewHeight - bar - pad - height) / 2
  if (!anchor) return { width, height, left: cx, top: cy }
  const left = Math.max(pad, Math.min(anchor.left - 44, viewWidth - pad - width))
  const above = anchor.top - bar - gap,
    below = viewHeight - anchor.bottom - pad - gap
  const rightSpace = viewWidth - anchor.right - gap - pad,
    leftSpace = anchor.left - gap - pad
  const side = Math.max(leftSpace, rightSpace)
  if (!vertical || side < width) {
    if (below >= height) return { width, height, left, top: anchor.bottom + gap }
    if (above >= height) return { width, height, left, top: anchor.top - gap - height }
  }
  if (side >= width || (wide ? side >= 666 : side >= 420 && Math.max(above, below) < 495)) {
    const w = Math.min(width, side)
    const top = Math.max(bar, Math.min(anchor.top - 136, viewHeight - height - pad))
    return {
      width: w,
      height,
      left: rightSpace >= leftSpace ? anchor.right + gap : anchor.left - gap - w,
      top,
    }
  }
  if (Math.max(above, below) >= (wide ? 570 : 495)) {
    return {
      width,
      height: Math.max(above, below),
      left,
      top: below > above ? anchor.bottom + gap : bar,
    }
  }
  if (!wide && side >= 382) {
    const w = Math.min(width, side)
    return {
      width: w,
      height,
      left: rightSpace >= leftSpace ? anchor.right + gap : anchor.left - gap - w,
      top: cy,
    }
  }
  return { width, height, left: cx, top: cy }
}
