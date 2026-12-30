import { LINK_TARGET } from '@shared/utils'
import fs from 'fs/promises'
import path from 'path'
import MiniSearch from 'minisearch'
import { parse as parseYaml } from 'yaml'
import type {
  BacklinkEntry,
  GraphData,
  GraphEdge,
  GraphNode,
  MentionHit,
  MentionResults,
  NoteMeta,
  SearchKind,
  VaultFile,
  VaultSearchHit,
  VaultStats
} from '@shared/types'
import type { SongNote } from '@shared/music'
import { AUDIO_RE, findCover, parseTracklist, readDetails } from './songNotes'
import { REVES_DIR_NAME } from './workspaceService'
import { assertPathInsideRoot } from './fileService'
import { updateText } from './noteFiles'
import { PdfTextService } from './pdfTextService'
import { countMentions, foldText, kindOf, makeSnippet, parseTerms } from './mentionSearch'

const IGNORED_DIRS = new Set([REVES_DIR_NAME, '.git', 'node_modules'])
const WIKI_LINK_RE = new RegExp(String.raw`(!?)\[\[(${LINK_TARGET})(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]`, 'g')
const INLINE_TAG_RE = /(?:^|[\s(])#(?=[^\s]*[\p{L}_])([\p{L}\p{N}_/-]+)/gu
const HEADING_RE = /^#{1,6}\s+(.+)$/gm

interface IndexedNote extends NoteMeta {
  bodyText: string
  rawText: string
  rawLines: string[]
  rawLinks: { target: string; isEmbed: boolean; line: number; snippet: string }[]
}

export function extractFrontmatter(content: string): {
  frontmatter: Record<string, unknown>
  body: string
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { frontmatter: {}, body: content }
  try {
    const parsed = parseYaml(match[1])
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return {
        frontmatter: parsed as Record<string, unknown>,
        body: content.slice(match[0].length)
      }
    }
  } catch {
    // Malformed YAML frontmatter — fall back to treating as plain text
  }
  return { frontmatter: {}, body: content }
}

function normalizeLinkTarget(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/\.md$/i, '')
}

function countWords(text: string): number {
  const cleaned = text.trim()
  if (!cleaned) return 0
  return cleaned.split(/\s+/).length
}

export class IndexService {
  private workspaceRoot: string | null = null
  private notes = new Map<string, IndexedNote>() // keyed by normalized lowercase path
  private allFiles = new Map<
    string,
    {
      path: string
      relativePath: string
      name: string
      ext: string
      folder: string
      size: number
      createdAt: number
      modifiedAt: number
    }
  >()
  private allFolders = new Set<string>()
  private searchIndex: MiniSearch<{
    id: string
    name: string
    stem: string
    tags: string
    body: string
  }> | null = null
  private onUpdated?: () => void
  private linksToRenamed = new Map<string, Set<string>>()
  private baseTexts = new Map<string, string>()
  private foldedTexts = new Map<string, { raw: string; folded: string }>()
  private pdfText = new PdfTextService(() => this.onUpdated?.())

  constructor(onUpdated?: () => void) {
    this.onUpdated = onUpdated
  }

  async rebuild(workspaceRoot: string): Promise<void> {
    this.workspaceRoot = path.resolve(workspaceRoot)
    this.notes.clear()
    this.allFiles.clear()
    this.allFolders.clear()
    this.baseTexts.clear()
    this.foldedTexts.clear()

    await this.walkDirectory(this.workspaceRoot)
    this.rebuildMiniSearch()
    this.pdfText.reset(Array.from(this.allFiles.values()).filter((f) => f.ext === '.pdf'))
    this.onUpdated?.()
  }

  private async walkDirectory(dir: string): Promise<void> {
    if (!this.workspaceRoot) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue
      if (entry.name.startsWith('.')) continue
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        const relDir = path.relative(this.workspaceRoot, fullPath).replace(/\\/g, '/')
        if (relDir) this.allFolders.add(relDir)
        await this.walkDirectory(fullPath)
      } else if (entry.isFile()) {
        const rel = path.relative(this.workspaceRoot, fullPath).replace(/\\/g, '/')
        const ext = path.extname(entry.name).toLowerCase()
        const folder = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel)
        let size = 0
        let createdAt = 0
        let modifiedAt = 0
        try {
          const stat = await fs.stat(fullPath)
          size = stat.size
          createdAt = stat.birthtimeMs
          modifiedAt = stat.mtimeMs
        } catch {
          // Ignore
        }
        this.allFiles.set(fullPath.toLowerCase(), {
          path: fullPath,
          relativePath: rel,
          name: entry.name,
          ext,
          folder,
          size,
          createdAt,
          modifiedAt
        })
        if (ext === '.md' || ext === '.markdown') {
          await this.indexSingleFile(fullPath)
        } else if (ext === '.base') {
          await this.readBase(fullPath)
        }
      }
    }
  }

  /** A folder made while the app is open. Its files are reported one by one. */
  addFolder(folderPath: string): void {
    if (!this.workspaceRoot) return
    const rel = path.relative(this.workspaceRoot, path.resolve(folderPath)).replace(/\\/g, '/')
    if (!rel || rel.split('/').some((part) => part.startsWith('.') || IGNORED_DIRS.has(part))) return
    this.allFolders.add(rel)
  }

  async indexFile(filePath: string): Promise<void> {
    if (!this.workspaceRoot) return
    const resolved = path.resolve(filePath)
    const ext = path.extname(resolved).toLowerCase()
    const rel = path.relative(this.workspaceRoot, resolved).replace(/\\/g, '/')
    const folder = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel)
    let size = 0
    let createdAt = 0
    let modifiedAt = 0
    try {
      const stat = await fs.stat(resolved)
      size = stat.size
      createdAt = stat.birthtimeMs
      modifiedAt = stat.mtimeMs
    } catch {
      // Ignore
    }
    this.allFiles.set(resolved.toLowerCase(), {
      path: resolved,
      relativePath: rel,
      name: path.basename(resolved),
      ext,
      folder,
      size,
      createdAt,
      modifiedAt
    })
    if (ext === '.md' || ext === '.markdown') {
      await this.indexSingleFile(resolved)
      this.rebuildMiniSearch()
    } else if (ext === '.base') {
      await this.readBase(resolved)
    } else if (ext === '.pdf') {
      this.pdfText.add({ path: resolved, size, modifiedAt })
    }
    this.onUpdated?.()
  }

  removeFile(filePath: string): void {
    const key = path.resolve(filePath).toLowerCase()
    const hadNote = this.notes.delete(key)
    this.allFiles.delete(key)
    this.baseTexts.delete(key)
    this.foldedTexts.delete(key)
    this.pdfText.remove(key)
    if (hadNote) {
      this.rebuildMiniSearch()
    }
    this.onUpdated?.()
  }

  private async indexSingleFile(filePath: string): Promise<void> {
    if (!this.workspaceRoot) return
    try {
      const [content, stat] = await Promise.all([
        fs.readFile(filePath, 'utf-8'),
        fs.stat(filePath)
      ])
      const rel = path.relative(this.workspaceRoot, filePath).replace(/\\/g, '/')
      const name = path.basename(filePath)
      const stem = name.replace(/\.(md|markdown)$/i, '')
      const folder = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel)

      const { frontmatter, body } = extractFrontmatter(content)

      // Tags from frontmatter + inline #tags
      const tagSet = new Set<string>()
      const fmTags = frontmatter.tags
      if (Array.isArray(fmTags)) {
        for (const t of fmTags) {
          if (typeof t === 'string' && t.trim()) {
            tagSet.add(t.trim().replace(/^#/, ''))
          }
        }
      } else if (typeof fmTags === 'string') {
        for (const t of fmTags.split(/[,\s]+/)) {
          if (t.trim()) tagSet.add(t.trim().replace(/^#/, ''))
        }
      }

      // Strip code fences before scanning inline tags & links
      const bodyWithoutFences = body.replace(/```[\s\S]*?```/g, '')
      let tagMatch: RegExpExecArray | null
      INLINE_TAG_RE.lastIndex = 0
      while ((tagMatch = INLINE_TAG_RE.exec(bodyWithoutFences)) !== null) {
        tagSet.add(tagMatch[1])
      }

      // Headings
      const headings: string[] = []
      let headingMatch: RegExpExecArray | null
      HEADING_RE.lastIndex = 0
      while ((headingMatch = HEADING_RE.exec(bodyWithoutFences)) !== null) {
        headings.push(headingMatch[1].trim())
      }

      // Wiki-links with line numbers & snippets
      const lines = content.split(/\r?\n/)
      const outgoingSet = new Set<string>()
      const rawLinks: IndexedNote['rawLinks'] = []
      let inFence = false

      lines.forEach((lineText, idx) => {
        if (/^\s*```/.test(lineText)) {
          inFence = !inFence
          return
        }
        if (inFence) return
        WIKI_LINK_RE.lastIndex = 0
        let match: RegExpExecArray | null
        while ((match = WIKI_LINK_RE.exec(lineText)) !== null) {
          const isEmbed = match[1] === '!'
          const target = match[2].trim()
          if (!target) continue
          outgoingSet.add(target)
          rawLinks.push({
            target,
            isEmbed,
            line: idx + 1,
            snippet: lineText.trim().slice(0, 180)
          })
        }
      })

      this.notes.set(filePath.toLowerCase(), {
        path: filePath,
        relativePath: rel,
        name,
        stem,
        folder,
        tags: Array.from(tagSet).sort(),
        frontmatter,
        outgoingLinks: Array.from(outgoingSet),
        headings,
        wordCount: countWords(body),
        size: stat.size,
        modifiedAt: stat.mtimeMs,
        bodyText: body,
        rawText: content,
        rawLines: lines,
        rawLinks
      })
    } catch {
      // Skip unreadable file
    }
  }

  private rebuildMiniSearch(): void {
    const ms = new MiniSearch<{
      id: string
      name: string
      stem: string
      tags: string
      body: string
    }>({
      fields: ['stem', 'name', 'tags', 'body'],
      storeFields: ['id'],
      searchOptions: {
        boost: { stem: 3, tags: 2, name: 2, body: 1 },
        prefix: true,
        fuzzy: 0.15
      }
    })

    const docs = Array.from(this.notes.values()).map((note) => ({
      id: note.path,
      name: note.name,
      stem: note.stem,
      tags: note.tags.join(' '),
      body: note.bodyText
    }))
    ms.addAll(docs)
    this.searchIndex = ms
  }

  listNotes(): NoteMeta[] {
    return Array.from(this.notes.values())
      .map(({ bodyText: _b, rawText: _t, rawLines: _l, rawLinks: _r, ...meta }) => meta)
      .sort((a, b) => b.modifiedAt - a.modifiedAt)
  }

  listFiles(): VaultFile[] {
    return Array.from(this.allFiles.entries()).map(([key, file]) => {
      const note = this.notes.get(key)
      return {
        ...file,
        ext: file.ext.replace(/^\./, ''),
        stem: file.name.slice(0, file.name.length - file.ext.length),
        tags: note?.tags ?? [],
        links: note?.outgoingLinks ?? [],
        properties: note?.frontmatter ?? {}
      }
    })
  }

  /** Every note that embeds audio, or that lists songs which have such a note. */
  listSongs(): SongNote[] {
    const songs = new Map<string, SongNote>()
    const byTitle = new Map<string, string>()
    const describe = (note: IndexedNote, audio: string[]): SongNote => {
      const cover = findCover(
        note.frontmatter,
        note.rawLinks.filter((l) => l.isEmbed).map((l) => l.target)
      )
      return {
        path: note.path,
        stem: note.stem,
        audio,
        cover: cover && /^https:/i.test(cover) ? cover : cover && this.resolveLinkTarget(cover, note.path),
        ...readDetails(note.frontmatter),
        tracklist: parseTracklist(note.rawLines),
        songs: []
      }
    }
    for (const [key, note] of this.notes) {
      const audio = new Set<string>()
      for (const link of note.rawLinks) {
        if (!link.isEmbed || !AUDIO_RE.test(link.target)) continue
        const file = this.resolveLinkTarget(link.target, note.path)
        if (file) audio.add(file)
      }
      if (audio.size === 0) continue
      songs.set(key, describe(note, [...audio]))
      byTitle.set(foldText(note.stem), note.path)
    }

    const lists: SongNote[] = []
    for (const [key, note] of this.notes) {
      const own = songs.get(key)
      const list = own ?? describe(note, [])
      for (const row of list.tracklist) {
        const match = byTitle.get(foldText(row.title))
        if (match && match !== note.path) row.notePath = match
      }
      if (own) continue
      const listed = new Set(list.tracklist.flatMap((row) => row.notePath ?? []))
      for (const link of note.rawLinks) {
        const target = this.resolveLinkTarget(link.target, note.path)
        if (target && songs.has(target.toLowerCase())) listed.add(target)
      }
      if (listed.size > 0) lists.push({ ...list, songs: [...listed] })
    }
    return [...songs.values(), ...lists]
  }

  listTags(): { tag: string; count: number }[] {
    const counts = new Map<string, number>()
    for (const note of this.notes.values()) {
      for (const tag of note.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1)
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  }

  listFolders(): string[] {
    return Array.from(this.allFolders).sort((a, b) => a.localeCompare(b))
  }

  search(query: string, limit = 40): VaultSearchHit[] {
    const trimmed = query.trim()
    if (!trimmed) return []

    // Support tag:foo filter prefix
    if (trimmed.startsWith('#') || trimmed.toLowerCase().startsWith('tag:')) {
      const tagNeedle = trimmed.replace(/^#|^tag:/i, '').toLowerCase()
      return Array.from(this.notes.values())
        .filter((n) => n.tags.some((t) => t.toLowerCase().includes(tagNeedle)))
        .slice(0, limit)
        .map((n) => ({
          path: n.path,
          relativePath: n.relativePath,
          name: n.name,
          stem: n.stem,
          folder: n.folder,
          tags: n.tags,
          score: 10,
          snippet: n.rawLines.find((l) => l.trim() && !l.startsWith('---'))?.slice(0, 140) ?? ''
        }))
    }

    if (!this.searchIndex) return []
    const results = this.searchIndex.search(trimmed).slice(0, limit)
    const lowerNeedle = trimmed.toLowerCase()

    return results
      .map((res) => {
        const note = this.notes.get(String(res.id).toLowerCase())
        if (!note) return null
        const matchingLine = note.rawLines.find((l) => l.toLowerCase().includes(lowerNeedle))
        const snippet = (matchingLine ?? note.bodyText.slice(0, 140)).trim().slice(0, 150)
        return {
          path: note.path,
          relativePath: note.relativePath,
          name: note.name,
          stem: note.stem,
          folder: note.folder,
          tags: note.tags,
          score: res.score,
          snippet
        }
      })
      .filter((x): x is VaultSearchHit => x !== null)
  }

  resolveLinkTarget(rawTarget: string, fromFilePath?: string): string | null {
    const cleaned = normalizeLinkTarget(rawTarget)
    if (!cleaned) return null
    const cleanedLower = cleaned.toLowerCase()

    // 1. Exact relative path match (with or without .md)
    for (const file of this.allFiles.values()) {
      const relNoExt = file.relativePath.replace(/\.(md|markdown)$/i, '').toLowerCase()
      if (file.relativePath.toLowerCase() === cleanedLower || relNoExt === cleanedLower) {
        return file.path
      }
    }

    // 2. Relative to current file's folder
    if (fromFilePath && this.workspaceRoot) {
      const fromFolder = path.dirname(fromFilePath)
      const candidate = path.resolve(fromFolder, rawTarget)
      const candidateMd = path.resolve(fromFolder, `${rawTarget}.md`)
      for (const c of [candidate, candidateMd]) {
        const hit = this.allFiles.get(c.toLowerCase())
        if (hit) return hit.path
      }
    }

    // 3. Stem or exact filename match across vault
    for (const note of this.notes.values()) {
      if (note.stem.toLowerCase() === cleanedLower || note.name.toLowerCase() === cleanedLower) {
        return note.path
      }
    }

    for (const file of this.allFiles.values()) {
      if (file.name.toLowerCase() === cleanedLower) {
        return file.path
      }
    }

    return null
  }

  getBacklinks(targetFilePath: string): BacklinkEntry[] {
    const resolvedTarget = path.resolve(targetFilePath)
    const targetLower = resolvedTarget.toLowerCase()
    const entries: BacklinkEntry[] = []

    for (const note of this.notes.values()) {
      if (note.path.toLowerCase() === targetLower) continue
      for (const link of note.rawLinks) {
        const resolved = this.resolveLinkTarget(link.target, note.path)
        if (resolved && resolved.toLowerCase() === targetLower) {
          entries.push({
            sourcePath: note.path,
            sourceName: note.stem,
            sourceRelativePath: note.relativePath,
            line: link.line,
            snippet: link.snippet
          })
        }
      }
    }

    return entries
  }

  /** Remembers every link that points at a note, so a rename changes those and no others. */
  captureLinksTo(filePath: string): void {
    const targetLower = path.resolve(filePath).toLowerCase()
    this.linksToRenamed.clear()
    if (!this.notes.has(targetLower)) return
    for (const note of this.notes.values()) {
      const targets = note.outgoingLinks.filter(
        (t) => this.resolveLinkTarget(t, note.path)?.toLowerCase() === targetLower
      )
      if (targets.length > 0) this.linksToRenamed.set(note.path, new Set(targets))
    }
  }

  async updateLinksAfterRename(oldFilePath: string, newFilePath: string): Promise<number> {
    if (!this.workspaceRoot) return 0
    const oldPath = path.resolve(oldFilePath)
    const newPath = path.resolve(newFilePath)
    const captured = new Map(this.linksToRenamed)
    this.linksToRenamed.clear()
    const newStem = path.basename(newPath).replace(/\.(md|markdown)$/i, '')

    // If another note already has the new name, the bare name would point at the wrong one
    const isTaken = Array.from(this.notes.values()).some(
      (n) =>
        n.stem.toLowerCase() === newStem.toLowerCase() &&
        ![oldPath, newPath].some((p) => p.toLowerCase() === n.path.toLowerCase())
    )
    const fullTarget = path
      .relative(this.workspaceRoot, newPath)
      .replace(/\\/g, '/')
      .replace(/\.(md|markdown)$/i, '')

    let updatedFiles = 0
    for (const [capturedPath, targets] of captured) {
      const notePath = capturedPath.toLowerCase() === oldPath.toLowerCase() ? newPath : capturedPath
      const relink = (content: string): string => content.replace(
        WIKI_LINK_RE,
        (full, embed: string, target: string, heading: string | undefined, alias: string | undefined) => {
          if (!targets.has(target.trim())) return full
          const prefix = target.includes('/')
            ? `${target.slice(0, target.lastIndexOf('/') + 1)}${newStem}`
            : isTaken
              ? fullTarget
              : newStem
          return `${embed}[[${prefix}${heading ? `#${heading}` : ''}${alias ? `|${alias}` : ''}]]`
        }
      )
      try {
        if (await updateText(notePath, relink)) updatedFiles++
      } catch {
        // Gone, or it cannot be written. The other notes still get their links updated.
      }
    }

    if (updatedFiles > 0) {
      await this.rebuild(this.workspaceRoot)
    }
    return updatedFiles
  }

  getStats(): VaultStats {
    let openTasks = 0
    let doneTasks = 0
    for (const note of this.notes.values()) {
      for (const line of note.rawLines) {
        const box = line.match(/^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s/)
        if (box) box[1] === ' ' ? openTasks++ : doneTasks++
      }
    }
    return { notes: this.notes.size, openTasks, doneTasks }
  }

  /**
   * Finds files by how many times the words appear in their name and text.
   * Every word must appear; "quoted words" are matched as a phrase.
   */
  searchMentions(query: string, limit = 60): MentionResults {
    const pendingPdfs = this.pdfText.pending
    const terms = parseTerms(query)
    if (terms.length === 0) return { hits: [], total: 0, pendingPdfs }

    const hits: MentionHit[] = []
    const inName = new Set<string>()
    for (const [key, file] of this.allFiles) {
      const kind = kindOf(file.ext)
      const stem = foldText(file.name.slice(0, file.name.length - file.ext.length))
      const text = this.getSearchText(key, kind, file.path)
      let mentions = 0
      const matchesAll = terms.every((term) => {
        const count = countMentions(stem, term) + countMentions(text.folded, term)
        mentions += count
        return count > 0
      })
      if (!matchesAll) continue
      if (terms.some((t) => countMentions(stem, t) > 0)) inName.add(file.path)
      hits.push({
        path: file.path,
        relativePath: file.relativePath,
        name: file.name,
        ext: file.ext,
        folder: file.folder,
        kind,
        mentions,
        snippet: '',
        modifiedAt: file.modifiedAt
      })
    }
    hits.sort(
      (a, b) =>
        b.mentions - a.mentions ||
        Number(inName.has(b.path)) - Number(inName.has(a.path)) ||
        b.modifiedAt - a.modifiedAt
    )
    const shown = hits.slice(0, limit)
    for (const hit of shown) {
      const { raw } = this.getSearchText(hit.path.toLowerCase(), hit.kind, hit.path)
      hit.snippet = makeSnippet(raw, terms)
    }
    return { hits: shown, total: hits.length, pendingPdfs }
  }

  private getSearchText(key: string, kind: SearchKind, filePath: string): { raw: string; folded: string } {
    const raw =
      kind === 'note'
        ? (this.notes.get(key)?.rawText ?? '')
        : kind === 'pdf'
          ? this.pdfText.getText(filePath)
          : kind === 'base'
            ? (this.baseTexts.get(key) ?? '')
            : ''
    const cached = this.foldedTexts.get(key)
    if (cached?.raw === raw) return cached
    const entry = { raw, folded: foldText(raw) }
    if (raw) this.foldedTexts.set(key, entry)
    return entry
  }

  private async readBase(filePath: string): Promise<void> {
    try {
      this.baseTexts.set(filePath.toLowerCase(), await fs.readFile(filePath, 'utf-8'))
    } catch {
      this.baseTexts.delete(filePath.toLowerCase())
    }
  }

  async saveAttachment(
    workspaceRoot: string,
    noteFilePath: string,
    fileName: string,
    /** What is in the file, or where it is on the computer */
    source: Uint8Array | string,
    /** Relative to the workspace. Null for a folder beside the note. */
    folder: string | null
  ): Promise<string> {
    const safeNote = assertPathInsideRoot(noteFilePath, workspaceRoot)
    if (typeof source === 'string') {
      if (!(await fs.stat(source)).isFile()) throw new Error('A folder cannot be added to a note.')
      // Already in the workspace: it only needs a link
      const inside = path.relative(workspaceRoot, source)
      if (!inside.startsWith('..') && !path.isAbsolute(inside)) return inside.replace(/\\/g, '/')
    }
    const attachmentsDir =
      folder === null
        ? path.join(path.dirname(safeNote), 'attachments')
        : assertPathInsideRoot(path.join(workspaceRoot, folder), workspaceRoot)
    await fs.mkdir(attachmentsDir, { recursive: true })

    const parsed = path.parse(fileName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_'))
    let dest = path.join(attachmentsDir, `${parsed.name}${parsed.ext}`)
    let counter = 1
    while (true) {
      try {
        await fs.access(dest)
        dest = path.join(attachmentsDir, `${parsed.name}-${counter}${parsed.ext}`)
        counter++
      } catch {
        break
      }
    }
    const safeDest = assertPathInsideRoot(dest, workspaceRoot)
    if (typeof source === 'string') await fs.copyFile(source, safeDest)
    else await fs.writeFile(safeDest, source)
    await this.indexFile(safeDest)
    return path.relative(workspaceRoot, safeDest).replace(/\\/g, '/')
  }

  getGraphData(): GraphData {
    const nodeMap = new Map<string, GraphNode>()
    const edgeSet = new Set<string>()
    const edges: GraphEdge[] = []
    const folderSet = new Set<string>()
    const tagSet = new Set<string>()
    const extSet = new Set<string>()

    // Add all markdown notes as resolved nodes
    for (const note of this.notes.values()) {
      const id = note.path
      nodeMap.set(id.toLowerCase(), {
        id,
        label: note.stem,
        path: note.path,
        folder: note.folder || '/',
        extension: path.extname(note.name).toLowerCase() || '.md',
        tags: note.tags,
        resolved: true,
        degree: 0,
        size: note.size
      })
      folderSet.add(note.folder || '/')
      extSet.add(path.extname(note.name).toLowerCase() || '.md')
      note.tags.forEach((t) => tagSet.add(t))
    }

    // Add edges and unresolved or non-md linked nodes
    for (const note of this.notes.values()) {
      for (const rawTarget of note.outgoingLinks) {
        const resolved = this.resolveLinkTarget(rawTarget, note.path)
        let targetId: string
        if (resolved) {
          targetId = resolved
          const key = resolved.toLowerCase()
          if (!nodeMap.has(key)) {
            const file = this.allFiles.get(key)
            nodeMap.set(key, {
              id: resolved,
              label: file?.name ?? path.basename(resolved),
              path: resolved,
              folder: file?.folder || '/',
              extension: file?.ext || path.extname(resolved).toLowerCase(),
              tags: [],
              resolved: true,
              degree: 0,
              size: file?.size ?? 1024
            })
            if (file?.ext) extSet.add(file.ext)
            folderSet.add(file?.folder || '/')
          }
        } else {
          const clean = normalizeLinkTarget(rawTarget)
          targetId = `unresolved:${clean.toLowerCase()}`
          if (!nodeMap.has(targetId)) {
            nodeMap.set(targetId, {
              id: targetId,
              label: clean,
              folder: '/',
              extension: '.unresolved',
              tags: [],
              resolved: false,
              degree: 0,
              size: 512
            })
            extSet.add('.unresolved')
          }
        }

        if (note.path.toLowerCase() === targetId.toLowerCase()) continue
        const edgeKey = `${note.path.toLowerCase()}->${targetId.toLowerCase()}`
        if (!edgeSet.has(edgeKey)) {
          edgeSet.add(edgeKey)
          edges.push({ source: note.path, target: targetId })
          const srcNode = nodeMap.get(note.path.toLowerCase())
          const dstNode = nodeMap.get(targetId.toLowerCase())
          if (srcNode) srcNode.degree++
          if (dstNode) dstNode.degree++
        }
      }
    }

    return {
      nodes: Array.from(nodeMap.values()),
      edges,
      folders: Array.from(folderSet).sort(),
      tags: Array.from(tagSet).sort(),
      extensions: Array.from(extSet).sort()
    }
  }
}
