import { LINK_INNER } from '@shared/utils'
import MarkdownIt from 'markdown-it'
import { parseEmbedSpec, parseImageSpec, sanitizeHtml, type ParsedEmbed } from './embedUtils'

/*
 * Turns note Markdown into sanitized HTML. Embeds and math are emitted as inert
 * placeholders, which hydrateMarkdown() replaces with live elements.
 */

const md = new MarkdownIt({ html: true, linkify: true, typographer: true, breaks: true })
// Without this, "Chambre.md" becomes a web link because .md is a real domain ending
md.linkify.set({ fuzzyLink: false })

const esc = md.utils.escapeHtml

function embedHtml(spec: ParsedEmbed): string {
  return `<span class="reves-embed" data-embed="${esc(JSON.stringify(spec))}"></span>`
}

function mathHtml(tex: string, display: boolean): string {
  return `<span class="reves-math" data-tex="${esc(tex)}"${display ? ' data-display="1"' : ''}></span>`
}

const WIKI_RE = new RegExp(String.raw`^(!?)\[\[(${LINK_INNER})\]\]`)

// ![[embed]] and [[link]]
md.inline.ruler.before('link', 'reves_wiki', (state, silent) => {
  const match = WIKI_RE.exec(state.src.slice(state.pos, state.pos + 1000))
  if (!match) return false
  if (!silent) {
    const token = state.push(match[1] ? 'reves_embed' : 'reves_wikilink', '', 0)
    token.content = match[2]
  }
  state.pos += match[0].length
  return true
})
// "!" is claimed by the image rule and "[" by the link rule, so both stop the text rule already
md.renderer.rules.reves_embed = (tokens, idx) => embedHtml(parseEmbedSpec(tokens[idx].content))
md.renderer.rules.reves_wikilink = (tokens, idx) => {
  const [link, ...alias] = tokens[idx].content.split('|')
  const label = alias.join('|').trim() || link.trim().replace(/^#/, '')
  return `<a class="reves-wikilink" href="#" data-wiki="${esc(link.trim())}">${esc(label)}</a>`
}

md.renderer.rules.image = (tokens, idx) => {
  const token = tokens[idx]
  return embedHtml(parseImageSpec(token.content, String(token.attrGet('src') ?? '')))
}

// The mark that links to a paragraph use: "Some text ^a1b2c3"
md.inline.ruler.push('reves_block_id', (state, silent) => {
  if (state.src[state.pos] !== '^' || (state.pos > 0 && !/\s/.test(state.src[state.pos - 1]))) return false
  const match = /^\^([A-Za-z0-9-]+)[ \t]*(?=\n|$)/.exec(state.src.slice(state.pos))
  if (!match) return false
  if (!silent) state.push('reves_block_id', '', 0).content = match[1].toLowerCase()
  state.pos += match[0].length
  return true
})
md.renderer.rules.reves_block_id = (tokens, idx) => `<span data-block="${esc(tokens[idx].content)}"></span>`

// #tag bubbles
md.inline.ruler.push('reves_tag', (state, silent) => {
  if (state.src[state.pos] !== '#') return false
  if (state.pos > 0 && !/[\s(]/.test(state.src[state.pos - 1])) return false
  const match = /^#(?=[^\s]*[\p{L}_])([\p{L}\p{N}_/-]+)/u.exec(state.src.slice(state.pos))
  if (!match) return false
  if (!silent) state.push('reves_tag', '', 0).content = match[1]
  state.pos += match[0].length
  return true
})
md.renderer.rules.reves_tag = (tokens, idx) => {
  const tag = esc(tokens[idx].content)
  return `<a class="reves-tag" href="#" data-tag="${tag}">#${tag}</a>`
}

// $inline$ and $$display$$ math. "$5 and $10" stays text, as in Obsidian and Pandoc.
md.inline.ruler.before('escape', 'reves_math', (state, silent) => {
  if (state.src[state.pos] !== '$') return false
  const rest = state.src.slice(state.pos)
  const match =
    /^\$\$([\s\S]+?)\$\$/.exec(rest) ?? /^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(rest)
  if (!match) return false
  if (!silent) {
    const token = state.push('reves_math', '', 0)
    token.content = match[1]
    token.meta = { display: match[0].startsWith('$$') }
  }
  state.pos += match[0].length
  return true
})
md.block.ruler.before(
  'fence',
  'reves_math_block',
  (state, startLine, endLine, silent) => {
    const lineText = (n: number): string =>
      state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n])
    if (!lineText(startLine).startsWith('$$')) return false
    let next = startLine
    let tex = lineText(startLine).slice(2)
    while (!tex.trimEnd().endsWith('$$')) {
      next++
      if (next >= endLine) return false
      tex += `\n${lineText(next)}`
    }
    if (silent) return true
    const token = state.push('reves_math', '', 0)
    token.content = tex.trimEnd().slice(0, -2)
    token.meta = { display: true }
    token.map = [startLine, next + 1]
    state.line = next + 1
    return true
  },
  { alt: ['paragraph', 'blockquote', 'list'] }
)
md.renderer.rules.reves_math = (tokens, idx) =>
  mathHtml(tokens[idx].content, Boolean(tokens[idx].meta?.display))

/**
 * Markdown is not parsed inside raw HTML blocks, so <center>![[a.gif]]</center> would print
 * the brackets. Giving the tags their own paragraphs fixes that. Also accepts a second
 * opening tag used as the closing one: <center>text<center>.
 */
function normalizeCenter(source: string): string {
  if (!/<center>/i.test(source)) return source
  let fence = ''
  return source
    .split('\n')
    .map((line) => {
      const mark = line.match(/^\s*(```+|~~~+)/)?.[1]
      if (mark) {
        if (!fence) fence = mark
        else if (mark.startsWith(fence)) fence = ''
        return line
      }
      if (fence || !/^\s*<\/?center>|<\/?center>\s*$/i.test(line) || /`/.test(line)) return line
      return line
        .replace(/<center>((?:(?!<\/?center>).)+)<center>/gi, '<center>$1</center>')
        .replace(/\s*(<\/?center>)\s*/gi, '\n\n$1\n\n')
    })
    .join('\n')
}

export function renderMarkdown(source: string): string {
  return sanitizeHtml(md.render(normalizeCenter(source)))
}

export function renderInlineMarkdown(source: string): string {
  return sanitizeHtml(md.renderInline(source))
}
