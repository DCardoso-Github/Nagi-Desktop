// Local 2× reconstruction. Compare both diagonals at line crossings before
// sharpening so narrow ink lines survive enlargement without a bright halo.
self.onmessage = async (ev: MessageEvent<{ image: ImageBitmap; method: string; sharpness: number }>) => {
  const { image, method, sharpness } = ev.data
  try {
    const w = image.width * 2,
      h = image.height * 2
    if (w * h > 24000000) throw Error('A imagem já é grande demais para ampliar 2×.')
    const c = new OffscreenCanvas(w, h),
      ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, w, h)
    const layer = ctx.getImageData(0, 0, w, h),
      d = layer.data
    if (method === 'line') {
      const luma = (p: number) => d[p] + 2 * d[p + 1] + d[p + 2]
      const row = w * 4
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const p = y * row + x * 4
          const a = Math.abs(luma(p - row - 4) - luma(p + row + 4))
          const b = Math.abs(luma(p - row + 4) - luma(p + row - 4))
          if (Math.abs(a - b) < 128) continue
          const delta = a < b ? row + 4 : row - 4
          const mix = Math.min(0.42, Math.abs(a - b) / 1850)
          for (let k = p; k < p + 3; k++) d[k] += (0.5 * (d[k - delta] + d[k + delta]) - d[k]) * mix
        }
    }
    ctx.filter = 'blur(1.2px)'
    ctx.drawImage(c, 0, 0)
    const blurred = ctx.getImageData(0, 0, w, h).data
    for (let i = 0; i < d.length; i++)
      if (i % 4 !== 3) d[i] += Math.max(-26, Math.min(26, sharpness * 0.012 * (d[i] - blurred[i])))
    ctx.putImageData(layer, 0, 0)
    self.postMessage(await c.convertToBlob({ type: 'image/png' }))
  } catch (e) {
    self.postMessage(String(e))
  } finally {
    image.close()
  }
}
