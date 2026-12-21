import { useEffect, useState } from 'react'
import type { Example } from './core'
import { CaptureDialog, type Services } from './ui'

type Point = { x: number; y: number }
function at({ x, y }: Point) {
  const el = document.elementFromPoint(x, y)
  const block = el?.closest(
    '.card-sentence > span,.question,.card-gloss,.grammar-body p,.grammar-info strong,.construction,.card-term,.term-row,.card-example > p,.review [lang=ja]',
  )
  if (!block?.closest('.review') || el?.closest('button.listen,.card-paging')) return
  const sel = window.getSelection()
  const selected =
    sel?.rangeCount && sel.toString().trim() && block.contains(sel.getRangeAt(0).commonAncestorContainer)
      ? sel.getRangeAt(0).cloneRange()
      : null
  const range = selected || document.caretRangeFromPoint(x, y)
  if (!range || !block.contains(range.startContainer)) return
  const node = range.startContainer
  if (!selected && node.nodeType === Node.TEXT_NODE) {
    // Browser hit testing returns the following caret for the right half of a glyph.
    const n = range.startOffset
    const str = node.textContent || ''
    if (n > 0) {
      const prev = range.cloneRange()
      prev.setStart(node, n - (/[\uDC00-\uDFFF]/.test(str[n - 1]) && n > 1 ? 2 : 1))
      const rect = prev.getBoundingClientRect()
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
        range.setStart(node, prev.startOffset)
    }
    if (range.collapsed && n < str.length)
      range.setEnd(node, n + ((str.codePointAt(n) ?? 0) > 65535 ? 2 : 1))
  }
  const part = range.cloneRange()
  part.selectNodeContents(block)
  part.setEnd(range.startContainer, range.startOffset)
  const sentence = block.textContent || ''
  const offset16 =
    part.toString().length +
    (selected ? selected.toString().length - selected.toString().trimStart().length : 0)
  const target = selected?.toString().trim() || String.fromCodePoint(sentence.codePointAt(offset16) ?? 0)
  if (!/^[ぁ-ヿ\p{Script=Han}々]/u.test(target) || !sentence.startsWith(target, offset16)) return
  return { range, sentence, offset16, target }
}

export function ReviewLookup({
  api,
  example,
  onOpen,
}: {
  api: Services
  example: Example
  onOpen: (open: boolean) => void
}) {
  const [hit, show] = useState<ReturnType<typeof at>>()
  useEffect(() => {
    let point: Point | undefined
    let timer: number
    function lookup() {
      clearTimeout(timer)
      if (!point || document.querySelector('[role=dialog],[role=menu]')) return
      const found = at(point)
      if (!found) return
      timer = window.setTimeout(() => {
        if (
          !found.range.startContainer.isConnected ||
          document.querySelector('[role=dialog],[role=menu]')
        )
          return
        onOpen(true)
        show(found)
      }, 65)
    }
    function move(e: MouseEvent) {
      point = { x: e.clientX, y: e.clientY }
      if (e.shiftKey && !e.ctrlKey && !e.altKey) lookup()
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Shift' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) lookup()
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('keydown', key)
    return () => {
      clearTimeout(timer)
      onOpen(false)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('keydown', key)
    }
  }, [onOpen])
  if (!hit) return null
  const { range, sentence, offset16, target } = hit
  return (
    <CaptureDialog
      api={api}
      reviewRange={range}
      cap={{ sentence, offset16, target, work: { id: example.work }, pos: example.pos }}
      close={() => {
        show(undefined)
        onOpen(false)
      }}
    />
  )
}
