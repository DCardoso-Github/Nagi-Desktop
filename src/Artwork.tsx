import { useEffect, useState } from 'react'
import atlas from './shelf.png'
import { call, url, type Work } from './core'

export function coverOf(w: Work) {
  const local = w.cover || w.autoCover
  return local ? url(local) : undefined
}
export function Artwork({ work: w }: { work: Work }) {
  const [broken, unavailable] = useState('')
  const [epub, set] = useState('')
  const cover = coverOf(w)
  useEffect(() => {
    set('')
    if (cover || !w.path?.toLowerCase().endsWith('.epub')) return
    let active = true
    call<string>('identify', { op: 'bookCover', work: w.id })
      .then((file) => {
        if (active && file) set(url(file))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [w.id, w.path, cover])
  const src = cover || epub
  const sample = /^sample-(\d+)$/.exec(w.id)
  const i = Number(sample?.[1])
  const tone = Array.from(w.title).reduce((n, c) => n + c.charCodeAt(0), 0) % 360
  return (
    <span className="work-art" aria-hidden="true">
      {src && broken !== src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => unavailable(src)} />
      ) : sample ? (
        <span
          className="sample-art"
          style={{
            backgroundImage: 'url(' + atlas + ')',
            backgroundPosition: ((i % 4) * 100) / 3 + '% ' + Math.floor(i / 4) * 50 + '%',
          }}
        />
      ) : (
        <span
          className="book-jacket"
          style={{
            background:
              'linear-gradient(145deg,hsl(' + tone + ' 36% 43%), hsl(' + (tone + 38) + ' 48% 17%))',
          }}
        >
          {w.title.slice(0, 1)}
        </span>
      )}
    </span>
  )
}
