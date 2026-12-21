const cacheId = 'nagi-review-__BUILD__'
const assets = ['./', './index.html', './manifest.webmanifest', './192.png', './512.png']
self.addEventListener('install', (e) => e.waitUntil(caches.open(cacheId).then((c) => c.addAll(assets))))
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('nagi-review-') && key !== cacheId) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  if (
    e.request.method === 'GET' &&
    assets.some((path) => new URL(path, self.registration.scope).href === e.request.url)
  )
    e.respondWith(
      caches
        .open(cacheId)
        .then((c) => c.match(e.request))
        .then((r) => r || fetch(e.request)),
    )
})
