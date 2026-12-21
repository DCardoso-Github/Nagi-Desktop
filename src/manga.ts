import { call } from './core'
import type { Bubble } from './book'

export type RecognizedBubble = Bubble & {
  glyphs: number[][]
  confidence: number | null
  corrected?: boolean
}
export type Layout = {
  width: number
  height: number
  bubbles: RecognizedBubble[]
  device?: 'CUDA' | 'CPU'
}

export async function recognizeBatch(sources: (Blob | HTMLCanvasElement)[]) {
  return call<Layout[]>('mangaOcr', { batch: await Promise.all(sources.map(encodePage)) })
}
export async function recognizePage(source: Blob | HTMLCanvasElement): Promise<Layout> {
  return (await recognizeBatch([source]))[0]
}
async function encodePage(source: Blob | HTMLCanvasElement): Promise<string> {
  // Most scans are already JPEG. Pass those bytes through unchanged so the
  // WebView doesn't have to decode and recompress every page on the UI thread.
  if (source instanceof Blob && source.type === 'image/jpeg' && source.size < 8_000_000) {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = () => reject(reader.error)
      reader.onload = () => resolve(String(reader.result).split(',')[1])
      reader.readAsDataURL(source)
    })
    return data
  }
  const raw = source instanceof Blob ? await createImageBitmap(source) : source
  const canvas = document.createElement('canvas')
  try {
    const scale = Math.min(1, 3200 / Math.max(raw.width, raw.height))
    canvas.width = Math.max(1, Math.round(scale * raw.width))
    canvas.height = Math.max(1, Math.round(scale * raw.height))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(raw, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.96).split(',')[1]
  } finally {
    if (raw instanceof ImageBitmap) raw.close()
    canvas.width = canvas.height = 0
  }
}

// The rendered image can be letterboxed. OCR and PDF raster sizes can differ.
export function locateBubble(
  bubbles: Bubble[],
  width: number,
  height: number,
  rect: Pick<DOMRect, 'width' | 'height' | 'left' | 'top'>,
  clientX: number,
  clientY: number,
) {
  const scale = Math.min(rect.width / width, rect.height / height)
  if (!(scale > 0) || !Number.isFinite(scale)) return
  const x = (clientX - rect.left - rect.width / 2) / scale + width / 2
  const y = (clientY - rect.top - rect.height / 2) / scale + height / 2
  const contains = ([a, b, c, d]: number[]) => x >= a && x <= c && y >= b && y <= d
  const index = bubbles.findIndex((b) => contains(b.box))
  if (index < 0) return
  const bubble = bubbles[index] as Partial<RecognizedBubble> & Bubble
  const glyph = bubble.glyphs?.find(contains)
  let offset = glyph?.[4] ?? 0
  // Mokuro sidecars often contain only an entire text box and its lines.
  if (!glyph && bubble.lines?.length) {
    const [left, top, right, bottom] = bubble.box
    const fx = (x - left) / Math.max(1, right - left)
    const fy = (y - top) / Math.max(1, bottom - top)
    const vertical = bubble.vertical ?? bottom - top > right - left
    const part = (fraction: number, length: number) =>
      Math.max(0, Math.min(length - 1, Math.floor(fraction * length)))
    const line = part(vertical ? 1 - fx : fy, bubble.lines.length)
    const chars = Array.from(bubble.lines[line])
    offset =
      bubble.lines.slice(0, line).join('').length +
      chars.slice(0, part(vertical ? fy : fx, chars.length)).join('').length
  }
  return { index, text: bubble.text, offset }
}
