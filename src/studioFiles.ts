import { base, ext, type Work } from './core'
import { type Layout } from './manga'
import { type MangaPage } from './book'

export type Volume = { path: string; title: string; pages?: number; files?: string[]; member?: string }
export function groupInputs(paths: string[]) {
  const items: Volume[] = []
  const images: string[] = []
  for (const path of new Set(paths)) {
    if (/\.(png|jpe?g|webp)$/i.test(path)) images.push(path)
    else if (/\.(zip|cbz|rar|cbr|pdf|epub)$/i.test(path))
      items.push({ path, title: base(path).replace(/\.[^.]+$/, '') })
  }
  if (images.length) {
    images.sort(natural)
    const path = images[0]
    items.push({
      path,
      files: images.length > 1 ? images : undefined,
      pages: images.length,
      title:
        images.length > 1 ? path.split(/[/\\]/).at(-2) || 'Volume' : base(path).replace(/\.[^.]+$/, ''),
    })
  }
  return items.sort((a, b) => natural(a.path, b.path))
}
export function natural(a: string, b: string) {
  return a.localeCompare(b, 'ja', { numeric: true, sensitivity: 'base' })
}
export function vtt(raw: string) {
  return (
    'WEBVTT\n\n' +
    raw
      .replace(/^\uFEFF/, '')
      .replace(/^(\d+:\d\d:\d\d),(\d{3}\s+-->\s+\d+:\d\d:\d\d),(\d{3})/gm, '$1.$2.$3')
  )
}
export function range(ids: string[], anchor: string, end: string, selected: string[], shift: boolean) {
  const a = ids.indexOf(anchor),
    b = ids.indexOf(end)
  if (shift && a >= 0 && b >= 0)
    return Array.from(new Set([...selected, ...ids.slice(Math.min(a, b), Math.max(a, b) + 1)]))
  return selected.includes(end) ? selected.filter((x) => x !== end) : [...selected, end]
}
export function pageData(
  w: number,
  h: number,
  layout?: Layout,
  preset?: MangaPage,
  body?: string,
  manual?: string,
) {
  const bubbles = preset?.bubbles.length ? preset.bubbles : layout?.bubbles || []
  const sx = preset?.bubbles.length || !layout ? 1 : w / layout.width,
    sy = preset?.bubbles.length || !layout ? 1 : h / layout.height
  const blocks = bubbles.map((b) => {
    const [x, y, r, d] = b.box.map((n, i) => Math.round(n * (i % 2 ? sy : sx)))
    const vertical = d - y > r - x
    return {
      box: [x, y, r, d],
      vertical,
      font_size: Math.max(
        8,
        Math.round(Math.min(r - x, d - y, Math.max(r - x, d - y) / Math.max(b.text.length, 1))),
      ),
      lines: b.text.split('\n'),
    }
  })
  const raw = manual ?? (preset?.text.join('\n') || body)
  if (manual !== undefined || !blocks.length) {
    blocks.length = 0
    if (raw?.trim())
      blocks.push({ box: [0, 0, w, h], vertical: false, font_size: 18, lines: raw.split('\n') })
  }
  return { img_width: w, img_height: h, blocks }
}
export function timestamp(seconds: number) {
  const ms = Math.round(seconds * 1000)
  return (
    Math.floor(ms / 3600000)
      .toString()
      .padStart(2, '0') + new Date(ms).toISOString().slice(13, 23)
  )
}
async function prepareVolume(work: Work) {
  const { library, bytes } = await import('./processing')
  const { manga } = await import('./book')
  const data = await library<{
    path: string
    mokuro?: string
    pages: { number: number; body: string }[]
    notes: { field: string; value: string }[]
  }>('load', { work: work.id })
  const layout = await library<{ number: number; layout: string }[]>('volumeData', { work: work.id })
  const known = new Map(layout.map((x) => [x.number, JSON.parse(x.layout) as Layout]))
  const text = new Map(data.pages.map((p) => [p.number, p.body]))
  const manual = JSON.parse(data.notes.find((n) => n.field === 'ocr')?.value || '{}')
  const raw = await bytes(data.path)
  const pages: MangaPage[] = ['zip', 'cbz', 'epub'].includes(ext(data.path)!)
    ? manga(raw, data.mokuro)
    : [{ file: base(data.path), image: new Blob([raw.slice()]), bubbles: [], text: [] }]
  const records = []
  for (const [i, p] of pages.entries()) {
    const bitmap = await createImageBitmap(p.image)
    records.push({
      file: p.file,
      data: pageData(bitmap.width, bitmap.height, known.get(i), p, text.get(i), manual[i]),
    })
    bitmap.close()
  }
  return { work: work.id, pages: records }
}
export async function exportVolumes(
  works: Work[],
  path: string,
  progress: (n: number) => void = () => {},
) {
  const { library } = await import('./processing')
  const volumes = []
  for (const [i, w] of works.entries()) {
    progress(i + 1)
    volumes.push(await prepareVolume(w))
  }
  return library<number>('writeVolume', { path, volumes })
}
