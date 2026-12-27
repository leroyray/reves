import { openLink } from '@/modules/browser/browserStore'
import { LINK_INNER } from '@shared/utils'
import {
  EditorState,
  StateField,
  type Extension,
  type Range,
  type Text,
  type Transaction
} from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import { useAppStore } from '@/store/useAppStore'
import { parseEmbedSpec, parseImageSpec, resizeEmbedInSource, splitFrontmatter, EMBED_SOURCE_RE } from './embedUtils'
import { applyEmbedSize, hydrateMarkdown } from './hydrateMarkdown'
import { renderInlineMarkdown, renderMarkdown } from './renderMarkdown'

const headingDecos = [1, 2, 3, 4, 5, 6].map((n) => Decoration.line({ class: `cm-md-h${n}` }))
const hiddenMark = Decoration.replace({})
const hiddenBlock = Decoration.replace({ block: true })
const boldDeco = Decoration.mark({ class: 'cm-md-bold' })
const italicDeco = Decoration.mark({ class: 'cm-md-italic' })
const strikeDeco = Decoration.mark({ class: 'cm-md-strike' })
const codeDeco = Decoration.mark({ class: 'cm-md-inline-code' })
const wikiLinkDeco = Decoration.mark({ class: 'cm-md-wikilink' })
const blockIdDeco = Decoration.mark({ class: 'cm-md-block-id' })
const tagDeco = Decoration.mark({ class: 'cm-md-tag' })
const quoteLineDeco = Decoration.line({ class: 'cm-md-quote' })
const hrLineDeco = Decoration.line({ class: 'cm-md-hr' })
const codeLineDeco = Decoration.line({ class: 'cm-md-codeblock' })

export interface LivePreviewCallbacks {
  notePath: string
  onOpenWikiLink: (target: string) => void
  onOpenImageLightbox: (src: string, alt: string) => void
}

const withoutSizes = (source: string): string => source.replace(/\|\d{1,5}(?:x\d{1,5})?(?=\])/gi, '')

/** Shows a piece of note source exactly as reading mode would. */
class RenderedWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly block: boolean,
    readonly callbacks: LivePreviewCallbacks
  ) {
    super()
  }

  eq(other: RenderedWidget): boolean {
    return (
      other.source === this.source &&
      other.block === this.block &&
      other.callbacks.notePath === this.callbacks.notePath
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement(this.block ? 'div' : 'span')
    dom.className = `cm-rendered reves-markdown-reading ${this.block ? 'cm-rendered-block' : ''}`
    dom.dataset.source = this.source
    const content = document.createElement(this.block ? 'div' : 'span')
    content.innerHTML = this.block
      ? renderMarkdown(this.source)
      : renderInlineMarkdown(this.source)
    dom.appendChild(content)

    // Reads the source from the DOM: updateDOM() may have changed it since creation
    const locate = (): { from: number; source: string } | null => {
      const source = dom.dataset.source ?? ''
      const from = view.posAtDOM(dom)
      return view.state.sliceDoc(from, from + source.length) === source ? { from, source } : null
    }

    hydrateMarkdown(content, {
      notePath: this.callbacks.notePath,
      onOpenImage: this.callbacks.onOpenImageLightbox,
      onLayout: () => view.requestMeasure(),
      onResize: (index, width, height) => {
        const at = locate()
        if (!at) return
        view.dispatch({
          changes: {
            from: at.from,
            to: at.from + at.source.length,
            insert: resizeEmbedInSource(at.source, index, width, height)
          }
        })
      }
    })

    const edit = document.createElement('button')
    edit.type = 'button'
    edit.className = 'cm-rendered-edit'
    edit.title = 'Edit source'
    edit.textContent = '</>'
    edit.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const at = locate()
      if (!at) return
      view.dispatch({ selection: { anchor: at.from } })
      view.focus()
    })
    dom.appendChild(edit)
    return dom
  }

  /** Resizing only changes numbers in the source, so keep the loaded media and restyle it. */
  updateDOM(dom: HTMLElement): boolean {
    const old = dom.dataset.source ?? ''
    if (dom.classList.contains('cm-rendered-block') !== this.block) return false
    if (withoutSizes(old) !== withoutSizes(this.source)) return false
    const hosts = Array.from(dom.querySelectorAll<HTMLElement>('.reves-embed'))
    const embeds = Array.from(
      this.source.matchAll(EMBED_SOURCE_RE)
    )
    if (hosts.length !== embeds.length) return false
    embeds.forEach((m, i) => {
      applyEmbedSize(hosts[i], m[1] ? parseEmbedSpec(m[1]) : parseImageSpec(m[2], m[3]))
    })
    dom.dataset.source = this.source
    return true
  }

  ignoreEvent(): boolean {
    return true
  }
}

const WIKI_LINK_RE = new RegExp(String.raw`\[\[(${LINK_INNER})\]\]`, 'g')
const WIKI_EMBED_RE = new RegExp(String.raw`!\[\[${LINK_INNER}\]\]`, 'g')
const LINKED_EMBED_RE = new RegExp(
  String.raw`\[\s*(?:!\[\[${LINK_INNER}\]\]|!\[[^\]\n]*\]\([^)\n]+\))\s*\]\([^)\n]+\)`,
  'g'
)
const ANY_LINK_RE = new RegExp(String.raw`!?\[\[(${LINK_INNER})\]\]|(?<!!)\[[^\]\n]*\]\(([^)\n]+)\)`, 'g')

interface LiveState {
  decorations: DecorationSet
  /** First editable offset; everything before it is the hidden properties block. */
  bodyStart: number
  activeFrom: number
  activeTo: number
}

const BLOCK_HTML_RE =
  /^\s{0,3}<(center|div|table|details|figure|section|p|ul|ol|dl|h[1-6]|blockquote|iframe|video|audio|img)\b/i
const INLINE_HTML_RE =
  /<(u|mark|sub|sup|kbd|b|i|em|strong|s|del|small|span|a|font|center)\b[^>\n]*>.*?<\/\1>/gi

function findBodyStart(doc: Text): number {
  if (doc.lines < 3 || doc.line(1).text.trimEnd() !== '---') return 0
  for (let i = 2; i < doc.lines; i++) {
    if (doc.line(i).text.trimEnd() === '---') {
      return splitFrontmatter(doc.sliceString(0, doc.line(i).to + 1)).bodyStart
    }
  }
  return 0
}

function buildLiveState(state: EditorState, callbacks: LivePreviewCallbacks): LiveState {
  const { doc } = state
  const sel = state.selection.main
  const activeFrom = doc.lineAt(sel.from).number
  const activeTo = doc.lineAt(sel.to).number
  const out: Range<Decoration>[] = []
  const isActive = (first: number, last = first): boolean => first <= activeTo && last >= activeFrom

  const bodyStart = findBodyStart(doc)
  if (bodyStart > 0) out.push(hiddenBlock.range(0, bodyStart - 1))

  let lineNo = bodyStart > 0 ? doc.lineAt(bodyStart).number : 1
  let fence = ''
  while (lineNo <= doc.lines) {
    const line = doc.line(lineNo)
    const text = line.text

    const mark = text.match(/^\s*(```+|~~~+)/)?.[1]
    if (mark || fence) {
      out.push(codeLineDeco.range(line.from))
      if (mark && !fence) fence = mark
      else if (mark?.startsWith(fence)) fence = ''
      lineNo++
      continue
    }

    // Blocks spanning several lines: $$math$$ and HTML
    let last = 0
    if (/^\s*\$\$/.test(text)) {
      if (/^\s*\$\$.+\$\$\s*$/.test(text)) last = lineNo
      else {
        for (let i = lineNo + 1; i <= doc.lines && !last; i++) {
          if (doc.line(i).text.trimEnd().endsWith('$$')) last = i
        }
      }
    } else {
      const tag = text.match(BLOCK_HTML_RE)?.[1].toLowerCase()
      if (tag) {
        const close = new RegExp(`</${tag}>`, 'i')
        for (let i = lineNo; i <= doc.lines && !last; i++) {
          const t = doc.line(i).text
          if (close.test(t)) last = i
          else if (tag !== 'center' && !t.trim()) last = i - 1
        }
        // Never closed: treat only this line as HTML rather than swallowing the note
        if (!last) last = lineNo
      }
    }
    if (last) {
      if (!isActive(lineNo, last)) {
        const to = doc.line(last).to
        const widget = new RenderedWidget(doc.sliceString(line.from, to), true, callbacks)
        out.push(Decoration.replace({ widget, block: true }).range(line.from, to))
      }
      lineNo = last + 1
      continue
    }

    decorateLine(line.from, text, isActive(lineNo), callbacks, out)
    lineNo++
  }

  return { decorations: Decoration.set(out, true), bodyStart, activeFrom, activeTo }
}

function decorateLine(
  offset: number,
  text: string,
  active: boolean,
  callbacks: LivePreviewCallbacks,
  out: Range<Decoration>[]
): void {
  if (!text) return
  // Ranges already claimed on this line. Replacements must never overlap.
  const taken: [number, number][] = []
  const isFree = (s: number, e: number): boolean => !taken.some(([a, b]) => s < b && e > a)
  const each = (re: RegExp, fn: (m: RegExpMatchArray, s: number, e: number) => void): void => {
    for (const m of text.matchAll(re)) {
      const e = m.index! + m[0].length
      if (isFree(m.index!, e)) fn(m, m.index!, e)
    }
  }
  const replace = (s: number, e: number, deco: Decoration): void => {
    if (s >= e || !isFree(s, e)) return
    taken.push([s, e])
    out.push(deco.range(offset + s, offset + e))
  }
  const markRange = (s: number, e: number, deco: Decoration): void => {
    out.push(deco.range(offset + s, offset + e))
  }
  const styled = (re: RegExp, deco: Decoration, size: number): void =>
    each(re, (_m, s, e) => {
      markRange(s, e, deco)
      if (!active) {
        replace(s, s + size, hiddenMark)
        replace(e - size, e, hiddenMark)
      }
    })
  const rendered = (re: RegExp, activeDeco?: Decoration): void =>
    each(re, (m, s, e) => {
      if (active) {
        if (activeDeco) markRange(s, e, activeDeco)
        taken.push([s, e])
      } else {
        replace(s, e, Decoration.replace({ widget: new RenderedWidget(m[0], false, callbacks) }))
      }
    })

  const heading = text.match(/^(#{1,6})\s+/)
  if (heading) {
    out.push(headingDecos[heading[1].length - 1].range(offset))
    if (!active) replace(0, heading[0].length, hiddenMark)
  }
  if (/^\s*>/.test(text)) out.push(quoteLineDeco.range(offset))
  if (/^\s*(?:---|\*\*\*|___)\s*$/.test(text)) {
    out.push(hrLineDeco.range(offset))
    return
  }

  each(/`([^`\n]+)`/g, (_m, s, e) => {
    markRange(s, e, codeDeco)
    if (!active) {
      out.push(hiddenMark.range(offset + s, offset + s + 1))
      out.push(hiddenMark.range(offset + e - 1, offset + e))
    }
    taken.push([s, e])
  })
  // Linked embed first: [ ![[img.gif|700]] ](Note.md)
  rendered(LINKED_EMBED_RE, wikiLinkDeco)
  rendered(INLINE_HTML_RE)
  rendered(WIKI_EMBED_RE, wikiLinkDeco)
  rendered(/!\[[^\]\n]*\]\([^)\n]+\)/g, wikiLinkDeco)
  rendered(/(?<![\\$])\$(?![\s$])(?:\\.|[^$\\\n])+?(?<!\s)\$(?![\d$])/g)

  each(WIKI_LINK_RE, (m, s, e) => {
    markRange(s, e, wikiLinkDeco)
    if (active) {
      taken.push([s, e])
      return
    }
    const pipe = m[1].indexOf('|')
    out.push(hiddenMark.range(offset + s, offset + s + 2 + (pipe >= 0 ? pipe + 1 : 0)))
    out.push(hiddenMark.range(offset + e - 2, offset + e))
    taken.push([s, e])
  })
  styled(/\*\*(?!\s)([^*\n]+)\*\*/g, boldDeco, 2)
  styled(/(?<!\*)\*(?![\s*])([^*\n]+)\*(?!\*)/g, italicDeco, 1)
  styled(/~~([^~\n]+)~~/g, strikeDeco, 2)
  for (const m of text.matchAll(/(?<=^|[\s(])#(?=[^\s]*[\p{L}_])[\p{L}\p{N}_/-]+/gu)) {
    const e = m.index! + m[0].length
    if (isFree(m.index!, e)) markRange(m.index!, e, tagDeco)
  }
  const blockId = text.match(/(?<=^|\s)\^[A-Za-z0-9-]+\s*$/)
  if (blockId && isFree(blockId.index!, text.length)) markRange(blockId.index!, text.length, blockIdDeco)
}

export function createLivePreviewExtension(callbacks: LivePreviewCallbacks): Extension {
  const field = StateField.define<LiveState>({
    create: (state) => buildLiveState(state, callbacks),
    update: (value, tr) => {
      if (!tr.docChanged) {
        if (!tr.selection) return value
        const { from, to } = tr.state.selection.main
        const { doc } = tr.state
        const sameLines =
          doc.lineAt(from).number === value.activeFrom && doc.lineAt(to).number === value.activeTo
        if (sameLines) return value
      }
      return buildLiveState(tr.state, callbacks)
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decorations)
  })

  return [
    field,
    // Hidden properties must be impossible to edit or delete by accident
    EditorState.changeFilter.of((tr: Transaction) => {
      const { bodyStart } = tr.startState.field(field)
      return bodyStart > 0 ? [0, bodyStart] : true
    }),
    EditorState.transactionFilter.of((tr) => {
      if (!tr.selection || tr.docChanged) return tr
      const { bodyStart } = tr.startState.field(field)
      const { anchor, head } = tr.selection.main
      if (anchor >= bodyStart && head >= bodyStart) return tr
      return [
        tr,
        { selection: { anchor: Math.max(anchor, bodyStart), head: Math.max(head, bodyStart) } }
      ]
    }),
    EditorView.domEventHandlers({
      mousedown: (e, view) => {
        if (!(e.ctrlKey || e.metaKey)) return false
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
        if (pos === null) return false
        const line = view.state.doc.lineAt(pos)
        const offset = pos - line.from
        for (const m of line.text.matchAll(ANY_LINK_RE)) {
          if (offset < m.index! || offset > m.index! + m[0].length) continue
          e.preventDefault()
          const target = m[1] ?? m[2]
          if (/^(https?|mailto):/i.test(target)) openLink(target)
          else callbacks.onOpenWikiLink(m[1] ?? decodeURI(target))
          return true
        }
        const tag = (e.target as HTMLElement).closest('.cm-md-tag')?.textContent
        if (tag) {
          e.preventDefault()
          useAppStore.getState().openTag(tag.replace(/^#/, ''))
          return true
        }
        return false
      }
    })
  ]
}
