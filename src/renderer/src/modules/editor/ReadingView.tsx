import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { FilteredImage } from '@/theme/FilteredImage'
import { startImageDrag } from './imageDrag'
import { hydrateMarkdown, resolveMediaUrl } from './hydrateMarkdown'
import { renderMarkdown } from './renderMarkdown'

type OpenImage = (src: string, alt: string) => void

export function NoteBanner({
  source,
  notePath,
  onOpenImage
}: {
  source: string
  notePath: string
  onOpenImage: OpenImage
}): JSX.Element | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    resolveMediaUrl(source, notePath).then((u) => {
      if (!cancelled) setUrl(u)
    })
    return () => {
      cancelled = true
    }
  }, [source, notePath])

  if (!url) return null
  return (
    <FilteredImage
      src={url}
      alt={source}
      title="Click to enlarge"
      onClick={() => onOpenImage(url, source)}
      onError={() => setUrl(null)}
      onDragStart={(e) => startImageDrag(e.nativeEvent, url)}
      className="reves-banner"
    />
  )
}

function formatProperty(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.map(formatProperty).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function PropertiesPanel({ properties }: { properties: Record<string, unknown> }): JSX.Element {
  const [open, setOpen] = useState(false)
  const entries = Object.entries(properties)
  return (
    <div className="reves-properties mb-5 text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 text-2xs text-fg-subtle hover:text-fg-secondary"
      >
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        <span>
          {entries.length} {entries.length === 1 ? 'property' : 'properties'}
        </span>
      </button>
      {open && (
        <div className="mt-2 grid grid-cols-[140px_1fr] gap-y-1.5 gap-x-3 rounded-lg border border-border-subtle bg-bg-elevated/60 p-3.5">
          {entries.map(([k, v]) => (
            <div key={k} className="contents">
              <span className="text-fg-muted font-medium truncate">{k}</span>
              <span className="text-fg-primary break-words min-w-0">{formatProperty(v)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ReadingView({
  body,
  frontmatter,
  notePath,
  onOpenImage
}: {
  body: string
  frontmatter: Record<string, unknown> | null
  notePath: string
  onOpenImage: OpenImage
}): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const html = useMemo(() => renderMarkdown(body), [body])

  useEffect(() => {
    // A fresh child per render, so listeners from the previous one go away with it
    const content = document.createElement('div')
    content.innerHTML = html
    hostRef.current?.replaceChildren(content)
    hydrateMarkdown(content, { notePath, onOpenImage })
  }, [html, notePath, onOpenImage])

  return (
    <div className="reves-reading-page max-w-3xl mx-auto px-8 py-7 selectable">
      {frontmatter && Object.keys(frontmatter).length > 0 && (
        <PropertiesPanel properties={frontmatter} />
      )}
      <div ref={hostRef} className="reves-markdown-reading" />
    </div>
  )
}
