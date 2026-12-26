import type { FileNode, SortField, SortOrder } from './types'

export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/')
}

export function isSamePath(a: string, b: string): boolean {
  return normalizePath(a).toLowerCase() === normalizePath(b).toLowerCase()
}

export function isMarkdownPath(p: string): boolean {
  return /\.(md|markdown)$/i.test(p)
}

/** File name as shown in the UI: Markdown extensions are hidden unless the user opts in. */
export function displayFileName(name: string, hideMarkdown = true): string {
  return hideMarkdown ? name.replace(/\.(md|markdown)$/i, '') : name
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const val = bytes / Math.pow(1024, i)
  return `${val >= 100 || i === 0 ? Math.round(val) : val.toFixed(1)} ${units[i]}`
}

export function formatRelativeDate(timestamp: number): string {
  const diff = Date.now() - timestamp
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(timestamp).toLocaleDateString()
}

export function getFileCategory(
  extension: string
): 'markdown' | 'pdf' | 'image' | 'audio' | 'video' | 'text' | 'other' {
  const ext = extension.toLowerCase()
  if (['.md', '.markdown', '.mdx'].includes(ext)) return 'markdown'
  if (ext === '.pdf') return 'pdf'
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif', '.ico', '.tif', '.tiff'].includes(ext)) {
    return 'image'
  }
  if (['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.opus'].includes(ext)) return 'audio'
  if (['.mp4', '.mkv', '.webm', '.mov', '.avi'].includes(ext)) return 'video'
  if (['.txt', '.json', '.yaml', '.yml', '.csv', '.css', '.js', '.ts', '.tsx', '.html', '.xml', '.base'].includes(ext)) {
    return 'text'
  }
  return 'other'
}

export function sortFileNodes(
  nodes: FileNode[],
  sortBy: SortField,
  sortOrder: SortOrder
): FileNode[] {
  const dirFactor = sortOrder === 'asc' ? 1 : -1
  return [...nodes]
    .sort((a, b) => {
      // Directories always come first
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
      let cmp = 0
      switch (sortBy) {
        case 'modified':
          cmp = a.modifiedAt - b.modifiedAt
          break
        case 'size':
          cmp = a.size - b.size
          break
        case 'type':
          cmp = a.extension.localeCompare(b.extension) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
          break
        case 'name':
        default:
          cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
          break
      }
      return cmp * dirFactor
    })
    .map((node) =>
      node.children ? { ...node, children: sortFileNodes(node.children, sortBy, sortOrder) } : node
    )
}

export function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '')
  if (cleaned.length !== 6) return `rgba(124, 140, 245, ${alpha})`
  const r = parseInt(cleaned.slice(0, 2), 16)
  const g = parseInt(cleaned.slice(2, 4), 16)
  const b = parseInt(cleaned.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function darkenHex(hex: string, amount = 0.14): string {
  const cleaned = hex.replace('#', '')
  if (cleaned.length !== 6) return hex
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)))
  const r = clamp(parseInt(cleaned.slice(0, 2), 16) * (1 - amount))
  const g = clamp(parseInt(cleaned.slice(2, 4), 16) * (1 - amount))
  const b = clamp(parseInt(cleaned.slice(4, 6), 16) * (1 - amount))
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`
}

/** Tag filter value for "No tags". Tags are stored without "#", so it can never match a real one. */
export const NO_TAGS = '#none'

/**
 * Parts of [[wiki links]], as regular expression source. File names may hold single
 * brackets, like [[Album [Live].mp3]], so only a double bracket ends a link.
 */
export const LINK_INNER = String.raw`(?:[^\[\]\n]|\[(?!\[)|\](?!\]))+`
/** The same, up to the #heading or |label */
export const LINK_TARGET = String.raw`(?:[^\[\]|#\n]|\[(?!\[)|\](?!\]))+`
