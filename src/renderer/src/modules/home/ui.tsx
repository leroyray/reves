import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ImageOff, X } from 'lucide-react'
import type { VaultFile } from '@shared/types'
import { getFileCategory } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { imageUrl, useDashboardStore } from './dashboardStore'

export function Modal({
  title,
  onClose,
  children,
  wide = false
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('input, select, textarea')?.focus()
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      before?.focus?.()
    }
  }, [])
  return createPortal(
    <div className="hm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`hm-modal ${wide ? 'hm-modal-wide' : ''}`}
      >
        <header className="hm-modal-head">
          <h2>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X />
          </IconButton>
        </header>
        <div className="hm-modal-body">{children}</div>
      </div>
    </div>,
    document.body
  )
}

export function IconButton({
  label,
  onClick,
  children,
  active,
  className = ''
}: {
  label: string
  onClick: () => void
  children: ReactNode
  active?: boolean
  className?: string
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={`hm-icon ${className}`}
    >
      {children}
    </button>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <label className="hm-field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function Check({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}): JSX.Element {
  return (
    <label className="hm-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function FolderSelect({
  value,
  onChange,
  label,
  emptyLabel = 'Workspace root'
}: {
  value: string
  onChange: (folder: string) => void
  label: string
  emptyLabel?: string
}): JSX.Element {
  const [folders, setFolders] = useState<string[]>([])
  useEffect(() => {
    window.reves.index.listFolders().then((res) => setFolders(res.data ?? []))
  }, [])
  return (
    <select aria-label={label} className="hm-input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {value && !folders.includes(value) && <option value={value}>{value} (not found)</option>}
      {folders.map((f) => (
        <option key={f} value={f}>
          {f}
        </option>
      ))}
    </select>
  )
}

/** Choose a picture from the computer, the workspace, or a web address. */
export function ImageField({
  value,
  onChange,
  emptyText = 'No image'
}: {
  value: string | null
  onChange: (image: string | null) => void
  emptyText?: string
}): JSX.Element {
  const root = useDashboardStore((s) => s.root)
  const notify = useAppStore((s) => s.notify)
  const [browsing, setBrowsing] = useState(false)
  const [images, setImages] = useState<VaultFile[]>([])
  const [filter, setFilter] = useState('')
  const url = imageUrl(root, value)

  useEffect(() => {
    if (!browsing) return
    window.reves.index.listFiles().then((res) =>
      setImages((res.data ?? []).filter((f) => getFileCategory(`.${f.ext}`) === 'image' && !/^tiff?$/.test(f.ext)))
    )
  }, [browsing])

  const needle = filter.trim().toLowerCase()
  const isLink = /^https:\/\/\S+$/i.test(filter.trim())
  const shown = images.filter((f) => f.relativePath.toLowerCase().includes(needle)).slice(0, 60)

  return (
    <div>
      <div className="hm-image-field">
        {url ? <img src={url} alt="" /> : <div className="hm-image-none"><ImageOff /> {emptyText}</div>}
        <div className="hm-image-buttons">
          <button
            type="button"
            className="hm-btn"
            onClick={async () => {
              const res = await window.reves.dashboard.pickImage()
              if (res.ok && res.data) onChange(res.data)
              else if (res.error) notify(res.error, 'error')
            }}
          >
            From computer…
          </button>
          <button type="button" className="hm-btn" aria-expanded={browsing} onClick={() => setBrowsing((b) => !b)}>
            From workspace or link…
          </button>
          {value && (
            <button type="button" className="hm-btn" onClick={() => onChange(null)}>
              Remove
            </button>
          )}
        </div>
      </div>
      {browsing && (
        <div className="hm-browse">
          <input
            className="hm-input"
            aria-label="Filter images, or paste an https link"
            placeholder="Filter images, or paste an https:// link"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {isLink ? (
            <button type="button" className="hm-btn hm-btn-main" onClick={() => onChange(filter.trim())}>
              Use this link
            </button>
          ) : (
            <div className="hm-thumbs">
              {shown.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  title={f.relativePath}
                  aria-label={f.name}
                  aria-pressed={f.relativePath === value}
                  onClick={() => onChange(f.relativePath)}
                >
                  <img src={imageUrl(root, f.relativePath) ?? ''} alt="" loading="lazy" />
                </button>
              ))}
              {shown.length === 0 && <p className="hm-hint">No images found.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
