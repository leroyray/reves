import { LINK_INNER, LINK_TARGET } from '@shared/utils'
import { parse as parseYaml } from 'yaml'

export type EmbedKind = 'image' | 'audio' | 'video' | 'pdf' | 'note' | 'other'

export interface ParsedEmbed {
  target: string
  heading?: string
  width?: number
  height?: number
  label?: string
  kind: EmbedKind
}

export function getEmbedKind(target: string): EmbedKind {
  const clean = target.trim().split(/[?#]/)[0]
  if (/\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(clean)) return 'image'
  if (/\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i.test(clean)) return 'audio'
  if (/\.(mp4|webm|mov|mkv|ogv)$/i.test(clean)) return 'video'
  if (/\.pdf$/i.test(clean)) return 'pdf'
  if (/\.(md|markdown)$/i.test(clean) || !/\.[a-z0-9]{1,8}$/i.test(clean)) return 'note'
  return 'other'
}

/** Splits "caption|700x400" into a label and a size. The size is always the last segment. */
function parseParams(parts: string[]): Pick<ParsedEmbed, 'width' | 'height' | 'label'> {
  const rest = [...parts]
  const size = rest[rest.length - 1]?.trim().match(/^(\d{1,5})(?:x(\d{1,5}))?$/i)
  if (size) rest.pop()
  return {
    width: size ? Number(size[1]) : undefined,
    height: size?.[2] ? Number(size[2]) : undefined,
    label: rest.join('|').trim() || undefined
  }
}

/** Parses the inside of ![[target#heading|label|700x400]]. */
export function parseEmbedSpec(rawInner: string): ParsedEmbed {
  const [link, ...params] = rawInner.split('|')
  const [target, ...heading] = link.split('#')
  return {
    target: target.trim(),
    heading: heading.join('#').trim() || undefined,
    ...parseParams(params),
    kind: getEmbedKind(target)
  }
}

/** Parses a standard Markdown image: ![label|700](src). */
export function parseImageSpec(alt: string, src: string): ParsedEmbed {
  let target = src
  try {
    target = decodeURIComponent(src)
  } catch {
    // Keep malformed escapes as they are
  }
  const kind = getEmbedKind(target)
  return {
    target,
    ...parseParams(alt.split('|')),
    kind: kind === 'note' || kind === 'other' ? 'image' : kind
  }
}

export const EMBED_SOURCE_RE = new RegExp(String.raw`!\[\[(${LINK_INNER})\]\]|!\[([^\]\n]*)\]\(([^)\n]+)\)`, 'g')

/** Rewrites the size of the nth embed in a piece of Markdown source. */
export function resizeEmbedInSource(
  source: string,
  index: number,
  width: number,
  height?: number
): string {
  let i = -1
  const size = height ? `${width}x${height}` : `${width}`
  return source.replace(EMBED_SOURCE_RE, (full, wiki?: string, alt?: string, src?: string) => {
    i++
    if (i !== index) return full
    if (wiki !== undefined) {
      const { label } = parseEmbedSpec(wiki)
      return `![[${[wiki.split('|')[0], label, size].filter(Boolean).join('|')}]]`
    }
    const { label } = parseParams((alt ?? '').split('|'))
    return `![${label ?? ''}|${size}](${src})`
  })
}

const LINK_RE = new RegExp(String.raw`^!?\[\[(${LINK_TARGET})[^\]]*\]\]$`)

/** Accepts "[[img.png]]", [[img.png]] (which YAML reads as a nested list), ![alt](img.png) or a path. */
export function parseBannerSource(rawBanner: unknown): string | null {
  let value = rawBanner
  while (Array.isArray(value)) value = value[0]
  if (typeof value !== 'string' || !value.trim()) return null
  const trimmed = value.trim()
  const wiki = trimmed.match(LINK_RE)
  if (wiki) return wiki[1].trim()
  const md = trimmed.match(/^!\[[^\]]*\]\(([^)]+)\)$/)
  return md ? md[1].trim() : trimmed
}

export interface SplitNote {
  frontmatter: Record<string, unknown> | null
  body: string
  /** Offset of the body in the note, 0 when there are no properties. */
  bodyStart: number
}

let lastYaml: { raw: string; value: Record<string, unknown> | null } | null = null

export function splitFrontmatter(content: string): SplitNote {
  const match = content.startsWith('---')
    ? content.match(/^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/)
    : null
  if (!match) return { frontmatter: null, body: content, bodyStart: 0 }
  const raw = match[1] ?? ''
  if (lastYaml?.raw !== raw) {
    let value: Record<string, unknown> | null = null
    try {
      const parsed: unknown = parseYaml(raw)
      if (parsed === null || parsed === undefined) value = {}
      else if (typeof parsed === 'object' && !Array.isArray(parsed)) {
        value = parsed as Record<string, unknown>
      }
    } catch {
      // Not valid YAML: show it as ordinary text so it can be fixed
    }
    lastYaml = { raw, value }
  }
  if (!lastYaml.value) return { frontmatter: null, body: content, bodyStart: 0 }
  return {
    frontmatter: lastYaml.value,
    body: content.slice(match[0].length),
    bodyStart: match[0].length
  }
}

const ALLOWED_TAGS = new Set(
  (
    'a abbr audio b blockquote br caption center cite code col colgroup dd del details dfn div dl dt em ' +
    'figcaption figure font h1 h2 h3 h4 h5 h6 hr i iframe img ins kbd li mark ol p pre q rp rt ruby s samp ' +
    'small source span strike strong sub summary sup table tbody td tfoot th thead tr tt u ul var video wbr'
  ).split(' ')
)
const DROP_WITH_CONTENT = new Set(
  'script style object embed applet template noscript svg math title textarea select'.split(' ')
)
const ALLOWED_ATTRS = new Set(
  (
    'align alt bgcolor border cellpadding cellspacing class color colspan controls dir face height href lang ' +
    'loop muted open rowspan size span src start style title type valign width allowfullscreen ' +
    'data-embed data-tex data-display data-wiki data-tag'
  ).split(' ')
)

/** Allowlist sanitizer for HTML written inside notes. Nothing outside the lists above survives. */
export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const clean = (parent: Element): void => {
    for (const el of Array.from(parent.children)) {
      const tag = el.localName
      if (DROP_WITH_CONTENT.has(tag)) {
        el.remove()
        continue
      }
      clean(el)
      if (!ALLOWED_TAGS.has(tag)) {
        el.replaceWith(...Array.from(el.childNodes))
        continue
      }
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase()
        const value = attr.value.replace(/[\u0000-\u0020]/g, '').toLowerCase()
        const badUrl =
          (name === 'href' || name === 'src') &&
          /^[a-z][a-z0-9+.-]*:/.test(value) &&
          !/^(https?:|mailto:|data:image\/)/.test(value)
        const badStyle = name === 'style' && /url\(|expression|position:(fixed|sticky)/.test(value)
        if (!ALLOWED_ATTRS.has(name) || badUrl || badStyle) el.removeAttribute(attr.name)
      }
      if (tag === 'iframe') {
        if (!/^https:/i.test(el.getAttribute('src') ?? '')) {
          el.remove()
          continue
        }
        el.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation')
      }
    }
  }
  clean(doc.body)
  return doc.body.innerHTML
}
