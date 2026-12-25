import katex from 'katex'

export type EmbedKind = 'image' | 'audio' | 'video' | 'pdf' | 'note' | 'other'

export interface ParsedEmbed {
  target: string
  width?: number
  height?: number
  label?: string
  kind: EmbedKind
}

export function getEmbedKind(target: string): EmbedKind {
  const lower = target.trim().toLowerCase()
  if (/\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(lower)) return 'image'
  if (/\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i.test(lower)) return 'audio'
  if (/\.(mp4|webm|mov|mkv|ogv)$/i.test(lower)) return 'video'
  if (/\.pdf$/i.test(lower)) return 'pdf'
  if (/\.(md|markdown)$/i.test(lower) || !/\.[a-z0-9]{1,8}$/i.test(lower)) return 'note'
  return 'other'
}

/**
 * Parses Obsidian-style embed/link parameters:
 *   "image.png|700" -> { target: "image.png", width: 700 }
 *   "image.png|700x400" -> { target: "image.png", width: 700, height: 400 }
 *   "Note|Alias" -> { target: "Note", label: "Alias" }
 */
export function parseEmbedSpec(rawInner: string): ParsedEmbed {
  const parts = rawInner.split('|')
  const target = (parts[0] ?? '').split('#')[0].trim()
  const param = parts.slice(1).join('|').trim()

  let width: number | undefined
  let height: number | undefined
  let label: string | undefined

  if (param) {
    const dimMatch = param.match(/^(\d{1,5})(?:x(\d{1,5}))?$/i)
    if (dimMatch) {
      width = parseInt(dimMatch[1], 10)
      if (dimMatch[2]) height = parseInt(dimMatch[2], 10)
    } else {
      label = param
    }
  }

  return {
    target,
    width,
    height,
    label,
    kind: getEmbedKind(target)
  }
}

export function parseBannerSource(rawBanner: unknown): string | null {
  if (typeof rawBanner !== 'string') return null
  const trimmed = rawBanner.trim()
  if (!trimmed) return null
  // Handle "[[image.png]]" or "![[image.png|...]]"
  const wikiMatch = trimmed.match(/^!?\[\[([^\]|#]+)(?:[^\]]*)\]\]$/)
  if (wikiMatch) return wikiMatch[1].trim()
  // Handle markdown image ![alt](path)
  const mdMatch = trimmed.match(/^!\[[^\]]*\]\(([^)]+)\)$/)
  if (mdMatch) return mdMatch[1].trim()
  return trimmed
}

/**
 * Basic HTML sanitizer for user notes in Reading mode:
 * Keeps safe formatting tags like <center>, <div>, <span>, <u>, <br>, <details>, <summary>, <mark>, etc.
 * Strips <script>, <style>, <object>, <embed>, and inline on* event handlers / javascript: URLs.
 */
export function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(object|applet|form)[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2')
}

export function renderLatexToHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false
    })
  } catch {
    return tex
  }
}

export function buildSizeStyle(width?: number, height?: number): string {
  const parts: string[] = []
  if (width && width > 0) parts.push(`width:${width}px;max-width:100%`)
  if (height && height > 0) parts.push(`height:${height}px`)
  return parts.join(';')
}
