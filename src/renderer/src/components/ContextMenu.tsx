import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface ContextMenuItem {
  label?: string
  icon?: JSX.Element
  shortcut?: string
  danger?: boolean
  disabled?: boolean
  separator?: boolean
  onClick?: () => void
}

interface ContextMenuProps {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
}

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps): JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const pad = 8
    const left = x + rect.width + pad > window.innerWidth ? window.innerWidth - rect.width - pad : x
    const top = y + rect.height + pad > window.innerHeight ? window.innerHeight - rect.height - pad : y
    setPos({ left: Math.max(pad, left), top: Math.max(pad, top) })
  }, [x, y])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    const onPointerDown = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [onClose])

  return (
    <div
      ref={menuRef}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 min-w-[196px] max-h-[calc(100vh-16px)] overflow-y-auto overscroll-contain py-1 rounded-md bg-bg-elevated border border-border-default shadow-xl shadow-black/40 animate-fade-in"
    >
      {items.map((item, idx) => {
        if (item.separator) {
          return <div key={`sep-${idx}`} className="my-1 border-t border-border-subtle" />
        }
        return (
          <button
            key={item.label ?? idx}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return
              item.onClick?.()
              onClose()
            }}
            className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 text-left text-xs transition-colors ${
              item.disabled
                ? 'text-fg-subtle cursor-not-allowed'
                : item.danger
                  ? 'text-status-danger hover:bg-status-dangerSoft'
                  : 'text-fg-primary hover:bg-bg-hover'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {item.icon && <span className="w-3.5 h-3.5 shrink-0 opacity-80">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <span className="text-2xs text-fg-muted shrink-0">{item.shortcut}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
