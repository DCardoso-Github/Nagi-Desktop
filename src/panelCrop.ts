export type Target = { box: number[]; width: number; height: number }
export type Bounds = [number, number, number, number]

// Recursively split the page through gutters. After a horizontal split a local
// vertical gutter may become visible (and vice versa). Coordinates are half open.
export function findPanel(w: number, h: number, ink: Uint8Array, box: Bounds): Bounds {
  let [l, t, r, b] = [0, 0, w, h]
  const [x0, y0, x1, y1] = box
  const scale = Math.min(w, h)
  const gap = Math.max(2, Math.round(scale * 0.004))
  // Work in page coordinates. Values 0 and 1 indicate paper and solid black,
  // 2 is artwork / screentone. A long line must also have a contrasting edge.
  function trim(
    vertical: boolean,
    lo: number,
    hi: number,
    from: number,
    to: number,
    a: number,
    z: number,
  ) {
    const span = to - from,
      size = hi - lo
    let start = lo,
      end = hi
    const stride = vertical ? 1 : w,
      jump = vertical ? w : 1
    const profile = [new Float32Array(size), new Float32Array(size)]
    for (let i = 0; i < size; i++) {
      let white = 0,
        black = 0
      for (let k = (lo + i) * stride + from * jump, j = 0; j < span; j++, k += jump) {
        if (ink[k] === 0) white++
        if (ink[k] === 1) black++
      }
      profile[0][i] = white / span
      profile[1][i] = black / span
    }
    for (const color of [0, 1]) {
      const density = profile[color]
      const edge = (i: number, dir: number) => {
        let score = 0
        for (let j = 0; j < Math.max(4, Math.round(scale * 0.025)); j++) {
          const pos = i + j * dir
          if (pos < 0 || pos >= size) break
          score = Math.max(score, 1 - density[pos])
        }
        return score
      }
      for (let i = 0; i < size;) {
        if (density[i] < 0.9) {
          i++
          continue
        }
        const begin = i
        let solid = 0
        while (i < size && density[i] >= 0.9) {
          if (density[i] > 0.977) solid++
          i++
        }
        const len = i - begin
        if (len < gap || (!solid && len < gap * 2)) continue
        // Large uniform panels, or a speech balloon, are not dividers.
        if (color === 1 && len > Math.max(gap * 3, size * 0.14)) continue
        if (begin > 0 && i < size && solid === 0 && Math.min(edge(begin - 1, -1), edge(i, 1)) < 0.38)
          continue
        if (i + lo <= a && edge(i, 1) > 0.2) start = Math.max(start, lo + i)
        if (begin + lo >= z && edge(begin - 1, -1) > 0.2) end = Math.min(end, lo + begin)
      }
    }
    return [start, end]
  }
  for (let i = 0; i < 5; i++) {
    const prior = r - l + b - t
    ;[t, b] = trim(false, t, b, l, r, y0, y1)
    ;[l, r] = trim(true, l, r, t, b, x0, x1)
    if (prior === r - l + b - t) break
  }
  // A balloon can hide half the separator. Accept an anchored segment only
  // if both edges are supported by artwork along most of its length.
  function interrupted(
    vertical: boolean,
    lo: number,
    hi: number,
    from: number,
    to: number,
    a: number,
    z: number,
  ) {
    const stride = vertical ? 1 : w,
      jump = vertical ? w : 1
    const required = Math.max(32, Math.floor((to - from) * 0.39))
    let start = lo,
      end = hi
    for (const dir of [1, -1]) {
      const first = dir > 0 ? from : to - 1
      const test = (pos: number, k: number) => ink[pos * stride + (first + k * dir) * jump]
      for (let i = lo + gap; i < hi - gap; i++) {
        const color = test(i, 3)
        if (color === 2 || (color === 0 && test(i, 4) !== 0)) continue
        const long = (x: number) => {
          let bad = 0
          for (let k = 3; k < required; k++) if (test(x, k) !== color && ++bad > 2) return false
          return true
        }
        if (!long(i)) continue
        const p = i
        while (i < hi - gap && long(i)) i++
        if (i - p < gap || i - p > scale * 0.055 || p <= lo + gap || i >= hi - gap) continue
        let before = 0,
          after = 0
        for (let k = 3; k < required; k++) {
          if (test(p - gap, k) !== color) before++
          if (test(i + gap - 1, k) !== color) after++
        }
        if (Math.min(before, after) < required * 0.72) continue
        if (i <= a) start = Math.max(start, i)
        if (p >= z) end = Math.min(end, p)
      }
    }
    return [start, end]
  }
  if ((r - l) * (b - t) > 0.21 * w * h && Math.min(r - l, b - t) > 96) {
    ;[l, r] = interrupted(true, l, r, t, b, x0, x1)
    ;[t, b] = interrupted(false, t, b, l, r, y0, y1)
  }
  // Project on sloped axes for oblique dividers. Require an uninterrupted
  // narrow corridor with artwork on both sides, away from the selected box.
  function oblique(
    vertical: boolean,
    lo: number,
    hi: number,
    from: number,
    to: number,
    a: number,
    z: number,
  ) {
    const span = to - from,
      size = hi - lo
    let start = lo,
      end = hi
    if (size < scale * 0.4 || span < 32) return [lo, hi]
    const pad = Math.max(3, gap * 2)
    const step = Math.max(1, Math.floor(span / 105))
    const stride = vertical ? 1 : w,
      jump = vertical ? w : 1
    const limit = Math.min(0.6, (size * 0.78) / span)
    const increment = Math.max(0.012, (2 * gap) / span)
    const pixels = (i: number, k: number) => (i < lo || i >= hi ? 2 : ink[i * stride + k * jump])
    for (let slope = increment; slope <= limit; slope += increment) {
      for (const sign of [-1, 1]) {
        const delta = Math.ceil((span * slope) / 2)
        for (let mid = lo + delta + pad; mid < hi - delta - pad; mid++) {
          if (mid >= a && mid <= z) continue
          if (mid + delta <= start || mid - delta >= end) continue
          const color = pixels(mid, Math.floor((from + to) / 2))
          if (color > 1) continue
          let left = 0,
            right = 0,
            bad = 0,
            n = 0
          const maxBad = Math.floor((span / step) * 0.055)
          for (let k = from; k < to; k += step) {
            const i = mid + Math.round((k - (from + to) / 2) * slope * sign)
            n++
            if (pixels(i, k) !== color && ++bad > maxBad) break
            if (pixels(i - pad, k) !== color || pixels(i - 2 * pad, k) !== color) left++
            if (pixels(i + pad, k) !== color || pixels(i + 2 * pad, k) !== color) right++
          }
          if (bad > maxBad || Math.min(left, right) < n * 0.48) continue
          // Keep the selected balloon intact even when it crosses a diagonal.
          if (mid + delta < a) start = Math.max(start, mid)
          if (mid - delta > z) end = Math.min(end, mid)
        }
      }
    }
    return [start, end]
  }
  if ((r - l) * (b - t) > 0.24 * w * h) {
    ;[l, r] = oblique(true, l, r, t, b, x0, x1)
    ;[t, b] = oblique(false, t, b, l, r, y0, y1)
  }
  // Borderless pages: limit context around the chosen text instead of attaching a full spread.
  if ((r - l) * (b - t) > 0.8 * w * h) {
    const width = Math.min(w, Math.max(x1 - x0 + scale * 0.32, w * 0.56))
    const height = Math.min(h, Math.max(y1 - y0 + scale * 0.22, h * 0.38))
    l = Math.max(0, Math.min(w - width, (x0 + x1 - width) / 2))
    t = Math.max(0, Math.min(h - height, (y0 + y1 - height) / 2))
    r = l + width
    b = t + height
  }
  return [Math.floor(l), Math.floor(t), Math.ceil(r), Math.ceil(b)]
}

// The source is frozen because in two-page mode the reader can replace the
// image element as soon as the user selects the second page.
export type PanelDraft = {
  source: HTMLCanvasElement
  suggested: Bounds
  bubble?: Bounds
}

export function cropBounds(
  a: number,
  b: number,
  x: number,
  y: number,
  width: number,
  height: number,
): Bounds {
  const left = Math.max(0, Math.min(width - 1, Math.floor(Math.min(a, x))))
  const top = Math.max(0, Math.min(height - 1, Math.floor(Math.min(b, y))))
  return [
    left,
    top,
    Math.max(left + 1, Math.min(width, Math.ceil(Math.max(a, x)))),
    Math.max(top + 1, Math.min(height, Math.ceil(Math.max(b, y)))),
  ]
}

export function preparePanel(
  source: HTMLCanvasElement | HTMLImageElement,
  target?: Target,
): PanelDraft | undefined {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const sh = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  if (!sw || !sh) return
  const frozen = document.createElement('canvas')
  const scale = Math.min(1, 2400 / Math.max(sw, sh))
  const width = (frozen.width = Math.max(1, Math.round(sw * scale)))
  const height = (frozen.height = Math.max(1, Math.round(sh * scale)))
  const ctx = frozen.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(source, 0, 0, width, height)
  const fallback: PanelDraft = {
    source: frozen,
    suggested: cropBounds(width * 0.2, height * 0.25, width * 0.8, height * 0.75, width, height),
  }
  if (
    !target ||
    !target.width ||
    !target.height ||
    target.box.length !== 4 ||
    !target.box.every(Number.isFinite)
  )
    return fallback
  const [x, y, right, bottom] = target.box.map((v, i) =>
    i % 2 ? (v * height) / target.height : (v * width) / target.width,
  )
  if (right <= x || bottom <= y || x >= width || y >= height || right <= 0 || bottom <= 0)
    return fallback
  const bubble = cropBounds(x, y, right, bottom, width, height)
  const sample = document.createElement('canvas')
  const factor = Math.min(1, 1080 / Math.max(width, height))
  const w = (sample.width = Math.max(1, Math.round(width * factor)))
  const h = (sample.height = Math.max(1, Math.round(height * factor)))
  const preview = sample.getContext('2d')!
  preview.drawImage(frozen, 0, 0, w, h)
  const data = preview.getImageData(0, 0, w, h).data,
    ink = new Uint8Array(w * h)
  for (let i = 0; i < ink.length; i++) {
    const value = data[4 * i] + data[4 * i + 1] * 2 + data[4 * i + 2]
    ink[i] = value > 891 ? 0 : value < 176 ? 1 : 2
  }
  const rect = cropBounds(
    (x * w) / width,
    (y * h) / height,
    (right * w) / width,
    (bottom * h) / height,
    w,
    h,
  )
  const [l, t, r, b] = findPanel(w, h, ink, rect)
  return {
    source: frozen,
    bubble,
    suggested: cropBounds(
      (l * width) / w,
      (t * height) / h,
      (r * width) / w,
      (b * height) / h,
      width,
      height,
    ),
  }
}

export function drawCrop(output: HTMLCanvasElement, draft: PanelDraft, rect: Bounds, limit = 1280) {
  const [l, t, r, b] = rect
  const ratio = Math.min(1, limit / Math.max(r - l, b - t))
  output.width = Math.max(1, Math.round((r - l) * ratio))
  output.height = Math.max(1, Math.round((b - t) * ratio))
  const ctx = output.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(draft.source, l, t, r - l, b - t, 0, 0, output.width, output.height)
}
export function renderPanel(draft: PanelDraft, rect = draft.suggested) {
  const output = document.createElement('canvas')
  drawCrop(output, draft, rect)
  return output.toDataURL('image/jpeg', 0.93)
}
export function panelImage(source: HTMLCanvasElement | HTMLImageElement, target: Target) {
  const draft = preparePanel(source, target)
  return draft?.bubble ? renderPanel(draft) : ''
}
