import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'

type Owner = HTMLSelectElement | HTMLInputElement

interface Choice {
  value: string
  label: string
  disabled: boolean
  selected: boolean
}

interface OpenMenu {
  owner: Owner
  choices: Choice[]
  /** Highlighted row, or -1 */
  active: number
}

const GAP = 4
const EDGE = 8
const MAX_HEIGHT = 320
const MAX_SUGGESTIONS = 500

/** A select, or a text field whose `data-suggest` names a datalist. */
function ownerOf(target: EventTarget | null): Owner | null {
  if (target instanceof HTMLOptionElement) return ownerOf(target.closest('select'))
  if (target instanceof HTMLSelectElement) return target.multiple || target.size > 1 || target.disabled ? null : target
  return target instanceof HTMLInputElement && target.dataset.suggest ? target : null
}

function choicesOf(owner: Owner, filter: boolean): Choice[] {
  if (owner instanceof HTMLSelectElement) {
    return [...owner.options].map((o) => ({
      value: o.value,
      label: o.label,
      disabled: o.disabled,
      selected: o.selected
    }))
  }
  const list = document.getElementById(owner.dataset.suggest ?? '') as HTMLDataListElement | null
  const query = filter ? owner.value.trim().toLowerCase() : ''
  return [...(list?.options ?? [])]
    .filter((o) => o.value.toLowerCase().includes(query))
    .slice(0, MAX_SUGGESTIONS)
    .map((o) => ({ value: o.value, label: o.value, disabled: false, selected: o.value === owner.value }))
}

function menuFor(owner: Owner, filter = false): OpenMenu {
  const choices = choicesOf(owner, filter)
  return { owner, choices, active: choices.findIndex((c) => c.selected) }
}

/** Sets the value the way typing would, so React's own handlers run. */
function commit(owner: Owner, value: string): void {
  if (owner.value === value) return
  const isSelect = owner instanceof HTMLSelectElement
  const proto = isSelect ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(owner, value)
  owner.dispatchEvent(new Event(isSelect ? 'change' : 'input', { bubbles: true }))
}

/**
 * Replaces the system pop-up of every select and suggestion field in the app with one
 * scrollable menu that always fits the window. Mounted once; the fields stay ordinary HTML.
 */
export function DropdownMenus(): JSX.Element | null {
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const menuRef = useRef<OpenMenu | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const committing = useRef(false)
  menuRef.current = menu

  const choose = (choice: Choice | undefined): void => {
    const open = menuRef.current
    if (!open || !choice || choice.disabled) return
    setMenu(null)
    committing.current = true
    commit(open.owner, choice.value)
    committing.current = false
  }

  useEffect(() => {
    const inMenu = (t: EventTarget | null): boolean => t instanceof Node && Boolean(boxRef.current?.contains(t))

    const onMouseDown = (e: MouseEvent): void => {
      if (inMenu(e.target)) {
        // Keeps focus on the field, and dialogs or panels underneath from closing
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const owner = e.button === 0 ? ownerOf(e.target) : null
      const wasOpen = owner !== null && menuRef.current?.owner === owner
      if (owner instanceof HTMLSelectElement) {
        e.preventDefault()
        owner.focus()
      }
      setMenu(owner && !(wasOpen && owner instanceof HTMLSelectElement) ? menuFor(owner) : null)
    }

    const onKeyDown = (e: KeyboardEvent): void => {
      const open = menuRef.current
      if (!open) {
        const owner = ownerOf(e.target)
        const opens =
          owner instanceof HTMLSelectElement
            ? [' ', 'Enter', 'F4'].includes(e.key) || (e.altKey && ['ArrowDown', 'ArrowUp'].includes(e.key))
            : e.key === 'ArrowDown'
        if (!owner || !opens) return
        e.preventDefault()
        e.stopPropagation()
        setMenu(menuFor(owner))
        return
      }
      const { choices, active, owner } = open
      const isSelect = owner instanceof HTMLSelectElement
      const move = (from: number, step: number): void => {
        let i = from
        while (choices[i]?.disabled) i += step
        if (choices[i]) setMenu({ ...open, active: i })
      }
      const last = choices.length - 1
      let handled = true
      if (e.key === 'Escape') setMenu(null)
      else if (e.key === 'ArrowDown') move(Math.min(active + 1, last), 1)
      else if (e.key === 'ArrowUp') move(Math.max(active - 1, 0), -1)
      else if (e.key === 'PageDown') move(Math.min(active + 10, last), -1)
      else if (e.key === 'PageUp') move(Math.max(active - 10, 0), 1)
      else if (e.key === 'Home' && isSelect) move(0, 1)
      else if (e.key === 'End' && isSelect) move(last, -1)
      else if (e.key === 'Enter' && active >= 0) choose(choices[active])
      else if (e.key === 'Tab') {
        setMenu(null)
        handled = false
      } else if (isSelect && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const now = Date.now()
        if (e.key === ' ' && now - typed.current.at > 800) choose(choices[active])
        else {
          // Typing jumps to the first entry that starts with those letters
          const text = (now - typed.current.at > 800 ? '' : typed.current.text) + e.key.toLowerCase()
          typed.current = { text, at: now }
          const i = choices.findIndex((c) => !c.disabled && c.label.trim().toLowerCase().startsWith(text))
          if (i >= 0) setMenu({ ...open, active: i })
        }
      } else handled = false
      if (handled) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const onInput = (e: Event): void => {
      const owner = ownerOf(e.target)
      if (!committing.current && owner instanceof HTMLInputElement) setMenu({ ...menuFor(owner, true), active: -1 })
    }
    const close = (): void => setMenu(null)
    const onScroll = (e: Event): void => {
      if (menuRef.current && !inMenu(e.target) && (e.target as Node).contains(menuRef.current.owner)) close()
    }
    const onFocusOut = (e: FocusEvent): void => {
      if (e.target === menuRef.current?.owner) close()
    }

    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('input', onInput)
    document.addEventListener('focusout', onFocusOut)
    window.addEventListener('scroll', onScroll, true)
    document.addEventListener('submit', close, true) // Enter can save and close a dialog under an open menu
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('input', onInput)
      document.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('submit', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [])

  // Opens below the field, or above it when there is more room there
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!menu || !box) return
    const field = menu.owner.getBoundingClientRect()
    const below = window.innerHeight - field.bottom - GAP - EDGE
    const above = field.top - GAP - EDGE
    const wanted = Math.min(MAX_HEIGHT, box.scrollHeight + 2)
    const up = below < wanted && above > below
    box.style.maxHeight = `${Math.min(MAX_HEIGHT, Math.max(80, up ? above : below))}px`
    box.style.minWidth = `${field.width}px`
    const { width, height } = box.getBoundingClientRect()
    box.style.left = `${Math.max(EDGE, Math.min(field.left, window.innerWidth - width - EDGE))}px`
    box.style.top = `${up ? field.top - GAP - height : field.bottom + GAP}px`
    box.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [menu])

  if (!menu || menu.choices.length === 0) return null
  return createPortal(
    <div ref={boxRef} role="listbox" className="reves-dropdown">
      {menu.choices.map((choice, i) => (
        <div
          key={`${i}-${choice.value}`}
          role="option"
          aria-selected={choice.selected}
          aria-disabled={choice.disabled}
          data-active={i === menu.active}
          title={choice.label}
          onMouseMove={() => i !== menu.active && !choice.disabled && setMenu({ ...menu, active: i })}
          onClick={() => choose(choice)}
        >
          <span>{choice.label}</span>
          {choice.selected && <Check />}
        </div>
      ))}
    </div>,
    document.body
  )
}
