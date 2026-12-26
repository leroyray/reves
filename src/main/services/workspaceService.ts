import { app } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import {
  createDefaultMetadata,
  MODULES,
  type CssSnippet,
  type LayoutNode,
  type WorkspaceMetadata
} from '@shared/types'

export const REVES_DIR_NAME = '.reves'
const METADATA_FILE = 'workspace.json'
const SNIPPETS_DIR = 'snippets'

/** Tabs saved by an older version for a page that no longer exists open Home instead */
function withoutRemovedPages(node: LayoutNode): LayoutNode {
  if (node.type === 'split') return { ...node, children: node.children.map(withoutRemovedPages) }
  return {
    ...node,
    tabs: node.tabs.map((t) =>
      t.kind === 'module' && !MODULES.some((m) => m.id === t.moduleId) ? { ...t, title: 'Home', moduleId: 'home' } : t
    )
  }
}

export class WorkspaceService {
  getRevesDir(workspacePath: string): string {
    return path.join(workspacePath, REVES_DIR_NAME)
  }

  getMetadataPath(workspacePath: string): string {
    return path.join(this.getRevesDir(workspacePath), METADATA_FILE)
  }

  getSnippetsDir(workspacePath: string | null): string {
    if (workspacePath) {
      return path.join(this.getRevesDir(workspacePath), SNIPPETS_DIR)
    }
    return path.join(app.getPath('userData'), SNIPPETS_DIR)
  }

  async ensureWorkspaceDirs(workspacePath: string): Promise<void> {
    await fs.mkdir(this.getRevesDir(workspacePath), { recursive: true })
    await fs.mkdir(this.getSnippetsDir(workspacePath), { recursive: true })
  }

  async loadMetadata(workspacePath: string): Promise<WorkspaceMetadata> {
    const metadataPath = this.getMetadataPath(workspacePath)
    try {
      const raw = await fs.readFile(metadataPath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<WorkspaceMetadata>
      const defaults = createDefaultMetadata()
      return {
        pinnedPaths: Array.isArray(parsed.pinnedPaths) ? parsed.pinnedPaths : defaults.pinnedPaths,
        favoritePaths: Array.isArray(parsed.favoritePaths)
          ? parsed.favoritePaths
          : defaults.favoritePaths,
        recentPaths: Array.isArray(parsed.recentPaths) ? parsed.recentPaths : defaults.recentPaths,
        expandedFolders: Array.isArray(parsed.expandedFolders)
          ? parsed.expandedFolders
          : defaults.expandedFolders,
        layout: parsed.layout ? withoutRemovedPages(parsed.layout) : defaults.layout,
        activePaneId: parsed.activePaneId ?? defaults.activePaneId,
        updatedAt: parsed.updatedAt ?? Date.now()
      }
    } catch {
      const defaults = createDefaultMetadata()
      await this.ensureWorkspaceDirs(workspacePath)
      await this.saveMetadata(workspacePath, defaults)
      return defaults
    }
  }

  async saveMetadata(workspacePath: string, metadata: WorkspaceMetadata): Promise<void> {
    await this.ensureWorkspaceDirs(workspacePath)
    const metadataPath = this.getMetadataPath(workspacePath)
    const tmpPath = `${metadataPath}.tmp`
    const payload: WorkspaceMetadata = {
      ...metadata,
      updatedAt: Date.now()
    }
    await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf-8')
    await fs.rename(tmpPath, metadataPath)
  }

  async listSnippets(workspacePath: string | null): Promise<CssSnippet[]> {
    const dir = this.getSnippetsDir(workspacePath)
    await fs.mkdir(dir, { recursive: true })
    const entries = await fs.readdir(dir, { withFileTypes: true })
    const snippets: CssSnippet[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.css')) continue
      const fullPath = path.join(dir, entry.name)
      try {
        const content = await fs.readFile(fullPath, 'utf-8')
        snippets.push({
          name: entry.name.replace(/\.css$/i, ''),
          fileName: entry.name,
          path: fullPath,
          content
        })
      } catch {
        // Ignore unreadable snippet
      }
    }
    return snippets.sort((a, b) => a.name.localeCompare(b.name))
  }

  async createSnippet(workspacePath: string | null, rawName: string): Promise<CssSnippet> {
    const dir = this.getSnippetsDir(workspacePath)
    await fs.mkdir(dir, { recursive: true })
    const sanitized = rawName
      .trim()
      .replace(/\.css$/i, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    if (!sanitized) {
      throw new Error('Snippet name cannot be empty.')
    }
    const fileName = `${sanitized}.css`
    const fullPath = path.join(dir, fileName)
    const template = `/* Rêves CSS Snippet: ${sanitized} */\n\n`
    try {
      await fs.access(fullPath)
      throw new Error(`A snippet named "${fileName}" already exists.`)
    } catch (err) {
      if (err instanceof Error && err.message.includes('already exists')) throw err
    }
    await fs.writeFile(fullPath, template, 'utf-8')
    return {
      name: sanitized,
      fileName,
      path: fullPath,
      content: template
    }
  }
}
