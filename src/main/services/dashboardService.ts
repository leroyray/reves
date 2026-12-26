import { execFile } from 'child_process'
import fs from 'fs/promises'
import path from 'path'
import { REVES_DIR_NAME } from './workspaceService'
import { assertPathInsideRoot } from './fileService'

const toRelative = (root: string, file: string): string =>
  path.relative(root, file).replace(/\\/g, '/')

async function freePath(dir: string, fileName: string): Promise<string> {
  const { name, ext } = path.parse(fileName)
  for (let n = 0; ; n++) {
    const candidate = path.join(dir, n ? `${name}-${n}${ext}` : fileName)
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
  }
}

export class DashboardService {
  private file(root: string): string {
    return path.join(root, REVES_DIR_NAME, 'dashboard.json')
  }

  /** Null when the workspace has no dashboard yet. A damaged file is set aside, never overwritten. */
  async load(root: string): Promise<{ data: unknown; damaged: boolean }> {
    let raw: string
    try {
      raw = await fs.readFile(this.file(root), 'utf-8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { data: null, damaged: false }
      throw err
    }
    try {
      return { data: JSON.parse(raw), damaged: false }
    } catch {
      const dir = path.join(root, REVES_DIR_NAME)
      await fs.rename(this.file(root), await freePath(dir, 'dashboard.damaged.json'))
      return { data: null, damaged: true }
    }
  }

  async save(root: string, data: unknown): Promise<void> {
    const target = this.file(root)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(`${target}.tmp`, JSON.stringify(data, null, 2), 'utf-8')
    await fs.rename(`${target}.tmp`, target)
  }

  /** Pictures already in the workspace are used in place; others are copied into .reves/images. */
  async importImage(root: string, source: string): Promise<string> {
    try {
      return toRelative(root, assertPathInsideRoot(source, root))
    } catch {
      const dir = path.join(root, REVES_DIR_NAME, 'images')
      await fs.mkdir(dir, { recursive: true })
      const dest = await freePath(dir, path.basename(source))
      await fs.copyFile(source, dest)
      return toRelative(root, dest)
    }
  }
}

const LOCATION_SCRIPT = `
Add-Type -AssemblyName System.Device
$w = New-Object System.Device.Location.GeoCoordinateWatcher
$null = $w.TryStart($true, [TimeSpan]::FromSeconds(5))
$end = (Get-Date).AddSeconds(12)
while ($w.Position.Location.IsUnknown -and $w.Permission -ne 'Denied' -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 150 }
$p = $w.Position.Location
if ($p.IsUnknown) { "$($w.Permission)" } else {
  $c = [Globalization.CultureInfo]::InvariantCulture
  $p.Latitude.ToString($c) + ',' + $p.Longitude.ToString($c)
}
$w.Stop()`

/**
 * Asks Windows where this computer is. Rounded to about 1 km, which is all a forecast needs.
 * (Chromium's own geolocation needs a Google API key, so it does not work in Electron.)
 */
export function getDeviceLocation(): Promise<{ lat: number; lon: number }> {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Device location is only available on Windows. Choose a city.'))
  }
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(LOCATION_SCRIPT, 'utf16le').toString('base64')],
      { timeout: 25_000, windowsHide: true },
      (err, stdout) => {
        const match = stdout?.trim().match(/^(-?[\d.]+),(-?[\d.]+)$/)
        if (match) {
          const round = (v: string): number => Math.round(Number(v) * 100) / 100
          resolve({ lat: round(match[1]), lon: round(match[2]) })
        } else if (!err && stdout.includes('Denied')) {
          reject(new Error('Location is turned off in Windows. Turn it on, or choose a city.'))
        } else {
          reject(new Error('Windows could not find this location. Try again, or choose a city.'))
        }
      }
    )
  })
}
