import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import type { GraphData, GraphNode } from '@shared/types'
import { formatFileSize, getFileCategory, isMarkdownPath } from '@shared/utils'
import { ImageLightbox } from '@/components/ImageLightbox'
import { parseBannerSource, splitFrontmatter, type ParsedEmbed } from '@/modules/editor/embedUtils'
import { toFileUrl } from '@/modules/editor/fileUrl'
import { hydrateMarkdown } from '@/modules/editor/hydrateMarkdown'
import { NoteBanner } from '@/modules/editor/ReadingView'
import { renderMarkdown } from '@/modules/editor/renderMarkdown'

/** Enough to recognise a note. The rest is one click away. */
const PREVIEW_LENGTH = 2500

/** 0 turns the highlight off, 1 marks direct neighbours, 2 their neighbours too */
export type Reach = 0 | 1 | 2

interface Loaded {
  body: string
  banner: string | null
  modifiedAt: number
  size: number
  failed: boolean
}

function shorten(body: string): string {
  if (body.length <= PREVIEW_LENGTH) return body
  const cut = body.lastIndexOf('\n', PREVIEW_LENGTH)
  let text = body.slice(0, cut > PREVIEW_LENGTH / 2 ? cut : PREVIEW_LENGTH)
  // A code block left open would swallow the rest
  if ((text.match(/^```/gm)?.length ?? 0) % 2) text += '\n```'
  return `${text}\n\n…`
}

function NotePreview({ body, notePath, onOpenImage }: { body: string; notePath: string; onOpenImage: (src: string, alt: string) => void }): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const content = document.createElement('div')
    content.innerHTML = renderMarkdown(shorten(body))
    // Pictures are shown. Players, documents and other notes are only named, so a preview stays light.
    content.querySelectorAll<HTMLElement>('.reves-embed').forEach((el) => {
      let spec: ParsedEmbed | null = null
      try {
        spec = JSON.parse(el.dataset.embed ?? '') as ParsedEmbed
      } catch {
        /* named by the text below */
      }
      if (spec?.kind === 'image') return
      const name = document.createElement('span')
      name.className = 'text-fg-muted'
      name.textContent = `[${spec?.target.split(/[\\/]/).pop() ?? 'embed'}]`
      el.replaceWith(name)
    })
    hostRef.current?.replaceChildren(content)
    hydrateMarkdown(content, { notePath, onOpenImage })
  }, [body, notePath, onOpenImage])
  return <div ref={hostRef} className="reves-markdown-reading graph-preview" />
}

interface Props {
  node: GraphNode
  graph: GraphData
  colour: string
  reach: Reach
  small: boolean
  onReach: (reach: Reach) => void
  onOpen: () => void
  onFocus: () => void
  onClose: () => void
}

/** The window beside a clicked note. The graph moves it along with the note. */
export const NodeCard = forwardRef<HTMLDivElement, Props>(function NodeCard(
  { node, graph, colour, reach, small, onReach, onOpen, onFocus, onClose },
  ref
) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [folded, setFolded] = useState(false)
  const [picture, setPicture] = useState<{ src: string; alt: string } | null>(null)
  const openImage = useCallback((src: string, alt: string) => setPicture({ src, alt }), [])

  useEffect(() => {
    let cancelled = false
    setLoaded(null)
    if (!node.path) return
    const path = node.path
    const note = isMarkdownPath(path)
    Promise.all([window.reves.fs.getInfo(path), note ? window.reves.fs.readFileText(path) : null]).then(([info, text]) => {
      if (cancelled) return
      const parts = splitFrontmatter(text?.data ?? '')
      setLoaded({
        body: parts.body.trim(),
        banner: parseBannerSource(parts.frontmatter?.banner),
        modifiedAt: info.data?.modifiedAt ?? 0,
        size: info.data?.size ?? 0,
        failed: !info.ok || (text !== null && !text.ok)
      })
    })
    return () => {
      cancelled = true
    }
  }, [node.path])

  const id = node.id.toLowerCase()
  const incoming = graph.edges.filter((e) => e.target.toLowerCase() === id).length
  const outgoing = graph.edges.filter((e) => e.source.toLowerCase() === id).length
  const isPicture = node.path !== undefined && getFileCategory(node.extension) === 'image'
  const button = 'flex-1 py-1.5 rounded-md border border-border-default bg-bg-input text-xs font-medium text-fg-primary hover:bg-bg-hover'
  const icon = 'p-1 rounded border border-border-subtle text-fg-muted hover:text-fg-primary hover:bg-bg-hover'

  return (
    <>
      <div
        ref={ref}
        role="dialog"
        aria-label={`Preview of ${node.label}`}
        className="graph-card absolute top-0 left-0 rounded-lg bg-bg-elevated border border-border-default shadow-xl p-3 text-xs"
        style={{ width: small ? 230 : 290 }}
      >
        <div className="flex items-start gap-1.5">
          <h3 className="flex-1 min-w-0 text-sm font-semibold text-fg-primary break-words line-clamp-2">{node.label}</h3>
          <button type="button" className={icon} aria-label={folded ? 'Show preview' : 'Hide preview'} title={folded ? 'Show preview' : 'Hide preview'} onClick={() => setFolded((f) => !f)}>
            {folded ? <Plus className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
          </button>
          <button type="button" className={icon} aria-label="Close preview" title="Close" onClick={onClose}>
            <X className="w-3 h-3" />
          </button>
        </div>

        <div className="mt-1.5 flex items-start gap-2 text-2xs text-fg-secondary">
          <span className="mt-1 w-2 h-2 rounded-full shrink-0" style={{ background: colour }} />
          <span className="break-words min-w-0">{node.resolved ? (node.folder === '/' ? 'Workspace root' : node.folder) : 'This note does not exist yet'}</span>
        </div>
        <div className="mt-1.5 text-2xs text-fg-secondary">
          ↩ {incoming} backlink{incoming === 1 ? '' : 's'} · → {outgoing} outgoing
          {loaded && loaded.modifiedAt > 0 && ` · ${new Date(loaded.modifiedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`}
        </div>

        {!folded && node.path && (
          <div className="mt-2 overflow-y-auto rounded-md border border-border-subtle bg-bg-surface selectable" style={{ maxHeight: small ? 110 : 230 }}>
            {isPicture ? (
              <img src={toFileUrl(node.path)} alt={node.label} className="block w-full cursor-zoom-in" onClick={() => openImage(toFileUrl(node.path!), node.label)} />
            ) : !loaded ? (
              <p className="p-2.5 text-fg-muted">Loading…</p>
            ) : loaded.failed ? (
              <p className="p-2.5 text-fg-muted">This file could not be read.</p>
            ) : !isMarkdownPath(node.path) ? (
              <p className="p-2.5 text-fg-muted">
                {node.extension.slice(1).toUpperCase()} file, {formatFileSize(loaded.size)}
              </p>
            ) : (
              <>
                {loaded.banner && (
                  <div className="graph-preview-banner">
                    <NoteBanner source={loaded.banner} notePath={node.path} onOpenImage={openImage} />
                  </div>
                )}
                {loaded.body ? (
                  <div className="p-2.5">
                    <NotePreview body={loaded.body} notePath={node.path} onOpenImage={openImage} />
                  </div>
                ) : (
                  <p className="p-2.5 text-fg-muted">(empty note)</p>
                )}
              </>
            )}
          </div>
        )}

        <div className="mt-2.5 flex gap-2">
          <button type="button" className={button} onClick={onOpen}>
            {!node.resolved ? 'Create note' : isMarkdownPath(node.path ?? '') ? 'Open note' : 'Open file'}
          </button>
          <button type="button" className={button} onClick={onFocus}>
            Focus
          </button>
        </div>

        {!small && (
          <div className="mt-2.5 pt-2.5 border-t border-border-subtle flex items-center gap-2 text-2xs text-fg-muted">
            <span>Related</span>
            <div className="flex rounded-md border border-border-default p-0.5">
              {([1, 2] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={reach === n}
                  title={n === 1 ? 'Highlight linked notes' : 'Highlight linked notes and the notes linked to those'}
                  onClick={() => onReach(reach === n ? 0 : n)}
                  className={`px-2 py-0.5 rounded ${reach === n ? 'bg-accent text-accent-fg font-medium' : 'hover:text-fg-primary'}`}
                >
                  {n === 1 ? '1st' : '2nd'}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {picture && <ImageLightbox image={picture} onClose={() => setPicture(null)} />}
    </>
  )
})
