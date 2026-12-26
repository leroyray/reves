import { useEffect, useState } from 'react'
import { ExternalLink, FolderOpen, Pin, PinOff, Star } from 'lucide-react'
import type { FileInfo } from '@shared/types'
import { formatFileSize, getFileCategory, isSamePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { FileTypeIcon } from './IconHelper'
import { MarkdownEditorView } from '@/modules/editor/MarkdownEditorView'
import { BaseView } from '@/modules/base/BaseView'
import { AudioFile } from '@/modules/music/AudioFile'
import { PdfTab } from '@/modules/pdf/PdfReader'
import { ImageLightbox } from './ImageLightbox'

interface FilePreviewProps {
  filePath: string
}

export function FilePreview({ filePath }: FilePreviewProps): JSX.Element {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return <MarkdownEditorView key={filePath} filePath={filePath} />
  }
  if (lower.endsWith('.base')) return <BaseView key={filePath} filePath={filePath} />
  return <GenericFilePreview key={filePath} filePath={filePath} />
}

function GenericFilePreview({ filePath }: FilePreviewProps): JSX.Element {
  const [info, setInfo] = useState<FileInfo | null>(null)
  const [textContent, setTextContent] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const openExternal = useAppStore((s) => s.openExternal)
  const revealInExplorer = useAppStore((s) => s.revealInExplorer)
  const togglePinPath = useAppStore((s) => s.togglePinPath)
  const pinnedPaths = useAppStore((s) => s.metadata.pinnedPaths)
  const toggleFavoritePath = useAppStore((s) => s.toggleFavoritePath)
  const favoritePaths = useAppStore((s) => s.metadata.favoritePaths)
  const [enlarged, setEnlarged] = useState(false)
  const isFavorite = favoritePaths.some((p) => isSamePath(p, filePath))
  const isPinned = pinnedPaths.some((p) => isSamePath(p, filePath))

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setTextContent(null)

    const load = async (): Promise<void> => {
      const infoRes = await window.reves.fs.getInfo(filePath)
      if (cancelled) return
      if (!infoRes.ok || !infoRes.data) {
        setError(infoRes.error ?? 'Could not access file.')
        setLoading(false)
        return
      }
      setInfo(infoRes.data)
      const category = getFileCategory(infoRes.data.extension)
      if (category === 'markdown' || category === 'text') {
        if (infoRes.data.size <= 2 * 1024 * 1024) {
          const textRes = await window.reves.fs.readFileText(filePath)
          if (!cancelled && textRes.ok) {
            setTextContent(textRes.data ?? '')
          }
        }
      }
      setLoading(false)
    }

    load()
    return () => {
      cancelled = true
    }
  }, [filePath])

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-fg-muted">
        Loading file...
      </div>
    )
  }

  if (error || !info) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-medium text-fg-primary">Unable to open file</p>
        <p className="mt-1 text-xs text-fg-muted">{error ?? 'File not found on disk.'}</p>
      </div>
    )
  }

  const category = getFileCategory(info.extension)
  const fileUrl = `reves-file://local?path=${encodeURIComponent(info.path)}`

  return (
    <div className="h-full flex flex-col overflow-hidden bg-bg-surface">
      {/* Header strip */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-2.5 border-b border-border-subtle">
        <div className="flex items-center gap-2 min-w-0">
          <FileTypeIcon extension={info.extension} className="w-4 h-4 shrink-0" />
          <span className="text-xs font-medium text-fg-primary truncate">{info.name}</span>
          <span className="text-2xs text-fg-subtle shrink-0">
            {formatFileSize(info.size)} · Modified {new Date(info.modifiedAt).toLocaleString()}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => toggleFavoritePath(info.path)}
            title={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
            className="px-2 py-1 rounded text-2xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover flex items-center gap-1 transition-colors"
          >
            <Star className={`w-3 h-3 ${isFavorite ? 'text-[#d49a47] fill-[#d49a47]' : ''}`} />
            <span>Favorite</span>
          </button>
          <button
            type="button"
            onClick={() => togglePinPath(info.path)}
            title={isPinned ? 'Unpin from Top of Folder' : 'Pin to Top of Folder'}
            className="px-2 py-1 rounded text-2xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover flex items-center gap-1 transition-colors"
          >
            {isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
            <span>{isPinned ? 'Unpin' : 'Pin'}</span>
          </button>
          <button
            type="button"
            onClick={() => revealInExplorer(info.path)}
            className="px-2 py-1 rounded text-2xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover flex items-center gap-1 transition-colors"
          >
            <FolderOpen className="w-3 h-3" />
            <span>Reveal</span>
          </button>
          <button
            type="button"
            onClick={() => openExternal(info.path)}
            className="px-2 py-1 rounded text-2xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover flex items-center gap-1 transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Open Externally</span>
          </button>
        </div>
      </div>

      {/* Preview Body */}
      <div className={`flex-1 min-h-0 ${category === 'pdf' ? '' : 'overflow-auto p-6'}`}>
        {(category === 'markdown' || category === 'text') && textContent !== null ? (
          <div className="max-w-3xl mx-auto">
            <pre className="selectable whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed text-fg-primary">
              {textContent || <span className="text-fg-subtle italic">Empty file</span>}
            </pre>
          </div>
        ) : category === 'image' ? (
          <div className="h-full flex flex-col items-center justify-center gap-3">
            <img
              src={fileUrl}
              alt={info.name}
              onClick={() => setEnlarged(true)}
              className="cursor-zoom-in max-w-full max-h-full object-contain rounded border border-border-subtle"
            />
            {enlarged && (
              <ImageLightbox
                image={{ src: fileUrl, alt: info.name }}
                onClose={() => setEnlarged(false)}
              />
            )}
          </div>
        ) : category === 'pdf' ? (
          <PdfTab path={info.path} title={info.name.replace(/\.pdf$/i, '')} />
        ) : category === 'audio' ? (
          <div className="h-full flex items-center justify-center">
            <AudioFile path={filePath} />
          </div>
        ) : category === 'video' ? (
          <div className="h-full flex items-center justify-center">
            <video controls src={fileUrl} className="max-w-full max-h-full rounded" />
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
            <FileTypeIcon extension={info.extension} className="w-10 h-10 mb-3" />
            <h3 className="text-sm font-medium text-fg-primary">{info.name}</h3>
            <p className="mt-1.5 text-xs text-fg-muted leading-relaxed">
              Rêves has no built-in preview for this file format.
            </p>
            <button
              type="button"
              onClick={() => openExternal(info.path)}
              className="mt-4 px-3 py-1.5 rounded-md bg-bg-elevated border border-border-default hover:border-accent text-xs text-fg-primary transition-colors"
            >
              Open with Default App
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
