import type { Force, SimulationLinkDatum, SimulationNodeDatum } from 'd3-force'

interface ScatterNode extends SimulationNodeDatum {
  id: string
  radius: number
}

/** Empty space between the linked notes and the nearest loose one */
const GAP = 32
/** The outline of the linked part is measured in this many directions */
const DIRECTIONS = 60
/** How far to each side a linked note counts towards the outline, in directions */
const REACH = 3

/** Turning by this angle per node spreads any number of them evenly */
export const GOLDEN_ANGLE = 2.39996

/** Applies a force to some of the nodes only, as if the others were not there */
export function onlyFor<N extends SimulationNodeDatum>(
  include: (node: N) => boolean,
  force: Force<N, undefined>
): Force<N, undefined> {
  const partial: Force<N, undefined> = (alpha) => force(alpha)
  partial.initialize = (nodes, random) => force.initialize?.(nodes.filter(include), random)
  return partial
}

/** Ids of the nodes that have a link to some other node */
export function linkedIds<N extends ScatterNode>(links: SimulationLinkDatum<N>[]): Set<string> {
  const ids = new Set<string>()
  for (const l of links) {
    const [s, t] = [l.source as N, l.target as N]
    if (s.id !== t.id) ids.add(s.id).add(t.id)
  }
  return ids
}

/** A number from 0 to 1 that is always the same for one note, so adding notes never reshuffles the rest */
function depthOf(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507)
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296
}

const directionOf = (x: number, y: number): number =>
  Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * DIRECTIONS) % DIRECTIONS

/**
 * Keeps linked notes centred and scatters the others loosely around them. The scatter follows the
 * outline of the linked part at uneven depths, so it does not read as a ring.
 */
export function forceScatter<N extends ScatterNode>(linked: Set<string>, strength = 0.3): Force<N, undefined> {
  let inner: N[] = []
  let outer: { node: N; depth: number }[] = []
  let width = 0
  let outline: number[] | null = null

  const measure = (): void => {
    let cx = 0
    let cy = 0
    for (const n of inner) {
      cx += (n.x ?? 0) / inner.length
      cy += (n.y ?? 0) / inner.length
    }
    const edge = new Array<number>(DIRECTIONS).fill(0)
    let farthest = 0
    for (const n of inner) {
      n.x = (n.x ?? 0) - cx * 0.05
      n.y = (n.y ?? 0) - cy * 0.05
      const distance = Math.hypot(n.x, n.y) + n.radius
      farthest = Math.max(farthest, distance)
      const direction = directionOf(n.x, n.y)
      for (let d = -REACH; d <= REACH; d++) {
        const i = (direction + d + DIRECTIONS) % DIRECTIONS
        edge[i] = Math.max(edge[i], distance)
      }
    }
    // Mostly the exact outline, rounded off a little, and eased so the scatter never jumps
    const next = edge.map((e) => Math.max(e, e * 0.75 + farthest * 0.25) + GAP)
    outline = outline ? outline.map((o, i) => o + (next[i] - o) * 0.15) : next
  }

  const force = (alpha: number): void => {
    // While a note is dragged the outline stays put, so the scatter does not follow it
    if (inner.length > 0 && (!outline || !inner.some((n) => n.fx != null))) measure()
    outer.forEach(({ node, depth }, i) => {
      const x = node.x ?? 0
      const y = node.y ?? 0
      const distance = Math.hypot(x, y)
      const angle = distance > 1 ? Math.atan2(y, x) : i * GOLDEN_ANGLE
      const target = outline ? outline[directionOf(x, y)] + depth ** 1.4 * width : Math.sqrt(depth) * width
      // Never fades out entirely, so no loose note gets stuck among the linked ones
      const push = (target - distance) * strength * Math.max(alpha, 0.15)
      node.vx = (node.vx ?? 0) + Math.cos(angle) * push
      node.vy = (node.vy ?? 0) + Math.sin(angle) * push
    })
  }

  force.initialize = (nodes: N[]): void => {
    inner = nodes.filter((n) => linked.has(n.id))
    outer = nodes.filter((n) => !linked.has(n.id)).map((node) => ({ node, depth: depthOf(node.id) }))
    outline = null
    // With nothing linked, the scatter is a plain disc and needs room for every note
    width =
      inner.length > 0
        ? 60 + 11.5 * Math.sqrt(outer.length)
        : 1.2 * Math.sqrt(outer.reduce((sum, { node }) => sum + (2 * (node.radius + 10)) ** 2, 0) / Math.PI)
  }
  return force
}
