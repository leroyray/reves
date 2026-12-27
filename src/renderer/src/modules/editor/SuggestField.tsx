import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface Suggestion {
  value: string
  label: string
  icon?: ReactNode
  /** Small text at the end of the row */
  detail?: string
  /** Second line, such as the folder */
  under?: string
  /** Where to put the value. Without it, it replaces everything typed. */
  from?: number
}

const EDGE = 8
const MAX_HEIGHT = 260

/**
 * A field that grows with its text, with a list of suggestions under it.
 * Enter or leaving the field keeps the value, Escape leaves it as it was.
 */
export function SuggestField({
  initial = '',
  placeholder,
  label,
  suggest,
  hint,
  pickFirst = false,
  onCommit,
  onCancel,
  onBackspace,
  onPasteFiles
}: {
  initial?: string
  placeholder?: string
  label: string
  suggest: (text: string, caret: number) => Suggestion[]
  hint?: string
  /** Highlight the first suggestion as soon as something is typed */
  pickFirst?: boolean
  /** `by` tells whether to go on with the next value */
  onCommit: (value: string, by: 'enter' | 'blur' | 'pick') => void
  onCancel: () => void
  /** Backspace in an empty field */
  onBackspace?: () => void
  onPasteFiles?: (data: DataTransfer) => boolean
}): JSX.Element {
  const [text, setText] = useState(initial)
  const [caret, setCaret] = useState(initial.length)
  const [open, setOpen] = useState(true)
  const [active, setActive] = useState(-1)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const done = useRef(false)

  // Everything is offered until something is typed, not only what matches the current value
  const changed = useRef(false)
  const items = open ? suggest(changed.current ? text : '', changed.current ? caret : 0) : []
  const isOpen = open && items.length > 0

  const finish = (act: () => void): void => {
    if (done.current) return
    done.current = true
    act()
  }
  const pick = (item: Suggestion): void => {
    if (item.from === undefined) {
      finish(() => onCommit(item.value, 'pick'))
      return
    }
    // A link in the middle of other text
    const rest = text.slice(caret).replace(/^[^[\]\n]*\]\]/, '')
    const next = text.slice(0, item.from) + item.value + rest
    if (!text.slice(0, item.from).trim() && !rest.trim()) {
      finish(() => onCommit(next, 'pick'))
      return
    }
    setText(next)
    setCaret(item.from + item.value.length)
    setOpen(false)
    const at = item.from + item.value.length
    requestAnimationFrame(() => fieldRef.current?.setSelectionRange(at, at))
  }

  useLayoutEffect(() => {
    const field = fieldRef.current!
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }, [])

  useLayoutEffect(() => {
    const place = (): void => {
      const box = boxRef.current
      const field = fieldRef.current?.getBoundingClientRect()
      if (!box || !field) return
      const below = window.innerHeight - field.bottom - EDGE * 2
      const above = field.top - EDGE * 2
      const up = below < 160 && above > below
      box.style.maxHeight = `${Math.min(MAX_HEIGHT, up ? above : below)}px`
      const { width, height } = box.getBoundingClientRect()
      box.style.left = `${Math.max(EDGE, Math.min(field.left - 6, window.innerWidth - width - EDGE))}px`
      box.style.top = `${up ? field.top - 6 - height : field.bottom + 6}px`
    }
    place()
    boxRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  })

  const change = (next: string, at: number): void => {
    changed.current = true
    setText(next)
    setCaret(at)
    setOpen(true)
    // The closest file is ready to be chosen once a link is being typed
    setActive(next.trim() && (pickFirst || suggest(next, at)[0]?.from !== undefined) ? 0 : -1)
  }

  return (
    <>
      <textarea
        ref={fieldRef}
        rows={1}
        value={text}
        placeholder={placeholder}
        aria-label={label}
        aria-expanded={isOpen}
        role="combobox"
        aria-controls="reves-suggest"
        aria-activedescendant={isOpen && active >= 0 ? `reves-suggest-${active}` : undefined}
        spellCheck={false}
        className="np-field"
        onChange={(e) => change(e.target.value, e.target.selectionStart)}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onPaste={(e) => {
          if (onPasteFiles?.(e.clipboardData)) {
            e.preventDefault()
            finish(onCancel)
          }
        }}
        onBlur={(e) => {
          // Another window is in front, but the field is still in use
          if (document.activeElement === e.target) return
          finish(() => onCommit(text, 'blur'))
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            finish(onCancel)
          } else if (isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            const step = e.key === 'ArrowDown' ? 1 : -1
            setActive((active + step + items.length + (active < 0 && step < 0 ? 1 : 0)) % items.length)
          } else if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && isOpen && active >= 0)) {
            e.preventDefault()
            if (isOpen && items[active]) pick(items[active])
            else finish(() => onCommit(text, 'enter'))
          } else if (e.key === 'Backspace' && text === '' && onBackspace) {
            e.preventDefault()
            finish(onBackspace)
          }
        }}
      />
      {isOpen &&
        createPortal(
          <div ref={boxRef} className="np-suggest" onMouseDown={(e) => e.preventDefault()}>
            <div role="listbox" id="reves-suggest">
              {items.map((item, i) => (
                <div
                  key={`${i}-${item.value}`}
                  id={`reves-suggest-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-active={i === active}
                  title={item.label}
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => pick(item)}
                >
                  {item.icon}
                  <span>
                    {item.label}
                    {item.under && <small>{item.under}</small>}
                  </span>
                  {item.detail && <em>{item.detail}</em>}
                </div>
              ))}
            </div>
            {hint && <footer>{hint}</footer>}
          </div>,
          document.body
        )}
    </>
  )
}
