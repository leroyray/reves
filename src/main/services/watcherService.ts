import chokidar, { type FSWatcher } from 'chokidar'
import path from 'path'
import type { FsChangeEvent } from '@shared/types'
import { REVES_DIR_NAME } from './workspaceService'

export class WatcherService {
  private watcher: FSWatcher | null = null
  private currentRoot: string | null = null
  private emit: (event: FsChangeEvent) => void

  constructor(emit: (event: FsChangeEvent) => void) {
    this.emit = emit
  }

  async watch(workspacePath: string): Promise<void> {
    const resolved = path.resolve(workspacePath)
    if (this.currentRoot === resolved && this.watcher) return
    await this.stop()

    this.currentRoot = resolved
    this.watcher = chokidar.watch(resolved, {
      ignoreInitial: true,
      depth: 8,
      awaitWriteFinish: {
        stabilityThreshold: 120,
        pollInterval: 50
      },
      ignored: (targetPath) => {
        const rel = path.relative(resolved, targetPath)
        if (!rel) return false
        const segments = rel.split(path.sep)
        return segments.some(
          (seg) => seg === REVES_DIR_NAME || seg === '.git' || seg === 'node_modules'
        )
      }
    })

    const forward = (event: FsChangeEvent['event']) => (filePath: string) => {
      this.emit({
        event,
        path: filePath,
        workspacePath: resolved
      })
    }

    this.watcher
      .on('add', forward('add'))
      .on('addDir', forward('addDir'))
      .on('change', forward('change'))
      .on('unlink', forward('unlink'))
      .on('unlinkDir', forward('unlinkDir'))
      .on('error', () => {
        // Silently ignore transient OS watcher permission errors
      })
  }

  async stop(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close()
      this.watcher = null
    }
    this.currentRoot = null
  }
}
