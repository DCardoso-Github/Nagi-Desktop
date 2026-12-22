import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react-dom'
import { Check, ChevronDown } from 'lucide-react'

type Item<T> = { value: T; label: string; icon?: ReactNode; sample?: ReactNode }
type PickerProps<T> = {
  label: string
  items: readonly Item<T>[]
  onChoose: (value: T) => void
} & ({ menu: true; value?: never } | { menu?: false; value: T })

// Latin accents are optional for search. Voicing marks change the meaning of kana.
export const pickerKey = (value: string) =>
  value.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()

/** A compact single-choice field or menu of commands. Both use the same positioning layer.
 * The combobox retains focus. A command menu moves focus to the active menuitem. */
export function Picker<T extends string | number>({ label, value, items, onChoose, menu }: PickerProps<T>) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [active, setActive] = useState<number | null>(null)
  const opened = active !== null
  const selected = items.findIndex(o => o.value === value)
  const search = useRef({ text: '', time: 0 })
  const { refs, floatingStyles, isPositioned } = useFloating({
    open: opened,
    // Reduced-motion mode suppresses transforms globally. Anchor with top/left instead.
    strategy: 'fixed', transform: false,
    placement: menu ? 'bottom-end' : 'bottom-start',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(7), flip({ padding: 10 }), shift({ padding: 10 }),
      size({ padding: 10, apply({ rects, availableHeight, availableWidth, elements }) {
        Object.assign(elements.floating.style, {
          width: Math.min(availableWidth, menu ? 248 : Math.max(204, rects.reference.width)) + 'px',
          maxHeight: Math.max(0, Math.min(400, availableHeight)) + 'px',
        })
      } }),
    ],
  })

  useEffect(() => {
    if (!opened) { search.current = { text: '', time: 0 }; return }
    function outside(event: Event) {
      const node = event.target as Node
      if (!trigger.current?.contains(node) && !refs.floating.current?.contains(node)) setActive(null)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [opened, refs.floating])

  useEffect(() => {
    if (active === null || !isPositioned) return
    const el = document.getElementById(id + '-' + active)
    el?.scrollIntoView({ block: 'nearest' })
    if (menu) el?.focus({ preventScroll: true })
  }, [id, active, menu, isPositioned])

  function close() {
    setActive(null)
    trigger.current?.focus({ preventScroll: true })
  }
  function commit(i: number) {
    close()
    onChoose(items[i].value)
  }
  function keydown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey) return
    const n = items.length
    const i = active ?? Math.max(0, selected)
    if (e.key === 'Tab') {
      if (opened) close()
      return
    }
    if (e.key === 'Escape' && opened) close()
    else if (e.key === 'ArrowDown') setActive(opened ? (i + 1) % n : i)
    else if (e.key === 'ArrowUp') setActive(opened ? (i + n - 1) % n : menu ? n - 1 : i)
    else if (e.key === 'Home') setActive(0)
    else if (e.key === 'End') setActive(n - 1)
    else if (e.key === 'Enter' || e.key === ' ') opened ? commit(i) : setActive(i)
    else if (e.key.length === 1 && !e.altKey && (!menu || opened)) {
      const time = performance.now()
      const text = (time - search.current.time < 650 ? search.current.text : '') + pickerKey(e.key)
      search.current = { text, time }
      const match = items.findIndex(o => pickerKey(o.label).startsWith(text))
      if (match >= 0) setActive(match)
    } else return
    e.stopPropagation()
    e.preventDefault()
  }
  const button = <button type="button" className={menu ? 'n-menu-button' : 'n-picker'}
    ref={el => { trigger.current = el; refs.setReference(el) }}
    role={menu ? undefined : 'combobox'} aria-label={label} title={menu ? label : undefined}
    aria-controls={opened ? id : undefined} aria-haspopup={menu ? 'menu' : 'listbox'}
    aria-expanded={opened} aria-activedescendant={opened && !menu ? id + '-' + active : undefined}
    disabled={!items.length} onKeyDown={keydown}
    onClick={() => opened ? close() : setActive(Math.max(0, selected))}>
    {!menu && <span>{items[selected]?.label ?? 'Selecionar'}</span>}
    <ChevronDown aria-hidden />
  </button>
  return <>
    {menu ? button : <div className="n-field"><span>{label}</span>{button}</div>}
    {opened && createPortal(
      <div className="n-popup" id={id} role={menu ? 'menu' : 'listbox'} aria-label={label}
        ref={refs.setFloating} style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}
        onKeyDown={keydown}>
        {items.map((o,i) => <div key={o.value} id={id + '-' + i}
          role={menu ? 'menuitem' : 'option'} aria-selected={menu ? undefined : i === selected}
          tabIndex={menu ? -1 : undefined} data-active={i === active}
          onMouseMove={() => { if (i !== active) setActive(i) }}
          onMouseDown={e => e.preventDefault()} onClick={() => commit(i)}>
          {o.icon}<span>{o.label}</span>{o.sample}{selected === i && <Check aria-hidden/>}
        </div>)}
      </div>, document.body)}
  </>
}
