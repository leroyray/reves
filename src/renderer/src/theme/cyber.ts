/** Shared colours and helpers of the Cyberpunk theme. Its styles are in styles/cyberpunk.css. */
import { ACCENT_PRESETS } from '@shared/types'
import { useAppStore } from '@/store/useAppStore'

export const CYBER_ACCENT = '#ff8ac6'

export const useCyber = (): boolean => useAppStore((s) => s.config.settings.uiTheme === 'cyberpunk')

/** The accent colour in use. Cyberpunk has its own. */
export function useAccent(): string {
  const cyber = useCyber()
  const accent = useAppStore((s) => s.config.settings.accentColor)
  return cyber ? CYBER_ACCENT : accent
}

/** From empty to solid */
export const GLYPHS = ' .-:+*xXZE08#%@'
export const GLYPH_FONT = "Consolas, 'Cascadia Mono', monospace"

export const wantsStillness = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A steady pseudo-random number from 0 to 1 */
export function noise(a: number, b: number, c = 0): number {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
  return n - Math.floor(n)
}

/** Colour of a character by strength, 0 to 1: purple, then pink, then near white, with a little yellow */
export function glyphColor(strength: number, chance: number): string {
  if (strength < 0.3) return `rgba(168, 124, 255, ${0.5 + strength * 1.5})`
  if (chance > 0.95) return '#ffd99a'
  if (strength < 0.68) return `hsl(${328 - chance * 26} ${80 - strength * 20}% ${62 + strength * 18}%)`
  return `hsl(${265 + chance * 60} 65% 93%)`
}

/** The habit colours of the Default theme, in this theme's range. What is saved stays the same. */
const HABIT_COLORS = ['#9d8cff', '#7f93ff', '#c08bff', '#e48cff', '#ffb3dc', '#ffd08a', '#ff6fb5', '#b9adc9']
export function habitColor(color: string, cyber: boolean): string {
  const at = ACCENT_PRESETS.findIndex((p) => p.value.toLowerCase() === color.toLowerCase())
  return cyber && at >= 0 ? HABIT_COLORS[at % HABIT_COLORS.length] : color
}

/** Graph colours by cluster size, largest first */
export const CLUSTER_COLORS = ['#ff6fc0', '#a970ff', '#7f93ff', '#ffc978', '#e48cff', '#c9b3ff']
/** A note with this many links is the middle of its own cluster */
const HUB_LINKS = 8
const STAR_COLORS = ['#cfc4e6', '#cfc4e6', '#cfc4e6', '#cfc4e6', '#a970ff', '#ff8ac6', '#ffd99a']

/**
 * Notes around the same hub share a colour: every note follows its best-connected neighbour until it
 * reaches a hub, or a note that has none better. Hubs keep their own colour even when they link to
 * each other, so one large connected vault still shows its parts. Unlinked notes are pale stars.
 */
export function clusterNodes(
  ids: string[],
  links: Array<[string, string]>
): { color: Map<string, string>; hubs: Map<string, number>; linked: Set<string> } {
  const near = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (const [a, b] of links) {
    if (a === b) continue
    near.get(a)?.push(b)
    near.get(b)?.push(a)
  }
  const degree = (id: string): number => near.get(id)?.length ?? 0
  const above = (a: string, b: string): boolean => degree(a) > degree(b) || (degree(a) === degree(b) && a > b)
  const hubOf = new Map<string, string>()
  const members = new Map<string, number>()
  for (const id of ids) {
    if (degree(id) === 0) continue
    let hub = id
    while (degree(hub) < HUB_LINKS) {
      const next = near.get(hub)!.reduce((best, n) => (above(n, best) ? n : best), hub)
      if (next === hub) break
      hub = next
    }
    hubOf.set(id, hub)
    members.set(hub, (members.get(hub) ?? 0) + 1)
  }
  const ranked = [...members].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  const hubColor = new Map(ranked.map(([hub], i) => [hub, CLUSTER_COLORS[i % CLUSTER_COLORS.length]]))
  const color = new Map(
    ids.map((id, i) => {
      const hub = hubOf.get(id)
      return [id, hub ? hubColor.get(hub)! : STAR_COLORS[Math.floor(noise(i, id.length) * STAR_COLORS.length)]]
    })
  )
  return { color, hubs: new Map(ranked.filter(([, n]) => n > 3)), linked: new Set(hubOf.keys()) }
}

const sprites = new Map<string, HTMLCanvasElement>()
/** A soft round light, drawn once per colour */
export function glowSprite(color: string): HTMLCanvasElement {
  let sprite = sprites.get(color)
  if (!sprite) {
    sprite = document.createElement('canvas')
    sprite.width = sprite.height = 128
    const ctx = sprite.getContext('2d')!
    const light = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    light.addColorStop(0, color)
    light.addColorStop(0.18, `${color}aa`)
    light.addColorStop(0.45, `${color}33`)
    light.addColorStop(1, `${color}00`)
    ctx.fillStyle = light
    ctx.fillRect(0, 0, 128, 128)
    sprites.set(color, sprite)
  }
  return sprite
}
