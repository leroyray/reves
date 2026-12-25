import fs from 'fs/promises'
import path from 'path'
import MiniSearch from 'minisearch'
import { parse as parseYaml } from 'yaml'
import type {
  BacklinkEntry,
  GraphData,
  GraphEdge,
  GraphNode,
  NoteMeta,
  VaultFile,
  VaultSearchHit
} from '@shared/types'
import { REVES_DIR_NAME } from './workspaceService'
import { assertPathInsideRoot } from './fileService'

const IGNORED_DIRS = new Set([REVES_DIR_NAME, '.git', 'node_modules'])
const WIKI_LINK_RE = /(!?)\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g
const INLINE_TAG_RE = /(?:^|[\s(])#(?=[^\s]*[\p{L}_])([\p{L}\p{N}_/-]+)/gu
const HEADING_RE = /^#{1,6}\s+(.+)$/gm

interface IndexedNote extends NoteMeta {
  bodyText: string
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

  constructor(onUpdated?: () => void) {
    this.onUpdated = onUpdated
  }

  async rebuild(workspaceRoot: string): Promise<void> {
    this.workspaceRoot = path.resolve(workspaceRoot)
    this.notes.clear()
    this.allFiles.clear()
    this.allFolders.clear()

    await this.walkDirectory(this.workspaceRoot)
    this.rebuildMiniSearch()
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
        }
      }
    }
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
    }
    this.onUpdated?.()
  }

  removeFile(filePath: string): void {
    const key = path.resolve(filePath).toLowerCase()
    const hadNote = this.notes.delete(key)
    this.allFiles.delete(key)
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
      .map(({ bodyText: _b, rawLines: _l, rawLinks: _r, ...meta }) => meta)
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

  async updateLinksAfterRename(oldFilePath: string, newFilePath: string): Promise<number> {
    if (!this.workspaceRoot) return 0
    const oldStem = path.basename(oldFilePath).replace(/\.(md|markdown)$/i, '')
    const newStem = path.basename(newFilePath).replace(/\.(md|markdown)$/i, '')
    if (!oldStem || !newStem || oldStem === newStem) return 0

    let updatedFiles = 0
    const oldStemLower = oldStem.toLowerCase()

    for (const note of this.notes.values()) {
      let content: string
      try {
        content = await fs.readFile(note.path, 'utf-8')
      } catch {
        continue
      }

      let changed = false
      const replaced = content.replace(
        WIKI_LINK_RE,
        (full, embed: string, target: string, heading: string | undefined, alias: string | undefined) => {
          const norm = normalizeLinkTarget(target).toLowerCase()
          const targetBase = norm.split('/').pop() ?? norm
          if (targetBase !== oldStemLower) return full

          changed = true
          const prefix = target.includes('/')
            ? `${target.slice(0, target.lastIndexOf('/') + 1)}${newStem}`
            : newStem
          const hPart = heading ? `#${heading}` : ''
          const aPart = alias ? `|${alias}` : ''
          return `${embed}[[${prefix}${hPart}${aPart}]]`
        }
      )

      if (changed) {
        await fs.writeFile(note.path, replaced, 'utf-8')
        updatedFiles++
      }
    }

    if (updatedFiles > 0) {
      await this.rebuild(this.workspaceRoot)
    }
    return updatedFiles
  }

  async saveAttachment(
    workspaceRoot: string,
    noteFilePath: string,
    fileName: string,
    bytes: Uint8Array
  ): Promise<string> {
    const safeNote = assertPathInsideRoot(noteFilePath, workspaceRoot)
    const attachmentsDir = path.join(path.dirname(safeNote), 'attachments')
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
    await fs.writeFile(safeDest, bytes)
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
