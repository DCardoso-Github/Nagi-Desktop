import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Copy,
  ClipboardPaste,
  Scissors,
  BookOpen,
  Maximize,
  Check,
  type LucideIcon,
} from 'lucide-react'
export type Action = { name: string; Icon?: LucideIcon; run: () => unknown; danger?: boolean }
type Menu = { x: number; y: number; host: Element; items: Action[]; trigger: HTMLElement }
type Point = {
  currentTarget: EventTarget | null
  target: EventTarget | null
  clientX: number
  clientY: number
  preventDefault: () => void
}
export function openMenu(e: Point | undefined, items: Action[]) {
  e?.preventDefault()
  const trigger =
    (e?.target as HTMLElement)?.closest<HTMLElement>('button, input, textarea, [tabindex],a') ||
    (document.activeElement as HTMLElement)
  const rect = trigger?.getBoundingClientRect()
  const host =
    ((e?.target ?? trigger) as Element)?.closest('dialog,[role=dialog]') ||
    document.fullscreenElement ||
    document.body
  const point = e && (e.clientX || e.clientY)
  const detail: Menu = {
    host,
    trigger,
    items,
    x: point ? e.clientX : rect?.left || 16,
    y: point ? e.clientY : rect?.bottom || 16,
  }
  window.dispatchEvent(new CustomEvent('nagi-menu', { detail }))
}
export function ContextMenu({
  work,
  find,
}: {
  work?: (id: string, e: MouseEvent) => void
  find?: (text: string) => void
}) {
  const [menu, set] = useState<Menu>()
  const ref = useRef<HTMLDivElement>(null)
  const close = () => set(undefined)
  useEffect(() => {
    function show(e: Event) {
      set((e as CustomEvent<Menu>).detail)
    }
    function context(e: MouseEvent) {
      if (e.defaultPrevented || !(e.target instanceof Element)) return
      const el = e.target
      if (el.closest('.nagi-menu')) {
        e.preventDefault()
        return
      }
      const field = el.closest('textarea,input,[contenteditable=true]')
      const editable =
        field instanceof HTMLTextAreaElement ||
        (field instanceof HTMLInputElement &&
          /^(text|search|email|password|tel|url|number)$/.test(field.type))
      const selection = window.getSelection()
      const text = selection?.anchorNode && (el.contains(selection.anchorNode) || selection.containsNode(el, true))
        ? selection.toString().trim() : ''
      const id = el.closest<HTMLElement>('[data-work-id]')?.dataset.workId
      if (id && work && !field && !text) {
        work(id, e)
        if (e.defaultPrevented) return
      }
      const items: Action[] = []
      const dialog = el.closest('dialog,[role=dialog]')
      if (field instanceof HTMLInputElement && (!editable || field.disabled)) {
        e.preventDefault()
        close()
        return
      }
      if (editable || (field instanceof HTMLElement && field.isContentEditable)) {
        const focus = () => {
          ;(field as HTMLElement).focus()
        }
        const selected = editable ? field.selectionStart !== field.selectionEnd : !!text
        if (selected && (!editable || field.type !== 'password')) {
          items.push({
            name: 'Copiar',
            Icon: Copy,
            run: () => {
              focus()
              document.execCommand('copy')
            },
          })
          if (!editable || !field.readOnly)
            items.push({
              name: 'Recortar',
              Icon: Scissors,
              run: () => {
                focus()
                document.execCommand('cut')
              },
            })
        }
        if (!editable || !field.readOnly)
          items.push({
            name: 'Colar',
            Icon: ClipboardPaste,
            run: async () => {
              focus()
              try {
                const value = await navigator.clipboard.readText()
                if (document.activeElement === field) document.execCommand('insertText', false, value)
              } catch {
                document.execCommand('paste')
              }
            },
          })
        items.push({
          name: 'Selecionar tudo',
          Icon: Check,
          run: () => {
            focus()
            if (editable) field.select()
            else document.execCommand('selectAll')
          },
        })
      } else {
        const media = el.closest('video,audio')
        if (media instanceof HTMLMediaElement) {
          items.push({
            name: media.muted ? 'Ativar som' : 'Silenciar',
            run: () => (media.muted = !media.muted),
          })
          if (media.tagName === 'VIDEO')
            items.push({ name: 'Tela cheia', Icon: Maximize, run: () => media.requestFullscreen() })
        }
        const value = text
        if (value) {
          items.push({
            name: 'Copiar seleção',
            Icon: Copy,
            run: () => navigator.clipboard.writeText(value),
          })
          if (find && !dialog && /[ぁ-ヿ一-龯]/u.test(value))
            items.push({
              name: 'Consultar no dicionário',
              Icon: BookOpen,
              run: () => find(value.slice(0, 80)),
            })
        }
      }
      if (!items.length) {
        e.preventDefault()
        close()
        return
      }
      openMenu(e, items)
    }
    function keys(e: KeyboardEvent) {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault()
        document.activeElement?.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
        )
      }
    }
    window.addEventListener('nagi-menu', show)
    document.addEventListener('contextmenu', context)
    window.addEventListener('keydown', keys, true)
    return () => {
      window.removeEventListener('nagi-menu', show)
      document.removeEventListener('contextmenu', context)
      window.removeEventListener('keydown', keys, true)
    }
  }, [work, find])
  useLayoutEffect(() => {
    const box = ref.current
    if (!menu || !box) return
    if (box.showPopover && !box.matches(':popover-open')) box.showPopover()
    box.style.left = Math.max(5, Math.min(menu.x, innerWidth - box.offsetWidth - 6)) + 'px'
    box.style.top = Math.max(5, Math.min(menu.y, innerHeight - box.offsetHeight - 6)) + 'px'
    function outside(e: Event) {
      if (!box!.contains(e.target as Node)) close()
    }
    function keys(e: KeyboardEvent) {
      if (!['Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', 'Tab', ' '].includes(e.key)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const rows = Array.from(box!.querySelectorAll('button'))
      const i = rows.indexOf(document.activeElement as HTMLButtonElement)
      if (e.key === 'Escape' || e.key === 'Tab') {
        close()
        menu?.trigger?.focus({ preventScroll: true })
        return
      }
      if (e.key === 'Enter' || e.key === ' ') {
        rows[Math.max(0, i)]?.click()
        return
      }
      rows[
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? rows.length - 1
            : e.key === 'ArrowUp'
              ? i <= 0
                ? rows.length - 1
                : i - 1
              : (i + 1) % rows.length
      ]?.focus()
    }
    window.addEventListener('keydown', keys, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', outside, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', keys, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', outside, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [menu])
  return (
    menu &&
    createPortal(
      <div
        ref={ref}
        className="nagi-menu"
        role="menu"
        popover="manual"
        onMouseDown={(e) => e.preventDefault()}
      >
        {menu.items.map(({ name, Icon, run, danger }, i) => (
          <button
            type="button"
            role="menuitem"
            key={i}
            className={danger ? 'destructive' : ''}
            onClick={() => {
              close()
              run()
            }}
          >
            {Icon && <Icon />}
            {name}
          </button>
        ))}
      </div>,
      menu.host,
    )
  )
}
