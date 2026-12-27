import { splitFrontmatter } from './embedUtils'

/** Headings and blocks that a link can point to: [[Note#Heading]] and [[Note#^block]] */

export interface NoteHeading {
  text: string
  level: number
  line: number
}
export interface NoteBlock {
  text: string
  /** Its first and last line, counted from 0 */
  line: number
  end: number
  /** Set once something links to it */
  id: string | null
}

const BLOCK_ID = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/

/** The same heading, however it is written: without marks, and with "-" for spaces as in web links */
export const sameHeading = (a: string, b: string): boolean => plainHeading(a) === plainHeading(b)
const plainHeading = (text: string): string =>
  text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~#|^:%[\]\\=-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

/** What to write after # for a heading. These characters would end the link. */
export const headingTarget = (text: string): string => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#|^[\]\\]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Lines of text, with those in properties and code left empty */
function textLines(content: string): string[] {
  const { bodyStart } = splitFrontmatter(content)
  const skipped = content.slice(0, bodyStart).split('\n').length - 1
  let fence: string | null = null
  return content.split('\n').map((raw, i) => {
    const line = raw.replace(/\r$/, '')
    if (i < skipped) return ''
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1]
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null
      return ''
    }
    if (mark) fence = mark
    return mark ? '' : line
  })
}

export function headingsOf(content: string): NoteHeading[] {
  return textLines(content).flatMap((text, line) => {
    const m = text.match(/^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/)
    return m ? [{ text: m[2], level: m[1].length, line }] : []
  })
}

/** Paragraphs and list items. Tables have no place for a mark, so they are left out. */
export function blocksOf(content: string): NoteBlock[] {
  const lines = textLines(content)
  const blocks: NoteBlock[] = []
  let open: string[] | null = null
  lines.forEach((text, line) => {
    if (!text.trim() || /^\s*(#{1,6}\s|\||\$\$|<|(?:[-*_]\s*){3,}$)/.test(text)) {
      open = null
      return
    }
    if (!open || LIST_ITEM.test(text)) {
      open = []
      blocks.push({ text: '', line, end: line, id: null })
    }
    const block = blocks[blocks.length - 1]
    open.push(text.replace(LIST_ITEM, '').replace(/^\s*>\s?/, '').replace(/^\[[ x]\]\s+/i, ''))
    block.end = line
    block.id = text.match(BLOCK_ID)?.[1] ?? null
    block.text = open.join(' ').replace(BLOCK_ID, '').trim()
  })
  // A mark on a line of its own belongs to what is above it
  return blocks.filter((block, i) => {
    if (block.text || !block.id) return Boolean(block.text)
    if (blocks[i - 1]) blocks[i - 1].id ??= block.id
    return false
  })
}

export const newBlockId = (): string => Array.from({ length: 6 }, () => Math.floor(Math.random() * 16).toString(16)).join('')

/** The line an anchor points to, or null when it is gone */
export function lineOf(content: string, anchor: string): number | null {
  const wanted = anchor.split('#').pop()!.trim()
  if (wanted.startsWith('^')) return blocksOf(content).find((b) => b.id?.toLowerCase() === wanted.slice(1).toLowerCase())?.line ?? null
  return headingsOf(content).find((h) => sameHeading(h.text, wanted))?.line ?? null
}

/** Only the part of a note that an embed asks for, or all of it when that part is gone */
export function sectionOf(body: string, anchor: string): string {
  const start = lineOf(body, anchor)
  if (start === null) return body
  const lines = body.split('\n')
  const block = blocksOf(body).find((b) => b.line === start)
  if (block) return lines.slice(start, block.end + 1).join('\n')
  const headings = headingsOf(body)
  const level = headings.find((h) => h.line === start)!.level
  return lines.slice(start, headings.find((h) => h.line > start && h.level <= level)?.line).join('\n')
}

/* ---- Going to an anchor ---- */

type Jump = (anchor: string) => void
const listeners = new Map<string, Set<Jump>>()
let waiting: { key: string; anchor: string; at: number } | null = null
const keyOf = (path: string): string => path.replace(/\\/g, '/').toLowerCase()

/** Shows a heading or block of a note, once the note is open */
export function jumpTo(path: string, anchor: string): void {
  const key = keyOf(path)
  const open = listeners.get(key)
  if (open?.size) open.forEach((jump) => jump(anchor))
  else waiting = { key, anchor, at: Date.now() }
}

export function onJump(path: string, jump: Jump): () => void {
  const key = keyOf(path)
  const set = listeners.get(key) ?? new Set()
  listeners.set(key, set.add(jump))
  if (waiting?.key === key && Date.now() - waiting.at < 5000) {
    const { anchor } = waiting
    // Later, as React mounts twice in development
    setTimeout(() => {
      if (!set.has(jump)) return
      waiting = null
      jump(anchor)
    })
  }
  return () => {
    set.delete(jump)
  }
}
