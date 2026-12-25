import { RangeSetBuilder } from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType
} from '@codemirror/view'
import { parseEmbedSpec, renderLatexToHtml } from './embedUtils'

const headingDecos = [
  Decoration.line({ class: 'cm-md-h1' }),
  Decoration.line({ class: 'cm-md-h2' }),
  Decoration.line({ class: 'cm-md-h3' }),
  Decoration.line({ class: 'cm-md-h4' }),
  Decoration.line({ class: 'cm-md-h5' }),
  Decoration.line({ class: 'cm-md-h6' })
]

const hiddenMark = Decoration.replace({})
const boldDeco = Decoration.mark({ class: 'cm-md-bold' })
const italicDeco = Decoration.mark({ class: 'cm-md-italic' })
const strikeDeco = Decoration.mark({ class: 'cm-md-strike' })
const codeDeco = Decoration.mark({ class: 'cm-md-inline-code' })
const wikiLinkDeco = Decoration.mark({ class: 'cm-md-wikilink' })
const tagDeco = Decoration.mark({ class: 'cm-md-tag' })
const quoteLineDeco = Decoration.line({ class: 'cm-md-quote' })
const hrLineDeco = Decoration.line({ class: 'cm-md-hr' })
const hiddenFmLineDeco = Decoration.line({ class: 'cm-md-fm-hidden' })

export interface LivePreviewCallbacks {
  notePath: string
  onOpenWikiLink: (target: string) => void
  onOpenImageLightbox: (src: string, alt: string) => void
}

class EmbedPreviewWidget extends WidgetType {
  constructor(
    readonly rawInner: string,
    readonly notePath: string,
    readonly linkTarget: string | null,
    readonly onOpenWikiLink: (target: string) => void,
    readonly onOpenImageLightbox: (src: string, alt: string) => void
  ) {
    super()
  }

  eq(other: EmbedPreviewWidget): boolean {
    return (
      other.rawInner === this.rawInner &&
      other.notePath === this.notePath &&
      other.linkTarget === this.linkTarget
    )
  }

  toDOM(): HTMLElement {
    const spec = parseEmbedSpec(this.rawInner)
    const wrapper = document.createElement('div')
    wrapper.className = 'cm-embed-widget my-2'

    const resolveAndMount = async (): Promise<void> => {
      try {
        const res = await window.reves.index.resolveLink(spec.target, this.notePath)
        const resolvedPath = res.ok ? res.data : null
        if (!resolvedPath) {
          wrapper.innerHTML = `<span class="text-2xs text-fg-subtle italic">[Missing embed: ${spec.target}]</span>`
          return
        }
        const url = `reves-file://local?path=${encodeURIComponent(resolvedPath)}`

        if (spec.kind === 'image') {
          const img = document.createElement('img')
          img.src = url
          img.alt = spec.label ?? spec.target
          img.className = 'rounded-md border border-border-subtle cursor-pointer'
          if (spec.width) {
            img.style.width = `${spec.width}px`
            img.style.maxWidth = '100%'
          } else {
            img.style.maxWidth = '100%'
          }
          if (spec.height) img.style.height = `${spec.height}px`
          img.addEventListener('click', (e) => {
            e.preventDefault()
            e.stopPropagation()
            if (this.linkTarget) {
              this.onOpenWikiLink(this.linkTarget)
            } else {
              this.onOpenImageLightbox(url, img.alt)
            }
          })
          wrapper.appendChild(img)
        } else if (spec.kind === 'audio') {
          const audio = document.createElement('audio')
          audio.controls = true
          audio.src = url
          audio.className = 'w-full max-w-lg'
          if (spec.width) audio.style.width = `${spec.width}px`
          wrapper.appendChild(audio)
        } else if (spec.kind === 'video') {
          const video = document.createElement('video')
          video.controls = true
          video.src = url
          video.className = 'rounded-md border border-border-subtle max-w-full'
          if (spec.width) video.style.width = `${spec.width}px`
          if (spec.height) video.style.height = `${spec.height}px`
          wrapper.appendChild(video)
        } else if (spec.kind === 'pdf') {
          const frame = document.createElement('iframe')
          frame.src = url
          frame.className = 'rounded-md border border-border-default bg-bg-elevated'
          frame.style.width = spec.width ? `${spec.width}px` : '100%'
          frame.style.maxWidth = '100%'
          frame.style.height = spec.height ? `${spec.height}px` : '480px'
          wrapper.appendChild(frame)
        } else {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.textContent = spec.label ?? spec.target
          btn.className = 'text-xs text-accent underline'
          btn.addEventListener('click', () => this.onOpenWikiLink(spec.target))
          wrapper.appendChild(btn)
        }
      } catch {
        wrapper.textContent = `[Embed: ${spec.target}]`
      }
    }

    resolveAndMount()
    return wrapper
  }

  ignoreEvent(): boolean {
    return true
  }
}

class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly displayMode: boolean
  ) {
    super()
  }

  eq(other: MathWidget): boolean {
    return other.tex === this.tex && other.displayMode === this.displayMode
  }

  toDOM(): HTMLElement {
    const el = document.createElement(this.displayMode ? 'div' : 'span')
    el.className = this.displayMode ? 'cm-math-block my-2 overflow-x-auto' : 'cm-math-inline'
    el.innerHTML = renderLatexToHtml(this.tex, this.displayMode)
    return el
  }

  ignoreEvent(): boolean {
    return false
  }
}

interface DecoItem {
  from: number
  to: number
  deco: Decoration
  isReplace: boolean
}

function findFrontmatterEndLine(view: EditorView): number {
  const doc = view.state.doc
  if (doc.lines < 2) return 0
  if (doc.line(1).text.trim() !== '---') return 0
  for (let i = 2; i <= Math.min(doc.lines, 120); i++) {
    if (doc.line(i).text.trim() === '---') {
      return i
    }
  }
  return 0
}

function buildLiveDecorations(
  view: EditorView,
  callbacks: LivePreviewCallbacks
): DecorationSet {
  try {
    const items: DecoItem[] = []
    const selection = view.state.selection.main
    const activeLines = new Set<number>()
    const startSelLine = view.state.doc.lineAt(selection.from).number
    const endSelLine = view.state.doc.lineAt(selection.to).number
    for (let l = startSelLine; l <= endSelLine; l++) activeLines.add(l)

    const fmEndLine = findFrontmatterEndLine(view)
    let inFence = false

    for (const { from, to } of view.visibleRanges) {
      let pos = from
      while (pos <= to) {
        const line = view.state.doc.lineAt(pos)
        const text = line.text
        const isLineActive = activeLines.has(line.number)

        // Hide YAML frontmatter lines in Live Preview (editable in Source mode)
        if (fmEndLine > 0 && line.number <= fmEndLine) {
          items.push({
            from: line.from,
            to: line.from,
            deco: hiddenFmLineDeco,
            isReplace: false
          })
          pos = line.to + 1
          continue
        }

        if (/^\s*```/.test(text)) {
          inFence = !inFence
          pos = line.to + 1
          continue
        }

        if (!inFence) {
          // Track replaced ranges on this line so we NEVER emit overlapping replace decorations
          const replacedRanges: Array<[number, number]> = []
          const canReplace = (s: number, e: number): boolean => {
            if (s < line.from || e > line.to || s >= e) return false
            return !replacedRanges.some(([rs, re]) => s < re && e > rs)
          }
          const addReplace = (s: number, e: number, deco: Decoration): void => {
            if (!canReplace(s, e)) return
            replacedRanges.push([s, e])
            items.push({ from: s, to: e, deco, isReplace: true })
          }

          // Linked embed: [ ![[img.gif|700]] ](Note.md)
          const linkedEmbedRe = /\[\s*!\[\[([^\]\n]+)\]\]\s*\]\(([^)\n]+)\)/g
          let m: RegExpExecArray | null
          while ((m = linkedEmbedRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (!isLineActive) {
              addReplace(
                s,
                e,
                Decoration.replace({
                  widget: new EmbedPreviewWidget(
                    m[1],
                    callbacks.notePath,
                    m[2].trim(),
                    callbacks.onOpenWikiLink,
                    callbacks.onOpenImageLightbox
                  )
                })
              )
            } else {
              items.push({ from: s, to: e, deco: wikiLinkDeco, isReplace: false })
            }
          }

          // Standalone embed: ![[file.png|700]] or ![[audio.mp3]] or ![[doc.pdf]]
          const embedRe = /!\[\[([^\]\n]+)\]\]/g
          while ((m = embedRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (replacedRanges.some(([rs, re]) => s < re && e > rs)) continue
            if (!isLineActive) {
              addReplace(
                s,
                e,
                Decoration.replace({
                  widget: new EmbedPreviewWidget(
                    m[1],
                    callbacks.notePath,
                    null,
                    callbacks.onOpenWikiLink,
                    callbacks.onOpenImageLightbox
                  )
                })
              )
            } else {
              items.push({ from: s, to: e, deco: wikiLinkDeco, isReplace: false })
            }
          }

          // Headings
          const hMatch = text.match(/^(#{1,6})\s+/)
          if (hMatch) {
            const level = Math.min(hMatch[1].length, 6) - 1
            items.push({ from: line.from, to: line.from, deco: headingDecos[level], isReplace: false })
            if (!isLineActive) {
              addReplace(line.from, line.from + hMatch[0].length, hiddenMark)
            }
          }

          // Blockquote
          if (/^\s*>\s?/.test(text)) {
            items.push({ from: line.from, to: line.from, deco: quoteLineDeco, isReplace: false })
          }

          // Horizontal rule
          if (/^\s*(?:---|\*\*\*|___)\s*$/.test(text)) {
            items.push({ from: line.from, to: line.from, deco: hrLineDeco, isReplace: false })
          }

          // Inline LaTeX math: $...$
          const inlineMathRe = /(?<!\$)\$([^$\n]+)\$(?!\$)/g
          while ((m = inlineMathRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (!isLineActive && canReplace(s, e)) {
              addReplace(
                s,
                e,
                Decoration.replace({ widget: new MathWidget(m[1], false) })
              )
            }
          }

          // Inline code
          const codeRe = /`([^`\n]+)`/g
          while ((m = codeRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (replacedRanges.some(([rs, re]) => s < re && e > rs)) continue
            items.push({ from: s, to: e, deco: codeDeco, isReplace: false })
            if (!isLineActive) {
              addReplace(s, s + 1, hiddenMark)
              addReplace(e - 1, e, hiddenMark)
            }
          }

          // Bold **...**
          const boldRe = /\*\*([^*\n]+)\*\*/g
          while ((m = boldRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (replacedRanges.some(([rs, re]) => s < re && e > rs)) continue
            items.push({ from: s, to: e, deco: boldDeco, isReplace: false })
            if (!isLineActive) {
              addReplace(s, s + 2, hiddenMark)
              addReplace(e - 2, e, hiddenMark)
            }
          }

          // Italic *...*
          const italicRe = /(?<!\*)\*([^*\n]+)\*(?!\*)/g
          while ((m = italicRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (replacedRanges.some(([rs, re]) => s < re && e > rs)) continue
            items.push({ from: s, to: e, deco: italicDeco, isReplace: false })
            if (!isLineActive) {
              addReplace(s, s + 1, hiddenMark)
              addReplace(e - 1, e, hiddenMark)
            }
          }

          // Strikethrough ~~...~~
          const strikeRe = /~~([^~\n]+)~~/g
          while ((m = strikeRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (replacedRanges.some(([rs, re]) => s < re && e > rs)) continue
            items.push({ from: s, to: e, deco: strikeDeco, isReplace: false })
            if (!isLineActive) {
              addReplace(s, s + 2, hiddenMark)
              addReplace(e - 2, e, hiddenMark)
            }
          }

          // Wiki-links [[...]] (not already replaced by embeds)
          const wikiRe = /(?<!!)\[\[([^\]\n]+)\]\]/g
          while ((m = wikiRe.exec(text)) !== null) {
            const s = line.from + m.index
            const e = s + m[0].length
            if (replacedRanges.some(([rs, re]) => s < re && e > rs)) continue
            items.push({ from: s, to: e, deco: wikiLinkDeco, isReplace: false })
          }

          // Tags #tag
          const tagRe = /(?:^|[\s(])(#([a-zA-Z0-9_/-]+))/g
          while ((m = tagRe.exec(text)) !== null) {
            const offset = m[0].indexOf('#')
            const s = line.from + m.index + offset
            const e = s + m[1].length
            if (replacedRanges.some(([rs, re]) => s < re && e > rs)) continue
            items.push({ from: s, to: e, deco: tagDeco, isReplace: false })
          }
        }

        pos = line.to + 1
      }
    }

    // Strict sorting for CodeMirror RangeSetBuilder (from, startSide, to)
    items.sort((a, b) => {
      if (a.from !== b.from) return a.from - b.from
      const sa = a.deco.startSide ?? 0
      const sb = b.deco.startSide ?? 0
      if (sa !== sb) return sa - sb
      return a.to - b.to
    })

    const builder = new RangeSetBuilder<Decoration>()
    let lastReplaceTo = -1
    for (const item of items) {
      if (item.from > item.to) continue
      if (item.isReplace && item.from < lastReplaceTo) continue
      builder.add(item.from, item.to, item.deco)
      if (item.isReplace) lastReplaceTo = item.to
    }
    return builder.finish()
  } catch {
    return Decoration.none
  }
}

export function createLivePreviewExtension(callbacks: LivePreviewCallbacks) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = buildLiveDecorations(view, callbacks)
      }
      update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildLiveDecorations(update.view, callbacks)
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        mousedown: (e, view) => {
          if (!(e.ctrlKey || e.metaKey)) return false
          const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
          if (pos === null) return false
          const line = view.state.doc.lineAt(pos)
          const offset = pos - line.from
          const wikiRe = /!?\[\[([^\]\n]+)\]\]/g
          let m: RegExpExecArray | null
          while ((m = wikiRe.exec(line.text)) !== null) {
            if (offset >= m.index && offset <= m.index + m[0].length) {
              e.preventDefault()
              callbacks.onOpenWikiLink(m[1])
              return true
            }
          }
          return false
        }
      }
    }
  )
}
