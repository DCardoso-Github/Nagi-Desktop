// A 2x resample followed by an unsharp mask, entirely off the reader's UI thread.
self.onmessage = async (ev: MessageEvent<ImageBitmap>) => {
  const image = ev.data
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
    ctx.filter = 'blur(1.2px)'
    ctx.drawImage(c, 0, 0)
    const blurred = ctx.getImageData(0, 0, w, h).data
    for (let i = 0; i < d.length; i++) if (i % 4 !== 3) d[i] += 0.68 * (d[i] - blurred[i])
    ctx.putImageData(layer, 0, 0)
    self.postMessage(await c.convertToBlob({ type: 'image/webp', quality: 0.97 }))
  } catch (e) {
    self.postMessage(String(e))
  } finally {
    image.close()
  }
}
