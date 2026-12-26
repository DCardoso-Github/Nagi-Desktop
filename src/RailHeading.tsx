import { useState, useEffect, type RefObject, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export function RailHeading({
  list,
  count,
  title,
  children,
}: {
  list: RefObject<HTMLDivElement | null>
  count: number
  title: string
  children?: ReactNode
}) {
  const [edges, setEdges] = useState({ left: false, right: false })
  useEffect(() => {
    const el = list.current
    if (!el) return
    const measure = () =>
      setEdges({ left: el.scrollLeft > 1, right: el.scrollWidth - el.clientWidth - el.scrollLeft > 1 })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    el.addEventListener('scroll', measure)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [count])
  const scroll = (step: number) => {
    const el = list.current
    if (el)
      el.scrollBy({
        left: step * el.clientWidth * 0.92,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }
  return (
    <div className="n-rail-heading">
      <h2>{title}</h2>
      {children}
      {(edges.left || edges.right) && (
        <div className="n-arrows">
          <button
            className="icon"
            disabled={!edges.left}
            aria-label={'Voltar em ' + title}
            onClick={() => scroll(-1)}
          >
            <ChevronLeft />
          </button>
          <button
            className="icon"
            disabled={!edges.right}
            aria-label={'Avançar em ' + title}
            onClick={() => scroll(1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </div>
  )
}
