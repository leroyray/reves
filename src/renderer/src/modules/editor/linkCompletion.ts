import {
  autocompletion,
  completionStatus,
  pickedCompletion,
  selectedCompletion,
  selectedCompletionIndex,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { Prec, type EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { VaultFile } from '@shared/types'
import { isMarkdownPath, isSamePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { flushAll } from '@/utils/flushRegistry'
import { getEmbedKind } from './embedUtils'
import { fold, matchFile, TIER, type Match, type Ranges } from './linkMatch'
import { blocksOf, headingsOf, headingTarget, newBlockId, type NoteBlock } from './noteAnchors'

const MAX_SHOWN = 60
/** An unfinished link before the cursor: ![[name#heading */
export const OPEN_LINK = /(!?)\[\[((?:[^[\]\n|]|\[(?!\[)|\](?!\]))*)$/

interface LinkOption extends Completion {
  /** Second line, such as the folder */
  under?: string
  underRanges?: Ranges
  nameRanges: Ranges
  /** Name to put in the link. Only for files. */
  target?: string
  close?: boolean
  level?: number
}

interface Source {
  notePath: string
  files: () => VaultFile[]
}

/** The shortest name that leads to this file and no other */
export function targetOf(file: VaultFile, files: VaultFile[]): string {
  const isNote = isMarkdownPath(file.path)
  const name = (isNote ? file.stem : file.name).toLowerCase()
  const taken = files.some(
    (f) => f !== file && (isMarkdownPath(f.path) ? f.stem : f.name).toLowerCase() === name
  )
  if (!taken) return isNote ? file.stem : file.name
  return isNote ? file.relativePath.replace(/\.(md|markdown)$/i, '') : file.relativePath
}

/** Replaces what was typed, and whatever is left of the old name behind the cursor */
function insertLink(view: EditorView, completion: Completion, from: number, to: number, text: string, ending: '' | ']]'): void {
  const line = view.state.doc.lineAt(to)
  const rest = line.text.slice(to - line.from)
  const old = rest.match(/^(?:[^[\]\n|#]|\[(?!\[)|\](?!\]))*(?=\]\]|\||#)/)?.[0] ?? ''
  const end = to + old.length
  const after = rest.slice(old.length)
  const isClosed = after.startsWith(']]')
  const goesOn = after.startsWith('|') || after.startsWith('#')
  const insert = text + (ending && !isClosed && !goesOn ? ending : '')
  view.dispatch({
    changes: { from, to: end, insert },
    // Past the closing brackets, ready to write on
    selection: { anchor: from + insert.length + (ending && isClosed ? 2 : 0) },
    annotations: pickedCompletion.of(completion),
    userEvent: 'input.complete',
    scrollIntoView: true
  })
}

export interface RankedFile {
  file: VaultFile
  match: Match
}

/** Files for what was typed, the closest name first */
export function rankFiles(query: string, isEmbed: boolean, all: VaultFile[]): RankedFile[] {
  const { recentPaths } = useAppStore.getState().metadata
  const recent = new Map(recentPaths.map((p, i) => [p.replace(/\\/g, '/').toLowerCase(), i]))
  const typed = fold(query)
  const found: Array<{ file: VaultFile; match: Match; rank: number[] }> = []
  for (const file of all) {
    const isNote = isMarkdownPath(file.path)
    if (!isNote && getEmbedKind(file.name) === 'other' && file.ext !== 'base') continue
    const match = matchFile(typed, isNote ? file.stem : file.name, file.folder ? `${file.folder}/` : '')
    if (!match) continue
    const used = recent.get(file.path.replace(/\\/g, '/').toLowerCase()) ?? Infinity
    found.push({
      file,
      match,
      rank: typed.trim()
        ? // The closest name, then the one with the least besides what was typed
          [match.tier, Number(isNote === isEmbed), match.tier < TIER.PATH ? file.stem.length : 0, used]
        : [Number(isNote === isEmbed), used, -file.modifiedAt]
    })
  }
  found.sort((a, b) => {
    for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] < b.rank[i] ? -1 : 1
    return a.file.stem.localeCompare(b.file.stem, undefined, { numeric: true })
  })
  return found.slice(0, MAX_SHOWN)
}

function fileOptions(query: string, isEmbed: boolean, { files }: Source): LinkOption[] {
  const all = files()
  return rankFiles(query, isEmbed, all).map(({ file, match }) => {
    const target = targetOf(file, all)
    return {
      label: isMarkdownPath(file.path) ? file.stem : file.name,
      nameRanges: match.name,
      under: file.folder ? `${file.folder}/` : '',
      underRanges: match.path,
      target,
      close: match.tier <= TIER.START,
      apply: (view, completion, from, to) => insertLink(view, completion, from, to, target, ']]')
    }
  })
}

/** Finds the file a link names, in the way a click on it would */
async function readLinked(name: string, state: EditorState, notePath: string): Promise<{ path: string; text: string } | null> {
  if (!name) return { path: notePath, text: state.doc.toString() }
  const res = await window.reves.index.resolveLink(name, notePath)
  if (!res.data || !isMarkdownPath(res.data)) return null
  if (isSamePath(res.data, notePath)) return { path: notePath, text: state.doc.toString() }
  const file = await window.reves.fs.readFileText(res.data)
  return file.ok ? { path: res.data, text: file.data ?? '' } : null
}

const closest = <T extends { text: string }>(items: T[], query: string): Array<{ item: T; match: Match }> => {
  const typed = fold(query)
  return items
    .map((item) => ({ item, match: matchFile(typed, item.text, '') }))
    .filter((x): x is { item: T; match: Match } => x.match !== null)
    .sort((a, b) => a.match.tier - b.match.tier)
    .slice(0, MAX_SHOWN)
}

/** Gives a paragraph the mark that links use to find it */
async function markBlock(path: string, text: string, block: NoteBlock, id: string): Promise<void> {
  const { notify } = useAppStore.getState()
  // The note may be open somewhere with changes that are not saved yet
  await flushAll()
  const res = await window.reves.fs.readFileText(path)
  const lines = (res.data ?? '').split('\n')
  const line = lines[block.end]
  if (!res.ok || line === undefined || line.replace(/\r$/, '') !== text.split('\n')[block.end].replace(/\r$/, '')) {
    notify('That note changed in the meantime, so the link opens the note but not the paragraph.', 'error')
    return
  }
  lines[block.end] = line.replace(/\s*$/, '') + ` ^${id}` + (line.endsWith('\r') ? '\r' : '')
  const saved = await window.reves.fs.writeFileText(path, lines.join('\n'), true)
  if (!saved.ok) notify(saved.error ?? 'The paragraph could not be marked, so the link only opens the note.', 'error')
}

export function linkCompletion(source: Source): Extension {
  const complete = async (context: CompletionContext): Promise<CompletionResult | null> => {
    const line = context.state.doc.lineAt(context.pos)
    const link = line.text.slice(0, context.pos - line.from).match(OPEN_LINK)
    if (!link) return null
    const [, bang, inner] = link
    const start = context.pos - inner.length
    const anchor = inner.search(/[#^]/)
    if (anchor < 0) return { from: start, filter: false, options: fileOptions(inner, bang === '!', source), getMatch }

    const name = inner.slice(0, anchor).trim()
    const typed = inner.slice(anchor)
    const isBlock = /^#?\^/.test(typed)
    const from = start + anchor
    const note = await readLinked(name, context.state, source.notePath)
    if (!note || context.aborted) return null

    if (!isBlock) {
      const options = closest(headingsOf(note.text), typed.split('#').pop()!).map(({ item, match }): LinkOption => ({
        label: item.text,
        nameRanges: match.name,
        level: item.level,
        apply: (view, completion, f, to) => insertLink(view, completion, f, to, `#${headingTarget(item.text)}`, ']]')
      }))
      return { from, filter: false, options, getMatch }
    }
    // The paragraph being written in cannot point to itself
    const here = note.path === source.notePath ? line.number - 1 : -1
    const blocks = blocksOf(note.text).filter((b) => here < b.line || here > b.end)
    const options = closest(blocks, typed.replace(/^#?\^/, '')).map(({ item, match }): LinkOption => ({
      label: item.text.length > 300 ? `${item.text.slice(0, 300)}…` : item.text,
      nameRanges: match.name.filter((n) => n <= 300),
      apply: (view, completion, f, to) => {
        const id = item.id ?? newBlockId()
        if (!item.id && note.path === source.notePath) {
          const end = view.state.doc.line(item.end + 1).to
          view.dispatch({ changes: { from: end, insert: ` ^${id}` }, userEvent: 'input' })
          const moved = end < f ? id.length + 2 : 0
          insertLink(view, completion, f + moved, to + moved, `#^${id}`, ']]')
          return
        }
        insertLink(view, completion, f, to, `#^${id}`, ']]')
        if (!item.id) void markBlock(note.path, note.text, item, id)
      }
    }))
    return { from, filter: false, options, getMatch }
  }

  return [
    autocompletion({
      override: [complete],
      icons: false,
      maxRenderedOptions: MAX_SHOWN,
      tooltipClass: (state) => {
        const line = state.doc.lineAt(state.selection.main.head)
        const inner = line.text.slice(0, state.selection.main.head - line.from).match(OPEN_LINK)?.[2] ?? ''
        return `reves-links reves-links-${/#?\^/.test(inner) ? 'blocks' : inner.includes('#') ? 'headings' : 'files'}`
      },
      addToOptions: [
        { position: 20, render: (option) => levelMark(option as LinkOption) },
        { position: 60, render: (option) => underLine(option as LinkOption) }
      ]
    }),
    // #, ^ and | take the chosen note and go on with its heading, paragraph or label
    Prec.high(
      EditorView.inputHandler.of((view, from, to, text) => {
        if (!/^[#^|]$/.test(text) || from !== to || completionStatus(view.state) !== 'active') return false
        const option = selectedCompletion(view.state) as LinkOption | null
        const line = view.state.doc.lineAt(from)
        const typed = line.text.slice(0, from - line.from).match(OPEN_LINK)?.[2]
        if (!option?.target || !typed?.trim()) return false
        // A loose match must not replace the name of a note that does not exist yet
        if (!option.close && !selectedCompletionIndex(view.state)) return false
        insertLink(view, option, from - typed.length, to, option.target + text, '')
        if (text !== '|') startCompletion(view)
        return true
      })
    )
  ]
}

const getMatch = (option: Completion): readonly number[] => (option as LinkOption).nameRanges

function levelMark({ level }: LinkOption): Node | null {
  if (!level) return null
  const mark = document.createElement('span')
  mark.className = 'reves-link-level'
  mark.textContent = `H${level}`
  return mark
}

function underLine({ under, underRanges = [] }: LinkOption): Node | null {
  if (!under) return null
  const row = document.createElement('div')
  row.className = 'reves-link-path'
  let at = 0
  for (let i = 0; i < underRanges.length; i += 2) {
    const bold = document.createElement('b')
    bold.textContent = under.slice(underRanges[i], underRanges[i + 1])
    row.append(under.slice(at, underRanges[i]), bold)
    at = underRanges[i + 1]
  }
  row.append(under.slice(at))
  return row
}
