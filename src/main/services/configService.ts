import { app } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import {
  DEFAULT_SETTINGS,
  type AppConfig,
  type AppSettings,
  type Workspace
} from '@shared/types'

export class ConfigService {
  private configPath: string
  private config: AppConfig

  constructor() {
    this.configPath = path.join(app.getPath('userData'), 'config.json')
    this.config = {
      workspaces: [],
      activeWorkspaceId: null,
      settings: { ...DEFAULT_SETTINGS }
    }
  }

  async init(): Promise<AppConfig> {
    try {
      const raw = await fs.readFile(this.configPath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<AppConfig>
      this.config = {
        workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
        activeWorkspaceId: parsed.activeWorkspaceId ?? null,
        settings: {
          ...DEFAULT_SETTINGS,
          ...(parsed.settings ?? {})
        }
      }
      // If a default workspace is configured and exists, prefer it on startup
      if (this.config.settings.defaultWorkspaceId) {
        const exists = this.config.workspaces.some(
          (w) => w.id === this.config.settings.defaultWorkspaceId
        )
        if (exists) {
          this.config.activeWorkspaceId = this.config.settings.defaultWorkspaceId
        }
      }
      // Ensure activeWorkspaceId points to a valid workspace
      if (
        this.config.activeWorkspaceId &&
        !this.config.workspaces.some((w) => w.id === this.config.activeWorkspaceId)
      ) {
        this.config.activeWorkspaceId = this.config.workspaces[0]?.id ?? null
      }
    } catch {
      await this.save()
    }
    return this.getConfig()
  }

  getConfig(): AppConfig {
    return {
      workspaces: this.config.workspaces.map((w) => ({ ...w })),
      activeWorkspaceId: this.config.activeWorkspaceId,
      settings: { ...this.config.settings }
    }
  }

  getSettings(): AppSettings {
    return { ...this.config.settings }
  }

  getActiveWorkspace(): Workspace | null {
    if (!this.config.activeWorkspaceId) return null
    return (
      this.config.workspaces.find((w) => w.id === this.config.activeWorkspaceId) ?? null
    )
  }

  getWorkspaceRoots(): string[] {
    return this.config.workspaces.map((w) => path.resolve(w.path))
  }

  async addWorkspace(folderPath: string, customName?: string): Promise<Workspace> {
    const resolved = path.resolve(folderPath)
    const existing = this.config.workspaces.find(
      (w) => path.resolve(w.path).toLowerCase() === resolved.toLowerCase()
    )
    if (existing) {
      existing.lastOpenedAt = Date.now()
      this.config.activeWorkspaceId = existing.id
      await this.save()
      return { ...existing }
    }

    const workspace: Workspace = {
      id: crypto.randomUUID(),
      name: customName?.trim() || path.basename(resolved) || resolved,
      path: resolved,
      createdAt: Date.now(),
      lastOpenedAt: Date.now()
    }
    this.config.workspaces.push(workspace)
    this.config.activeWorkspaceId = workspace.id
    await this.save()
    return { ...workspace }
  }

  async setActiveWorkspace(workspaceId: string): Promise<Workspace | null> {
    const ws = this.config.workspaces.find((w) => w.id === workspaceId)
    if (!ws) return null
    ws.lastOpenedAt = Date.now()
    this.config.activeWorkspaceId = ws.id
    await this.save()
    return { ...ws }
  }

  async removeWorkspace(workspaceId: string): Promise<AppConfig> {
    this.config.workspaces = this.config.workspaces.filter((w) => w.id !== workspaceId)
    if (this.config.activeWorkspaceId === workspaceId) {
      this.config.activeWorkspaceId = this.config.workspaces[0]?.id ?? null
    }
    if (this.config.settings.defaultWorkspaceId === workspaceId) {
      this.config.settings.defaultWorkspaceId = null
    }
    await this.save()
    return this.getConfig()
  }

  async renameWorkspace(workspaceId: string, name: string): Promise<AppConfig> {
    const ws = this.config.workspaces.find((w) => w.id === workspaceId)
    if (ws && name.trim()) {
      ws.name = name.trim()
      await this.save()
    }
    return this.getConfig()
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.config.settings = {
      ...this.config.settings,
      ...patch
    }
    await this.save()
    return this.getSettings()
  }

  async resetSettings(): Promise<AppSettings> {
    this.config.settings = {
      ...DEFAULT_SETTINGS,
      defaultWorkspaceId: null
    }
    await this.save()
    return this.getSettings()
  }

  private async save(): Promise<void> {
    const dir = path.dirname(this.configPath)
    await fs.mkdir(dir, { recursive: true })
    const tmpPath = `${this.configPath}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(this.config, null, 2), 'utf-8')
    await fs.rename(tmpPath, this.configPath)
  }
}
