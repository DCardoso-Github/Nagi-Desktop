import { unzipSync, strFromU8 } from 'fflate'
import { plainText } from './core'
function files(data: Uint8Array) {
  let total = 0
  return unzipSync(data, {
    filter: (f) => {
      if (!/\.(?:png|jpg|jpeg|webp|xhtml|html|htm|opf|xml|ncx|mokuro)$/i.test(f.name)) return false
      total += f.originalSize
      if (total > 512 * 1024 * 1024) throw Error('Divida o volume em arquivos menores que 512 MB.')
      return !f.name.startsWith('__MACOSX')
    },
  })
}
const resolve = (base: string, p: string) =>
  decodeURIComponent(new URL(p, 'https://local.invalid/' + base).pathname.slice(1))
export type RubyNote = { at: number; length: number; reading: string }
export type BookLayout = {
  chapters: { title: string; line: number }[]
  ruby: Record<number, RubyNote[]>
  art: Record<number, Blob[]>
}
function packageInfo(docs: Record<string, Uint8Array>) {
  function xml(name: string) {
    if (!docs[name]) throw Error('Documento não encontrado no EPUB: ' + name)
    return new DOMParser().parseFromString(strFromU8(docs[name]), 'application/xml')
  }
  const roots = Array.from(xml('META-INF/container.xml').querySelectorAll('rootfile'))
    .map((el) => el.getAttribute('full-path') || '').filter((name) => !!docs[name])
  // Open Manga Format can also declare a second, interactive JS rendition.
  const opf = roots.find((name) => /(^|\/)standard\.opf$/i.test(name)) || roots[0] || ''
  const manifest = xml(opf)
  const items = Array.from(manifest.querySelectorAll('manifest item'))
  const path = (el: Element) => resolve(opf, el.getAttribute('href') || '')
  return { xml, manifest, items, path }
}
// A spine item can repeat the book title or contain multiple chapter links.
function contents(pkg: ReturnType<typeof packageInfo>, docs: Record<string, Uint8Array>) {
  const links = new Map<string, Map<string, string>>()
  for (const item of pkg.items) {
    const nav = item.getAttribute('properties')?.split(/\s+/).includes('nav')
    if (!nav && item.getAttribute('media-type') !== 'application/x-dtbncx+xml') continue
    const from = pkg.path(item)
    if (!docs[from]) continue
    const doc = pkg.xml(from)
    const menus = Array.from(doc.querySelectorAll('nav'))
    const toc =
      menus.find((n) => n.getAttribute('epub:type') === 'toc' || n.getAttribute('role') === 'doc-toc') ||
      menus[0]
    const nodes = nav ? toc?.querySelectorAll('a[href]') : doc.querySelectorAll('navPoint')
    for (const node of Array.from(nodes || [])) {
      const href = nav
        ? node.getAttribute('href')
        : node.querySelector(':scope > content')?.getAttribute('src')
      const title = (nav ? node : node.querySelector(':scope > navLabel text'))?.textContent?.trim()
      if (!href || !title || /^[a-z]+:/i.test(href)) continue
      try {
        const page = resolve(from, href)
        const anchor = decodeURIComponent(href.split('#')[1] || '')
        const entries = links.get(page) ?? new Map<string, string>()
        if (nav || !entries.has(anchor)) entries.set(anchor, title)
        links.set(page, entries)
      } catch {
        /* Ignore malformed anchors without losing the rest of the book. */
      }
    }
  }
  return links
}
export function epub(data: Uint8Array, layout = true) {
  const docs = files(data)
  const pkg = packageInfo(docs)
  const { xml, manifest, items, path } = pkg
  const toc = layout ? contents(pkg, docs) : undefined
  const cover =
    items.find((x) => x.getAttribute('properties')?.includes('cover-image')) ??
    items.find((x) => x.id.includes('cover') && x.getAttribute('media-type')?.startsWith('image'))
  const image =
    cover && docs[path(cover)]
      ? new Blob([docs[path(cover)].slice()], { type: cover.getAttribute('media-type') || 'image/jpeg' })
      : null
  const lines: string[] = []
  const result: BookLayout = { chapters: [], ruby: {}, art: {} }
  let pending: Blob[] = []
  for (const ref of manifest.querySelectorAll('spine itemref')) {
    const item = items.find((x) => x.id === ref.getAttribute('idref'))
    if (!item) continue
    const filePath = path(item)
    const doc = xml(filePath)
    const start = lines.length
    const title = doc.querySelector('title')?.textContent?.trim()
    const ruby = new Map<Element, string>()
    if (layout)
      for (const r of doc.querySelectorAll('ruby')) {
        const rt = Array.from(r.querySelectorAll('rt'))
          .map((t) => t.textContent || '')
          .join('')
        if (rt) ruby.set(r, rt)
      }
    doc.querySelectorAll('rt,rp,style,script,head').forEach((n) => n.remove())
    const paragraphs = Array.from(doc.querySelectorAll('p,h1,h2,h3,li,blockquote')).filter(
      (p) => !p.querySelector('p,li'),
    )
    if (!paragraphs.length && doc.querySelector('body')) paragraphs.push(doc.querySelector('body')!)
    const pictures = layout ? Array.from(doc.querySelectorAll('img,image')) : []
    let nextPicture = 0
    function collect(until?: Element) {
      while (nextPicture < pictures.length) {
        const img = pictures[nextPicture]
        if (
          until &&
          !(img.compareDocumentPosition(until) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          !until.contains(img)
        )
          break
        nextPicture++
        const href =
          img.getAttribute('src') || img.getAttribute('href') || img.getAttribute('xlink:href')
        if (!href || !/^((?!:).)+\.(?:png|jpe?g|webp)$/i.test(href)) continue
        const key = resolve(filePath, href)
        if (!docs[key] || (cover && key === path(cover))) continue
        pending.push(
          new Blob([docs[key].slice()], {
            type: 'image/' + key.split('.').at(-1)?.toLowerCase().replace('jpg', 'jpeg'),
          }),
        )
      }
    }
    const titles = toc?.get(filePath)
    const anchors = new Map<Element, string>()
    if (titles)
      for (const [id, label] of titles) {
        if (!id) continue
        const anchor = doc.getElementById(id)
        if (!anchor) continue
        const target = paragraphs.find(
          (p) =>
            p.contains(anchor) ||
            anchor.contains(p) ||
            !!(anchor.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING),
        )
        if (target) anchors.set(target, label)
      }
    const headings = new Map<number, string>()
    for (const el of paragraphs) {
      const label = anchors.get(el)
      if (label) headings.set(lines.length, label)
      collect(el)
      const body = el.textContent || ''
      const positions: RubyNote[] = []
      if (layout)
        for (const r of el.querySelectorAll('ruby')) {
          if (!ruby.has(r) || !r.textContent) continue
          const range = doc.createRange()
          range.selectNodeContents(el)
          range.setEndBefore(r)
          positions.push({
            at: range.toString().length,
            length: r.textContent.length,
            reading: ruby.get(r)!,
          })
        }
      let offset = 0
      for (const sentence of plainText(body)) {
        const n = lines.length,
          left = body.indexOf(sentence, offset)
        offset = left + sentence.length
        const note = positions
          .filter((r) => r.at >= left && r.at + r.length <= offset)
          .map((r) => ({ ...r, at: r.at - left }))
        if (note.length) result.ruby[n] = note
        if (pending.length) {
          result.art[n] = pending
          pending = []
        }
        lines.push(sentence)
      }
    }
    collect()
    if (lines.length > start && layout) {
      const heading = doc.querySelector('h1,h2,h3')?.textContent?.trim()
      const label = titles?.get('') || headings.get(start) || heading
      result.chapters.push({
        line: start,
        title: label || (!toc?.size && title) || lines[start].slice(0, 32),
      })
      for (const [line, caption] of headings)
        if (line > start && line < lines.length) result.chapters.push({ line, title: caption })
    }
  }
  if (pending.length && lines.length)
    result.art[lines.length - 1] = [...(result.art[lines.length - 1] || []), ...pending]
  if (!lines.length) throw Error('Não foi possível extrair o texto deste EPUB.')
  return { lines, image, ...result }
}
export type Bubble = { text: string; box: number[]; lines?: string[]; vertical?: boolean }
export type MangaPage = { file: string; image: Blob; text: string[]; bubbles: Bubble[] }
// The reading order is defined by the EPUB spine. Lexical sorting can move
// the cover, spreads and inserts to the wrong position.
function fixedPages(docs: Record<string, Uint8Array>) {
  const { xml, manifest, items, path } = packageInfo(docs)
  const byId = new Map(items.map((x) => [x.id, x]))
  const result: string[] = []
  for (const ref of manifest.querySelectorAll('spine itemref')) {
    const item = byId.get(ref.getAttribute('idref') || '')
    if (!item || ref.getAttribute('linear') === 'no') continue
    const key = path(item)
    if (/\.(png|jpe?g|webp)$/i.test(key)) {
      result.push(key)
      continue
    }
    const doc = xml(key)
    for (const image of doc.querySelectorAll('image,img')) {
      const href =
        image.getAttribute('src') || image.getAttribute('href') || image.getAttribute('xlink:href')
      if (!href || href.includes(':')) continue
      const name = resolve(key, href)
      if (docs[name] && /\.(png|jpe?g|webp)$/i.test(name)) result.push(name)
    }
  }
  return result
}
export function manga(data: Uint8Array, external?: string): MangaPage[] {
  const docs = files(data)
  const keys = Object.keys(docs)
  const meta = keys.find((k) => /\.mokuro$/i.test(k))
  const info = external ? JSON.parse(external) : meta ? JSON.parse(strFromU8(docs[meta])) : {}
  const pages = docs['META-INF/container.xml']
    ? fixedPages(docs)
    : keys
        .filter((k) => /\.(png|jpg|jpeg|webp)$/i.test(k))
        .sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }))
  if (!pages.length) throw Error('Nenhuma página encontrada no volume.')
  return pages.map((k) => {
    const p =
      info.pages?.find((x: { img_path: string }) => x.img_path === k) ??
      info.pages?.find(
        (x: { img_path: string }) => x.img_path?.split(/[/\\]/).at(-1) === k.split('/').at(-1),
      )
    const bubbles: Bubble[] = (p?.blocks || [])
      .map((b: { lines?: string[]; box?: number[]; vertical?: boolean }) => ({
        lines: b.lines,
        vertical: b.vertical,
        text: b.lines?.join('') || '',
        box: b.box || [],
      }))
      .filter((b: Bubble) => b.text || b.box.length===4)
    return {
      file: k,
      bubbles: bubbles.filter((b) => b.box.length === 4 && b.box.every(Number.isFinite)),
      image: new Blob([docs[k].slice()], {
        type: 'image/' + k.split('.').at(-1)?.toLowerCase().replace('jpg', 'jpeg'),
      }),
      text: bubbles.map((b) => b.text).filter(Boolean),
    }
  })
}
