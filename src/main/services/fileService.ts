import { shell } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import type { DeleteMode, FileInfo, FileNode, SearchResult } from '@shared/types'
import { readText, writeText } from './noteFiles'
import { REVES_DIR_NAME } from './workspaceService'

const IGNORED_SEARCH_DIRS = new Set([REVES_DIR_NAME, '.git', 'node_modules'])
const INVALID_NAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/

export function assertPathInsideRoot(targetPath: string, rootPath: string): string {
  const resolvedTarget = path.resolve(targetPath)
  const resolvedRoot = path.resolve(rootPath)
  const rel = path.relative(resolvedRoot, resolvedTarget)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Access denied: path is outside the active workspace.')
  }
  return resolvedTarget
}

export function isValidFileName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed || trimmed === '.' || trimmed === '..') return false
  if (INVALID_NAME_CHARS.test(trimmed)) return false
  return true
}

export class FileService {
  async readDir(
    workspaceRoot: string,
    dirPath: string,
    options: { showHidden?: boolean } = {}
  ): Promise<FileNode[]> {
    const safeDir = assertPathInsideRoot(dirPath, workspaceRoot)
    const entries = await fs.readdir(safeDir, { withFileTypes: true })
    const results: FileNode[] = []

    for (const entry of entries) {
      // Hide .reves internal directory unless showHidden is explicitly enabled
      const isHidden = entry.name.startsWith('.')
      if (isHidden && !options.showHidden) continue

      const fullPath = path.join(safeDir, entry.name)
      try {
        const stat = await fs.stat(fullPath)
        results.push({
          name: entry.name,
          path: fullPath,
          relativePath: path.relative(workspaceRoot, fullPath),
          isDirectory: entry.isDirectory(),
          extension: entry.isDirectory() ? '' : path.extname(entry.name).toLowerCase(),
          size: entry.isDirectory() ? 0 : stat.size,
          modifiedAt: stat.mtimeMs
        })
      } catch {
        // Skip unreadable or broken symlink entries
      }
    }

    return results
  }

  async readFileText(workspaceRoot: string, filePath: string): Promise<string> {
    const safePath = assertPathInsideRoot(filePath, workspaceRoot)
    const stat = await fs.stat(safePath)
    if (stat.isDirectory()) {
      throw new Error('Cannot read a folder as text.')
    }
    return readText(safePath)
  }

  async writeFileText(
    workspaceRoot: string,
    filePath: string,
    content: string,
    overwrite = true
  ): Promise<void> {
    const safePath = assertPathInsideRoot(filePath, workspaceRoot)
    if (!overwrite) {
      const exists = await this.exists(workspaceRoot, safePath)
      if (exists) throw new Error('File already exists.')
    }
    await fs.mkdir(path.dirname(safePath), { recursive: true })
    await writeText(safePath, content)
  }

  async createFile(
    workspaceRoot: string,
    parentDir: string,
    name: string,
    initialContent = ''
  ): Promise<FileInfo> {
    if (!isValidFileName(name)) {
      throw new Error('Invalid file name.')
    }
    const safeParent = assertPathInsideRoot(parentDir, workspaceRoot)
    const targetPath = assertPathInsideRoot(path.join(safeParent, name.trim()), workspaceRoot)
    if (await this.exists(workspaceRoot, targetPath)) {
      throw new Error(`"${name.trim()}" already exists.`)
    }
    await fs.writeFile(targetPath, initialContent, 'utf-8')
    return this.getInfo(workspaceRoot, targetPath)
  }

  async createFolder(
    workspaceRoot: string,
    parentDir: string,
    name: string
  ): Promise<FileInfo> {
    if (!isValidFileName(name)) {
      throw new Error('Invalid folder name.')
    }
    const safeParent = assertPathInsideRoot(parentDir, workspaceRoot)
    const targetPath = assertPathInsideRoot(path.join(safeParent, name.trim()), workspaceRoot)
    if (await this.exists(workspaceRoot, targetPath)) {
      throw new Error(`"${name.trim()}" already exists.`)
    }
    await fs.mkdir(targetPath)
    return this.getInfo(workspaceRoot, targetPath)
  }

  async rename(
    workspaceRoot: string,
    targetPath: string,
    newName: string
  ): Promise<FileInfo> {
    if (!isValidFileName(newName)) {
      throw new Error('Invalid name.')
    }
    const safeTarget = assertPathInsideRoot(targetPath, workspaceRoot)
    const parentDir = path.dirname(safeTarget)
    const destPath = assertPathInsideRoot(path.join(parentDir, newName.trim()), workspaceRoot)

    const isCaseOnlyRename = safeTarget.toLowerCase() === destPath.toLowerCase()
    if (!isCaseOnlyRename && (await this.exists(workspaceRoot, destPath))) {
      throw new Error(`"${newName.trim()}" already exists in this folder.`)
    }
    await fs.rename(safeTarget, destPath)
    return this.getInfo(workspaceRoot, destPath)
  }

  async delete(
    workspaceRoot: string,
    targetPath: string,
    mode: DeleteMode = 'trash'
  ): Promise<void> {
    const safeTarget = assertPathInsideRoot(targetPath, workspaceRoot)
    if (path.resolve(safeTarget).toLowerCase() === path.resolve(workspaceRoot).toLowerCase()) {
      throw new Error('Cannot delete the workspace root folder.')
    }
    if (mode === 'trash') {
      await shell.trashItem(safeTarget)
    } else {
      await fs.rm(safeTarget, { recursive: true, force: true })
    }
  }

  async move(
    workspaceRoot: string,
    sourcePath: string,
    targetDir: string,
    overwrite = false
  ): Promise<FileInfo> {
    const safeSource = assertPathInsideRoot(sourcePath, workspaceRoot)
    const safeTargetDir = assertPathInsideRoot(targetDir, workspaceRoot)
    const stat = await fs.stat(safeTargetDir)
    if (!stat.isDirectory()) {
      throw new Error('Destination must be a folder.')
    }
    const destPath = assertPathInsideRoot(
      path.join(safeTargetDir, path.basename(safeSource)),
      workspaceRoot
    )

    if (safeSource.toLowerCase() === destPath.toLowerCase()) {
      return this.getInfo(workspaceRoot, safeSource)
    }

    // Prevent moving a folder into itself or its own descendant
    const rel = path.relative(safeSource, safeTargetDir)
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
      throw new Error('Cannot move a folder into itself.')
    }

    if (!overwrite && (await this.exists(workspaceRoot, destPath))) {
      throw new Error(`"${path.basename(safeSource)}" already exists in the destination folder.`)
    }

    try {
      await fs.rename(safeSource, destPath)
    } catch {
      // Fallback across devices
      await fs.cp(safeSource, destPath, { recursive: true, force: overwrite })
      await fs.rm(safeSource, { recursive: true, force: true })
    }
    return this.getInfo(workspaceRoot, destPath)
  }

  /** Copies files and folders from anywhere on the computer. Those already in the workspace are given back, to be moved. */
  async importFiles(workspaceRoot: string, targetDir: string, sources: string[]): Promise<{ copied: string[]; inside: string[] }> {
    const dir = assertPathInsideRoot(targetDir, workspaceRoot)
    const copied: string[] = []
    const inside: string[] = []
    for (const given of sources) {
      const source = path.resolve(given)
      const rel = path.relative(path.resolve(workspaceRoot), source)
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
        inside.push(source)
        continue
      }
      const toDir = path.relative(source, dir)
      if (!toDir.startsWith('..') && !path.isAbsolute(toDir)) throw new Error('A folder cannot be copied into itself.')
      const isFolder = (await fs.stat(source)).isDirectory()
      const { name, ext } = isFolder ? { name: path.basename(source), ext: '' } : path.parse(source)
      let dest = path.join(dir, `${name}${ext}`)
      for (let n = 1; await this.exists(workspaceRoot, dest); n++) dest = path.join(dir, `${name}-${n}${ext}`)
      await fs.cp(source, dest, { recursive: true, force: false, errorOnExist: true })
      copied.push(dest)
    }
    return { copied, inside }
  }

  async copy(
    workspaceRoot: string,
    sourcePath: string,
    targetDir: string
  ): Promise<FileInfo> {
    const safeSource = assertPathInsideRoot(sourcePath, workspaceRoot)
    const safeTargetDir = assertPathInsideRoot(targetDir, workspaceRoot)
    const parsed = path.parse(safeSource)

    let destPath = path.join(safeTargetDir, parsed.base)
    let counter = 1
    while (await this.exists(workspaceRoot, destPath)) {
      const candidate = parsed.ext
        ? `${parsed.name} (${counter})${parsed.ext}`
        : `${parsed.base} (${counter})`
      destPath = path.join(safeTargetDir, candidate)
      counter++
    }

    const safeDest = assertPathInsideRoot(destPath, workspaceRoot)
    await fs.cp(safeSource, safeDest, { recursive: true })
    return this.getInfo(workspaceRoot, safeDest)
  }

  async exists(workspaceRoot: string, targetPath: string): Promise<boolean> {
    const safePath = assertPathInsideRoot(targetPath, workspaceRoot)
    try {
      await fs.access(safePath)
      return true
    } catch {
      return false
    }
  }

  async getInfo(workspaceRoot: string, targetPath: string): Promise<FileInfo> {
    const safePath = assertPathInsideRoot(targetPath, workspaceRoot)
    const stat = await fs.stat(safePath)
    const name = path.basename(safePath)
    return {
      name,
      path: safePath,
      relativePath: path.relative(workspaceRoot, safePath),
      isDirectory: stat.isDirectory(),
      extension: stat.isDirectory() ? '' : path.extname(name).toLowerCase(),
      size: stat.isDirectory() ? 0 : stat.size,
      createdAt: stat.birthtimeMs,
      modifiedAt: stat.mtimeMs
    }
  }

  async countItems(workspaceRoot: string, targetPath: string): Promise<number> {
    const safePath = assertPathInsideRoot(targetPath, workspaceRoot)
    const stat = await fs.stat(safePath)
    if (!stat.isDirectory()) return 1
    let count = 0
    const walk = async (dir: string): Promise<void> => {
      const entries = await fs.readdir(dir, { withFileTypes: true })
      for (const entry of entries) {
        count++
        if (count > 500) return
        if (entry.isDirectory()) {
          await walk(path.join(dir, entry.name))
        }
      }
    }
    await walk(safePath)
    return count
  }

  async search(
    workspaceRoot: string,
    dirPath: string,
    query: string,
    options: { showHidden?: boolean; limit?: number } = {}
  ): Promise<SearchResult[]> {
    const safeDir = assertPathInsideRoot(dirPath, workspaceRoot)
    const needle = query.trim().toLowerCase()
    if (!needle) return []
    const limit = options.limit ?? 100
    const matches: SearchResult[] = []

    const walk = async (currentDir: string): Promise<void> => {
      if (matches.length >= limit) return
      let entries
      try {
        entries = await fs.readdir(currentDir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (matches.length >= limit) return
        if (IGNORED_SEARCH_DIRS.has(entry.name)) continue
        if (entry.name.startsWith('.') && !options.showHidden) continue
        const fullPath = path.join(currentDir, entry.name)
        const relPath = path.relative(workspaceRoot, fullPath)
        if (
          entry.name.toLowerCase().includes(needle) ||
          relPath.toLowerCase().includes(needle)
        ) {
          try {
            const stat = await fs.stat(fullPath)
            matches.push({
              name: entry.name,
              path: fullPath,
              relativePath: relPath,
              isDirectory: entry.isDirectory(),
              extension: entry.isDirectory() ? '' : path.extname(entry.name).toLowerCase(),
              modifiedAt: stat.mtimeMs
            })
          } catch {
            // Skip
          }
        }
        if (entry.isDirectory()) {
          await walk(fullPath)
        }
      }
    }

    await walk(safeDir)
    return matches
  }

  async openExternal(workspaceRoot: string, targetPath: string): Promise<void> {
    const safePath = assertPathInsideRoot(targetPath, workspaceRoot)
    const errorMsg = await shell.openPath(safePath)
    if (errorMsg) {
      throw new Error(errorMsg)
    }
  }

  async revealInExplorer(workspaceRoot: string, targetPath: string): Promise<void> {
    const safePath = assertPathInsideRoot(targetPath, workspaceRoot)
    shell.showItemInFolder(safePath)
  }
}
