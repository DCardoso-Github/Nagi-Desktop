import type { Card, Capture, Entry, Example } from './core'

// Only a continuous, top-level numbered sequence is safe to split. Some
// structured-content indexes have a stand-alone marker between inline tags.
const noteStart =
  /^(?:→|[［〔【\[](?:可能|補説|用法|派生|類語|語源|表記|参考|注意|慣用|関連)[］〕】\]]|〘使い分け〙)/mu
const quoteTail = /((?:「[^「」\n]+」(?:〈[^〈〉\n]+〉)?\s*)+)$/u

function withExamples(entry: Entry): Entry {
  const def = entry.definition
  const marker = def.search(noteStart)
  // A redirect on its own is the whole definition, not ancillary material.
  const start = marker > 0 && /[。！？〉」]|[a-z]{3}/iu.test(def.slice(0, marker)) ? marker : -1
  const main = start > 0 ? def.slice(0, start).trimEnd() : def
  const tail = main.match(quoteTail)
  const meaning = tail ? main.slice(0, tail.index).trimEnd() : main
  // Keep quotations used as part of an explanation, e.g. 「…」の意味。
  const split = !!tail && /[。！？》]$/u.test(meaning)
  if (!split && start <= 0) return entry
  const details = entry.details || { examples: [], notes: [], tags: [] }
  const quotes = split
    ? Array.from(tail[0].matchAll(/「[^「」\n]+」(?:〈[^〈〉\n]+〉)?/gu), (m) => ({
        text: m[0],
        lang: 'ja',
      }))
    : []
  return {
    ...entry,
    definition: split ? meaning : main,
    previousDefinition: entry.previousDefinition || def,
    details: {
      ...details,
      examples: [...details.examples, ...quotes],
      notes: start > 0 ? [...details.notes, def.slice(start).trim()] : details.notes,
    },
  }
}

export function senses(entries: Entry[]): Entry[] {
  return entries.flatMap((entry) => {
    if (entry.kind !== 'term' || entry.source.startsWith('Pixiv')) return [entry]
    const raw = entry.definition
    const blocks = Array.from(raw.matchAll(/^([1-9])\ufe0f?\u20e3(?=［)/gmu))
    if (blocks.length > 1 && blocks.every((m, i) => Number(m[1]) === i + 1)) {
      const context = raw.slice(0, blocks[0].index).trim()
      return blocks.flatMap((m, i) => {
        const section = raw.slice(m.index, blocks[i + 1]?.index).trim()
        const group = senses([
          {
            ...entry,
            ref: entry.ref + '@' + (i + 1),
            definition: section,
            images: i === blocks.length - 1 ? entry.images : undefined,
          },
        ])
        if (!i && context) group[0].heading = [context, group[0].heading].filter(Boolean).join('\n')
        return group
      })
    }
    const flattened = / · [①❶㊀] · /u.test(raw)
    const text = flattened ? raw.replace(/ · (?=[①-⑳❶-❿㊀-㊉] · )/gu, '\n').replaceAll(' · ', '') : raw
    const marks = Array.from(text.matchAll(/^[ \t　]*([①-⑳❶-❿㊀-㊉])/gmu))
    if (!marks.length) return [withExamples(entry)]
    const head = text.slice(0, marks[0].index).trim()
    if (
      marks.length < 2 ||
      head.length > 150 ||
      !['①', '❶', '㊀'].includes(marks[0][1]) ||
      !marks.every((m, i) => m[1].charCodeAt(0) === marks[0][1].charCodeAt(0) + i)
    )
      return [entry]
    const parts = marks.map((m, i) => text.slice(m.index, marks[i + 1]?.index).trim())
    if (parts.some((part) => !part.slice(1).trim())) return [entry]
    const header = head
      .split('\n')
      .filter((line) => !line.includes(entry.term) || line.includes('［名］'))
      .join('\n')
      .trim()
    const last = parts.at(-1)!
    const offset = last.search(noteStart)
    const notes = offset > 0 ? [last.slice(offset).trim()] : []
    if (notes.length) parts[parts.length - 1] = last.slice(0, offset).trimEnd()
    // Keep the old sense key when existing study cards include inline examples.
    const prefix = flattened
      ? head.match(/(?:｟[^｠]{1,12}｠|〘[^〙]{1,12}〙|（[^）]{1,14}）)$/u)?.[0] || ''
      : header
    return parts.map((part, i) => {
      const previous = [header, i === parts.length - 1 ? last : part].filter(Boolean).join('\n')
      const definition = [prefix, part].filter(Boolean).join('\n')
      return withExamples({
        ...entry,
        ref: entry.ref + '#' + (i + 1),
        definition,
        previousDefinition: !flattened && previous !== definition ? previous : undefined,
        heading: i === 0 ? head : undefined,
        prefix,
        images: i === parts.length - 1 ? entry.images : undefined,
        entryNotes: i === parts.length - 1 ? notes : [],
      })
    })
  })
}
export function entryContext(
  cap: Capture,
  entry: Entry,
  target: string,
  offset16: number,
  grammar: boolean,
) {
  const surface =
    !grammar && !cap.lookup && entry.surface && cap.sentence.startsWith(entry.surface, offset16)
      ? entry.surface
      : target
  return {
    target: surface,
    offset16,
    term: entry.term,
    reading: entry.reading || entry.term,
    kind: entry.kind === 'grammar' ? 'grammar' : 'term',
    source: entry.source,
    ref: entry.ref,
    definition: entry.definition,
    previousDefinition: entry.previousDefinition,
  }
}
export function destination(
  cards: Card[],
  examples: Example[],
  cap: Capture,
  ctx: ReturnType<typeof entryContext>,
  deck: string,
) {
  const card = cards.find(
    (c) =>
      c.deck === deck &&
      c.term === ctx.term &&
      c.reading === ctx.reading &&
      c.kind === ctx.kind &&
      c.source === ctx.source &&
      (c.definition === ctx.definition.trim() || c.definition === ctx.previousDefinition?.trim()),
  )
  const saved =
    !!card &&
    examples.some(
      (ex) =>
        ex.card === card.id &&
        ex.work === cap.work.id &&
        ex.pos === cap.pos &&
        ex.sentence === cap.sentence &&
        ex.target === ctx.target &&
        ex.offset16 === ctx.offset16,
    )
  return {
    card,
    saved,
    label: saved ? 'Exemplo salvo' : card ? 'Adicionar exemplo' : 'Adicionar cartão',
  }
}
/** Combine one source for exactly one spelling and reading, in display order. */
export function wholeArticle(items: Entry[]): Entry {
  const first = items[0]
  const body = items
    .map((e, i) => {
      const def =
        e.heading && e.prefix && e.definition.startsWith(e.prefix + '\n')
          ? e.definition.slice(e.prefix.length + 1)
          : e.definition
      const prefix = items.length > 1 && !/^[①-⑳❶-❿㊀-㊉]/u.test(def) ? i + 1 + '. ' : ''
      return [
        e.heading,
        e.details?.tags.join(' '),
        prefix + def,
        ...(e.details?.examples || []).flatMap((x) => [x.text, x.translation]),
        ...(e.details?.notes || []),
        ...(e.entryNotes || []),
      ]
        .filter(Boolean)
        .join('\n')
    })
    .join('\n\n')
  if (items.length === 1 && body === first.definition) return first
  return {
    ...first,
    ref: first.ref + '#all',
    definition: body,
    previousDefinition: undefined,
    images: items.flatMap((x) => x.images || []),
  }
}
