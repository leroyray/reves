import { useEffect, useMemo, useRef, useState } from 'react'
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum
} from 'd3-force'
import {
  Filter,
  Maximize2,
  Palette,
  RotateCcw,
  Search,
  Sliders
} from 'lucide-react'
import type { GraphData, GraphNode, GraphNodeSize, GraphStyle } from '@shared/types'
import { isMarkdownPath, NO_TAGS } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { findLeafPane } from '@/utils/layoutTree'
import { clusterNodes, GLYPH_FONT, glowSprite, useAccent, useCyber, wantsStillness } from '@/theme/cyber'
import { createAsciiPainter, holeRadius } from '@/modules/graph/ascii'
import { glitter } from '@/modules/graph/glitter'
import { NodeCard, type Reach } from '@/modules/graph/NodeCard'
import { forceScatter, GOLDEN_ANGLE, linkedIds, onlyFor } from '@/utils/scatterForce'

interface SimNode extends SimulationNodeDatum, GraphNode {
  radius: number
}
interface SimLink extends SimulationLinkDatum<SimNode> {
  source: string | SimNode
  target: string | SimNode
}

const DEFAULT_PHYSICS = { repel: 260, distance: 60, gravity: 0.09 }

const STYLES: Array<{ id: Exclude<GraphStyle, 'auto'>; label: string; title: string }> = [
  { id: 'simple', label: 'Simple', title: 'Plain dots and lines' },
  { id: 'space', label: 'Space', title: 'Glowing notes in the dark' },
  { id: 'ascii', label: 'ASCII', title: 'Drawn in characters, with black holes' }
]
const NODE_SIZES: Array<{ id: GraphNodeSize; label: string; title: string }> = [
  { id: 'file', label: 'File size', title: 'Bigger files get bigger nodes' },
  { id: 'links', label: 'Links', title: 'Notes with more links get bigger nodes' },
  { id: 'uniform', label: 'Uniform', title: 'Every node is the same size' }
]

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string
  options: Array<{ id: T; label: string; title: string }>
  value: T
  onChange: (id: T) => void
}): JSX.Element {
  return (
    <div role="group" aria-label={label}>
      <div className="text-2xs text-fg-muted mb-1">{label}</div>
      <div className="flex rounded-md border border-border-default bg-bg-input p-0.5 text-2xs">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            title={o.title}
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
            className={`flex-1 py-1 rounded transition-colors ${value === o.id ? 'bg-accent text-accent-fg font-medium' : 'text-fg-secondary hover:text-fg-primary'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Logarithmic, so one huge PDF or one very popular note does not dwarf every other. */
function nodeRadius(node: GraphNode, by: GraphNodeSize): number {
  if (by === 'uniform') return 7
  if (by === 'links') return Math.min(22, 4 + 2.2 * Math.log2(1 + node.degree))
  if (!node.resolved) return 4
  return Math.min(22, 4 + 1.9 * Math.log2(1 + node.size / 1024))
}

/** The graph opens with notes only. Other files are one choice away. */
const NOTES_ONLY = '.md'
/** Links to pictures and other files that are missing. The rest are notes yet to be written. */
const isMissingFile = (n: GraphNode): boolean => !n.resolved && /\.(?!md$)[a-z0-9]{2,5}$/i.test(n.label)

/** `amount` of the second colour in the first, both as #rrggbb */
function mixHex(first: string, second: string, amount: number): string {
  const part = (hex: string, at: number): number => parseInt(hex.slice(at, at + 2), 16)
  return `#${[1, 3, 5].map((at) => Math.round(part(first, at) * (1 - amount) + part(second, at) * amount).toString(16).padStart(2, '0')).join('')}`
}

/** 0 at `from`, 1 at `to`, easing in between */
function ramp(value: number, from: number, to: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** Nodes fade in as they grow on screen. The faintest stay just visible, so the graph keeps its shape. */
const nodeFade = (radiusOnScreen: number): number => 0.2 + 0.8 * ramp(radiusOnScreen, 1, 3.6)

/** The name of the note under the pointer fades in over this zoom range */
const nameFade = (zoom: number): number => ramp(zoom, 0.75, 1.1)

/** `compact` is the dashboard widget: only Markdown notes, no controls, and scrolling only zooms once the graph is clicked. */
export function GraphView({ compact = false }: { compact?: boolean }): JSX.Element {
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)
  const indexRevision = useAppStore((s) => s.indexRevision)
  const layout = useAppStore((s) => s.metadata.layout)
  const activePaneId = useAppStore((s) => s.metadata.activePaneId)
  const accentColor = useAccent()
  const cyber = useCyber()
  const theme = useAppStore((s) => s.config.settings.theme)
  const chosenStyle = useAppStore((s) => s.config.settings.graphStyle)
  // Until a style is chosen, the graph follows the theme
  const style = chosenStyle !== 'auto' ? chosenStyle : cyber ? 'space' : 'simple'
  const nodeSize = useAppStore((s) => s.config.settings.graphNodeSize)
  const glitters = useAppStore((s) => s.config.settings.graphGlitter)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const openModule = useAppStore((s) => s.openModule)
  const openOrCreateNoteByLink = useAppStore((s) => s.openOrCreateNoteByLink)

  const [graphData, setGraphData] = useState<GraphData>({
    nodes: [],
    edges: [],
    folders: [],
    tags: [],
    extensions: []
  })

  // View & Filter state
  const [graphMode, setGraphMode] = useState<'global' | 'local'>('global')
  const [localDepth, setLocalDepth] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTag, setSelectedTag] = useState('')
  const [selectedFolder, setSelectedFolder] = useState('')
  const [selectedExt, setSelectedExt] = useState(compact ? '' : NOTES_ONLY)
  const [showUnresolved, setShowUnresolved] = useState(true)
  const [showControls, setShowControls] = useState(!compact)

  // Physics sliders
  const [repelForce, setRepelForce] = useState(DEFAULT_PHYSICS.repel)
  const [linkDistance, setLinkDistance] = useState(DEFAULT_PHYSICS.distance)
  const [centerStrength, setCenterStrength] = useState(DEFAULT_PHYSICS.gravity)

  // Interactive selection
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  /** Stays when the preview is closed, or the local graph would jump to another note */
  const [localCenter, setLocalCenter] = useState<string | null>(null)
  const [reach, setReach] = useState<Reach>(1)
  const selectedRef = useRef<{ id: string; reach: Reach } | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const glideRef = useRef(0)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  /** Lies over the graph, so glitter does not redraw everything below it */
  const glitterRef = useRef<HTMLCanvasElement>(null)
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null)
  const nodesRef = useRef<SimNode[]>([])
  const linksRef = useRef<SimLink[]>([])
  /** Colours by cluster, for the Space and ASCII styles */
  const clustersRef = useRef<ReturnType<typeof clusterNodes> | null>(null)
  const hoveredRef = useRef<string | null>(null)
  const requestDrawRef = useRef<() => void>(() => {})
  const userMovedViewRef = useRef(false)
  const wheelZoomsRef = useRef(!compact)
  const transformRef = useRef({ x: 0, y: 0, k: 1 })
  const dragStateRef = useRef<{
    type: 'pan' | 'node' | null
    node?: SimNode
    startX: number
    startY: number
    moved: boolean
  }>({ type: null, startX: 0, startY: 0, moved: false })

  // Determine active note for local graph mode
  const activeNotePath = useMemo(() => {
    const pane = findLeafPane(layout, activePaneId)
    const activeTab = pane?.tabs.find((t) => t.id === pane.activeTabId)
    if (activeTab?.kind === 'file' && activeTab.filePath) return activeTab.filePath
    return localCenter ?? graphData.nodes.find((n) => n.resolved)?.path ?? null
  }, [layout, activePaneId, localCenter, graphData.nodes])

  useEffect(() => {
    if (!activeWorkspace) return
    window.reves.index.getGraph().then((res) => {
      if (!res.ok || !res.data) return
      const next = res.data
      // Every autosave re-indexes. Keep the old object when nothing visible changed, so the graph stays still.
      setGraphData((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    })
  }, [activeWorkspace, indexRevision])

  // Filtered nodes & edges
  const filteredGraph = useMemo(() => {
    let nodes = graphData.nodes.filter((n) => {
      if (compact && (!n.resolved || !isMarkdownPath(n.id))) return false
      if (!showUnresolved && !n.resolved) return false
      if (selectedTag === NO_TAGS) {
        // Only notes can have tags, so attachments and missing notes do not count as untagged
        if (!n.resolved || !isMarkdownPath(n.id) || n.tags.length > 0) return false
      } else if (selectedTag && !n.tags.includes(selectedTag)) return false
      if (selectedFolder && n.folder !== selectedFolder) return false
      // Notes yet to be written have their own switch, and a local graph always keeps its middle
      const kept =
        (selectedExt === NOTES_ONLY && !n.resolved && !isMissingFile(n)) || (graphMode === 'local' && n.path !== undefined && n.path === activeNotePath)
      if (selectedExt && n.extension !== selectedExt && !kept) return false
      return true
    })

    const allowedIds = new Set(nodes.map((n) => n.id.toLowerCase()))
    let edges = graphData.edges.filter(
      (e) => allowedIds.has(e.source.toLowerCase()) && allowedIds.has(e.target.toLowerCase())
    )

    if (compact || selectedExt) {
      // Links to hidden files must not count, or notes full of pictures would be spaced like hubs
      const degrees = new Map<string, number>()
      for (const e of edges) {
        for (const id of [e.source.toLowerCase(), e.target.toLowerCase()]) degrees.set(id, (degrees.get(id) ?? 0) + 1)
      }
      nodes = nodes.map((n) => ({ ...n, degree: degrees.get(n.id.toLowerCase()) ?? 0 }))
    }

    // Local graph BFS neighborhood
    if (graphMode === 'local' && activeNotePath) {
      const visited = new Set<string>([activeNotePath.toLowerCase()])
      let frontier = [activeNotePath.toLowerCase()]
      for (let d = 0; d < localDepth; d++) {
        const next: string[] = []
        for (const e of edges) {
          const s = e.source.toLowerCase()
          const t = e.target.toLowerCase()
          if (frontier.includes(s) && !visited.has(t)) {
            visited.add(t)
            next.push(t)
          }
          if (frontier.includes(t) && !visited.has(s)) {
            visited.add(s)
            next.push(s)
          }
        }
        frontier = next
      }
      nodes = nodes.filter((n) => visited.has(n.id.toLowerCase()))
      const localSet = new Set(nodes.map((n) => n.id.toLowerCase()))
      edges = edges.filter(
        (e) => localSet.has(e.source.toLowerCase()) && localSet.has(e.target.toLowerCase())
      )
    }

    return { nodes, edges }
  }, [graphData, compact, showUnresolved, selectedTag, selectedFolder, selectedExt, graphMode, activeNotePath, localDepth])

  // Layout. Hovering, searching and theming only redraw; they never disturb the simulation.
  useEffect(() => {
    const previous = new Map(nodesRef.current.map((n) => [n.id, n]))
    let added = 0
    const simNodes: SimNode[] = filteredGraph.nodes.map((n) => {
      const old = previous.get(n.id)
      if (!old) added++
      return { ...n, radius: nodeRadius(n, nodeSize), x: old?.x, y: old?.y }
    })
    const byId = new Map(simNodes.map((n) => [n.id.toLowerCase(), n]))
    const simLinks: SimLink[] = filteredGraph.edges.flatMap((e) => {
      const source = byId.get(e.source.toLowerCase())
      const target = byId.get(e.target.toLowerCase())
      return source && target ? [{ source, target }] : []
    })
    // New nodes start on an even spiral: linked ones in the middle, the rest around them
    const linked = linkedIds(simLinks)
    const isLinked = (n: SimNode): boolean => linked.has(n.id)
    ;[...simNodes.filter(isLinked), ...simNodes.filter((n) => !isLinked(n))].forEach((n, i) => {
      n.x ??= Math.cos(i * GOLDEN_ANGLE) * 30 * Math.sqrt(i + 1)
      n.y ??= Math.sin(i * GOLDEN_ANGLE) * 30 * Math.sqrt(i + 1)
    })
    nodesRef.current = simNodes
    linksRef.current = simLinks
    clustersRef.current = null

    const sim = forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        // Measured edge to edge, with extra room around hubs so their neighbours fan out
        forceLink<SimNode, SimLink>(simLinks).distance((l) => {
          const s = l.source as SimNode
          const t = l.target as SimNode
          return linkDistance + s.radius + t.radius + 8 * Math.sqrt(Math.max(s.degree, t.degree))
        })
      )
      .force(
        'charge',
        onlyFor(
          isLinked,
          forceManyBody<SimNode>()
            .strength((n) => -repelForce * (0.6 + n.radius / 14))
            .distanceMax(900)
        )
      )
      // Loose notes only keep clear of each other. Linked ones would blow them far out.
      .force(
        'looseCharge',
        onlyFor((n) => !isLinked(n), forceManyBody<SimNode>().strength(-repelForce * 0.1).distanceMax(160))
      )
      .force('x', forceX<SimNode>(0).strength((n) => (isLinked(n) ? centerStrength : 0)))
      .force('y', forceY<SimNode>(0).strength((n) => (isLinked(n) ? centerStrength : 0)))
      .force('scatter', forceScatter<SimNode>(linked))
      .force('collide', forceCollide<SimNode>((n) => n.radius + (isLinked(n) ? 7 : 9)))
      .velocityDecay(0.5)
      .alphaDecay(0.035)
      .stop()

    if (added > simNodes.length / 2) {
      // First layout: settle most of it before showing anything, within a time budget
      const deadline = performance.now() + 250
      while (sim.alpha() > 0.05 && performance.now() < deadline) sim.tick()
      if (!userMovedViewRef.current) fitView()
    } else {
      sim.alpha(0.25)
    }
    sim.on('tick', () => requestDrawRef.current())
    sim.on('end', () => {
      if (!userMovedViewRef.current) fitView()
    })
    sim.restart()
    simRef.current = sim
    return () => {
      sim.stop()
    }
  }, [filteredGraph, nodeSize, repelForce, linkDistance, centerStrength])

  // Drawing, on demand
  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const ascii = style === 'ascii' ? createAsciiPainter() : null
    const shining = glitters && style !== 'simple' && !wantsStillness()
    let isDimmed: (n: SimNode) => boolean = () => false

    const drawGlitter = (): void => {
      const over = glitterRef.current
      const shine = over?.getContext('2d')
      const clusters = clustersRef.current
      if (!over || !shine || !clusters) return
      if (over.width !== canvas.width || over.height !== canvas.height) {
        over.width = canvas.width
        over.height = canvas.height
      }
      const dpr = window.devicePixelRatio || 1
      const width = canvas.width / dpr
      const height = canvas.height / dpr
      const { x: tx, y: ty, k } = transformRef.current
      const time = performance.now() / 1000
      shine.setTransform(dpr, 0, 0, dpr, 0, 0)
      shine.clearRect(0, 0, width, height)
      shine.globalCompositeOperation = 'lighter'
      nodesRef.current.forEach((n, i) => {
        const amount = glitter(i, time)
        if (amount < 0.02 || isDimmed(n)) return
        const x = width / 2 + tx + n.x! * k
        const y = height / 2 + ty + n.y! * k
        const size = Math.max(n.radius * k * 4.6, 10) * (0.7 + 0.3 * amount)
        if (x < -size || y < -size || x > width + size || y > height + size) return
        shine.globalAlpha = 0.75 * amount
        shine.drawImage(glowSprite(clusters.color.get(n.id)!), x - size, y - size, size * 2, size * 2)
        shine.globalAlpha = 0.85 * amount
        shine.drawImage(glowSprite('#fff6ee'), x - size * 0.45, y - size * 0.45, size * 0.9, size * 0.9)
      })
    }

    const draw = (): void => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      const w = Math.floor(rect.width * dpr)
      const h = Math.floor(rect.height * dpr)
      if (w === 0 || h === 0) return
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, rect.width, rect.height)
      if ((style !== 'simple' || cyber) && !clustersRef.current) {
        clustersRef.current = clusterNodes(
          nodesRef.current.map((n) => n.id),
          linksRef.current.map((l) => [(l.source as SimNode).id, (l.target as SimNode).id])
        )
      }
      const clusters = style === 'simple' ? null : clustersRef.current
      const simpleGroups = style === 'simple' && cyber ? clustersRef.current : null
      const { x: tx, y: ty, k } = transformRef.current
      const centerX = rect.width / 2 + tx
      const centerY = rect.height / 2 + ty

      const css = getComputedStyle(document.documentElement)
      const color = (name: string): string => css.getPropertyValue(name).trim()
      const nodeColor = color('--fg-muted')
      // Space and ASCII are dark in every theme
      const textColor = clusters ? '#ece6f7' : color('--fg-primary')
      const needle = searchQuery.trim().toLowerCase()
      const hovered = hoveredRef.current
      const selected = selectedRef.current
      // The note under the pointer wins over the one whose window is open
      const focus = hovered ?? (selected && selected.reach > 0 ? selected.id : null)
      const steps = focus !== null && focus === selected?.id ? Math.max(1, selected.reach) : 1

      const related = new Set<string>()
      if (focus) {
        related.add(focus)
        for (let step = 0; step < steps; step++) {
          const from = new Set(related)
          for (const l of linksRef.current) {
            const s = (l.source as SimNode).id
            const t = (l.target as SimNode).id
            if (from.has(s)) related.add(t)
            if (from.has(t)) related.add(s)
          }
        }
      }
      const isLit = (s: string, t: string): boolean =>
        focus !== null && (s === focus || t === focus || (steps > 1 && related.has(s) && related.has(t)))

      const page = color('--bg-surface')
      const highlight = color('--fg-primary')
      /** Simple style: the accent, stronger on bigger nodes. Cyberpunk colours each group of notes instead. */
      const simpleColour = (n: SimNode): string => {
        const group = simpleGroups?.color.get(n.id)
        if (group) return group
        const strength = nodeSize === 'uniform' ? 0.8 : 0.4 + 0.6 * Math.sqrt(Math.min(1, Math.max(0, (n.radius - 4) / 14)))
        return `color-mix(in srgb, ${accentColor} ${Math.round(strength * 100)}%, ${page})`
      }

      const look = (n: SimNode): { opacity: number; marked: boolean; dimmed: boolean } => {
        const isMatch = needle !== '' && n.label.toLowerCase().includes(needle)
        const dimmed = (needle !== '' && !isMatch) || (focus !== null && !related.has(n.id))
        // What you point at or search for is always fully visible
        const focused = isMatch || (focus !== null && related.has(n.id))
        const opacity = (dimmed ? 0.18 : n.resolved ? 1 : 0.5) * (focused && !dimmed ? 1 : nodeFade(n.radius * k))
        return { opacity, marked: n.id === hovered || n.id === selected?.id || isMatch, dimmed }
      }

      isDimmed = (n) => look(n).dimmed

      if (ascii && clusters) {
        const now = performance.now() / 1000
        // Cyberpunk colours each group of notes. Default has the accent, greyer for notes without links.
        const looseColour = mixHex(accentColor, '#b4b4c0', 0.6)
        const asciiColour = (id: string): string =>
          cyber ? clusters.color.get(id)! : clusters.linked.has(id) ? accentColor : looseColour
        const lightest = mixHex(accentColor, '#ffffff', 0.65)
        const onScreen = (n: SimNode): { x: number; y: number } => ({ x: centerX + n.x! * k, y: centerY + n.y! * k })
        ascii(ctx, {
          width: rect.width,
          height: rect.height,
          dpr,
          backdrop: cyber ? '#a99bc9' : mixHex(accentColor, '#8f8f9c', 0.6),
          time: now,
          links: linksRef.current.map((l) => {
            const s = l.source as SimNode
            const t = l.target as SimNode
            const lit = isLit(s.id, t.id)
            const a = onScreen(s)
            const b = onScreen(t)
            return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, light: lit ? 0.45 : focus ? 0.04 : 0.09, colour: lit ? lightest : asciiColour(s.degree < t.degree ? s.id : t.id), marked: lit }
          }),
          nodes: nodesRef.current.map((n, i) => {
            const { opacity, marked, dimmed } = look(n)
            const shine = shining && !dimmed ? glitter(i, now) : 0
            const hole = holeRadius(clusters.hubs.get(n.id) ?? 0) * k
            return {
              ...onScreen(n),
              radius: n.radius * k * (1 + 0.35 * shine),
              light: marked ? 1 : Math.min(1, 0.1 + 0.8 * opacity + 0.6 * shine),
              colour: marked ? lightest : asciiColour(n.id),
              // Too few characters to look like anything when seen from far away
              hole: hole > 9 ? hole : 0
            }
          })
        })
      }
      if (style === 'space') {
        ctx.fillStyle = '#07050d'
        ctx.fillRect(0, 0, rect.width, rect.height)
      }
      ctx.translate(centerX, centerY)
      ctx.scale(k, k)

      if (!ascii) {
        const glow = (n: SimNode, size: number, colour: string): void =>
          ctx.drawImage(glowSprite(colour), n.x! - size, n.y! - size, size * 2, size * 2)
        if (clusters) {
          // A haze around every hub, wider the more notes it gathers
          ctx.globalCompositeOperation = 'lighter'
          for (const n of nodesRef.current) {
            const members = clusters.hubs.get(n.id)
            if (!members) continue
            ctx.globalAlpha = focus ? 0.1 : 0.3
            glow(n, Math.min(420, 70 + 26 * Math.sqrt(members) + n.radius * 3), clusters.color.get(n.id)!)
          }
          ctx.globalCompositeOperation = 'source-over'
        }

        for (const l of linksRef.current) {
          const s = l.source as SimNode
          const t = l.target as SimNode
          const lit = isLit(s.id, t.id)
          ctx.beginPath()
          ctx.moveTo(s.x!, s.y!)
          ctx.lineTo(t.x!, t.y!)
          ctx.strokeStyle = lit ? accentColor : (clusters?.color.get(s.degree < t.degree ? s.id : t.id) ?? nodeColor)
          // A link is only as visible as the fainter of the notes it joins
          const linkFade = nodeFade(Math.min(s.radius, t.radius) * k)
          ctx.globalAlpha = lit ? 0.9 : (focus ? 0.1 : 0.28) * (0.4 + 0.6 * linkFade)
          ctx.lineWidth = (lit ? 1.6 : 1) / Math.max(0.5, k)
          ctx.stroke()
        }

        for (const n of nodesRef.current) {
          const { opacity, marked, dimmed } = look(n)
          const colour = clusters?.color.get(n.id)
          if (colour) {
            // Light reaches past the dot, and never gets so small on screen that a star disappears
            ctx.globalCompositeOperation = 'lighter'
            ctx.globalAlpha = Math.min(1, opacity + (dimmed ? 0 : 0.35)) * 0.85
            glow(n, Math.max(n.radius * 3.4, 7 / k), marked ? accentColor : colour)
            ctx.globalCompositeOperation = 'source-over'
          }
          ctx.globalAlpha = opacity
          ctx.beginPath()
          ctx.arc(n.x!, n.y!, n.radius * (colour ? 0.62 : 1), 0, Math.PI * 2)
          ctx.fillStyle = colour ? (marked ? '#fff' : `color-mix(in srgb, ${colour} 45%, #fff6ee)`) : marked ? highlight : simpleColour(n)
          ctx.fill()
        }
      }

      // Only the note under the pointer is named, and only when zoomed in close
      const nameOpacity = nameFade(k)
      const n = nameOpacity > 0 && hovered ? nodesRef.current.find((o) => o.id === hovered) : undefined
      if (n) {
        ctx.globalAlpha = nameOpacity
        const size = Math.max(11 / k, Math.min(12, 12 / Math.sqrt(k)))
        ctx.font = `${size}px ${ascii ? GLYPH_FONT : 'Inter, Segoe UI, sans-serif'}`
        ctx.fillStyle = textColor
        ctx.textAlign = 'center'
        const below = n.y! + n.radius + size * 1.15
        if (clusters) {
          // A dark edge keeps names readable on top of the light
          ctx.strokeStyle = 'rgba(7, 5, 13, 0.8)'
          ctx.lineWidth = size / 4
          ctx.lineJoin = 'round'
          ctx.strokeText(n.label, n.x!, below)
        }
        ctx.fillText(n.label, n.x!, below)
      }
      ctx.globalAlpha = 1
      if (shining && !ascii) drawGlitter()

      // The preview window stays beside its note
      const card = cardRef.current
      const picked = selected && nodesRef.current.find((n) => n.id === selected.id)
      if (card) {
        card.style.visibility = picked ? '' : 'hidden'
        if (picked) {
          const x = centerX + picked.x! * k
          const y = centerY + picked.y! * k
          const gap = picked.radius * k + 14
          const right = rect.width - 12 - (canvas.parentElement!.querySelector<HTMLElement>('.graph-controls')?.offsetWidth ?? 0)
          const left = x + gap + card.offsetWidth <= right ? x + gap : x - gap - card.offsetWidth
          const inside = (at: number, room: number): number => Math.round(Math.max(10, Math.min(room - 10, at)))
          card.style.transform = `translate(${inside(left, rect.width - card.offsetWidth)}px, ${inside(y - 40, rect.height - card.offsetHeight)}px)`
        }
      }
    }

    let frame = 0
    const requestDraw = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        draw()
      })
    }
    requestDrawRef.current = requestDraw
    requestDraw()
    // The discs turn slowly and notes glitter, only while you are looking at them
    const isWatched = (): boolean => {
      const { top, bottom } = canvas.getBoundingClientRect()
      return document.hasFocus() && bottom > 0 && top < window.innerHeight
    }
    const turning =
      ascii && !wantsStillness() && (!compact || shining)
        ? setInterval(() => isWatched() && requestDraw(), 100)
        : shining
          ? setInterval(() => isWatched() && requestAnimationFrame(drawGlitter), 50)
          : undefined

    const resize = new ResizeObserver(requestDraw)
    resize.observe(canvas)

    // Attached by hand because React's wheel listeners cannot call preventDefault
    const onWheel = (e: WheelEvent): void => {
      if (!wheelZoomsRef.current && !e.ctrlKey) return
      e.preventDefault()
      userMovedViewRef.current = true
      const rect = canvas.getBoundingClientRect()
      const { x, y, k } = transformRef.current
      const nextK = Math.max(0.08, Math.min(5, k * Math.exp(-e.deltaY * 0.0012)))
      // Zoom towards the pointer
      const px = e.clientX - rect.left - rect.width / 2
      const py = e.clientY - rect.top - rect.height / 2
      transformRef.current = {
        k: nextK,
        x: px - ((px - x) * nextK) / k,
        y: py - ((py - y) * nextK) / k
      }
      requestDraw()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(turning)
      resize.disconnect()
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [accentColor, theme, cyber, style, nodeSize, glitters, compact, searchQuery])

  useEffect(() => {
    selectedRef.current = selectedNode && { id: selectedNode.id, reach }
    requestDrawRef.current()
    // The window changes height as its preview loads
    const card = cardRef.current
    if (!card) return
    const resize = new ResizeObserver(() => requestDrawRef.current())
    resize.observe(card)
    return () => resize.disconnect()
  }, [selectedNode, reach, showControls])

  useEffect(() => {
    if (!selectedNode) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setSelectedNode(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedNode])

  useEffect(() => () => cancelAnimationFrame(glideRef.current), [])

  const openNode = (node: GraphNode): void => {
    if (node.path) openFileTab(node.path)
    else openOrCreateNoteByLink(node.label)
  }

  /** Glides to a note and close enough to read the names around it */
  const focusOn = (id: string): void => {
    cancelAnimationFrame(glideRef.current)
    userMovedViewRef.current = true
    const from = { ...transformRef.current }
    const start = performance.now()
    const length = wantsStillness() ? 1 : 450
    const step = (now: number): void => {
      const node = nodesRef.current.find((n) => n.id === id)
      if (!node) return
      const t = Math.max(0, Math.min(1, (now - start) / length))
      const eased = 1 - (1 - t) ** 3
      const k = from.k + (Math.max(1.15, from.k) - from.k) * eased
      transformRef.current = { k, x: from.x + (-node.x! * k - from.x) * eased, y: from.y + (-node.y! * k - from.y) * eased }
      requestDrawRef.current()
      if (t < 1) glideRef.current = requestAnimationFrame(step)
    }
    glideRef.current = requestAnimationFrame(step)
  }

  const setHovered = (id: string | null): void => {
    if (hoveredRef.current === id) return
    hoveredRef.current = id
    if (canvasRef.current) canvasRef.current.style.cursor = id ? 'pointer' : ''
    requestDrawRef.current()
  }

  function fitView(): void {
    const canvas = canvasRef.current
    const nodes = nodesRef.current
    if (!canvas || nodes.length === 0) return
    const rect = canvas.getBoundingClientRect()
    const xs = nodes.map((n) => n.x ?? 0)
    const ys = nodes.map((n) => n.y ?? 0)
    const [minX, maxX] = [Math.min(...xs) - 40, Math.max(...xs) + 40]
    const [minY, maxY] = [Math.min(...ys) - 40, Math.max(...ys) + 40]
    const k = Math.max(0.08, Math.min(1.4, rect.width / (maxX - minX), rect.height / (maxY - minY)))
    transformRef.current = { k, x: (-(minX + maxX) / 2) * k, y: (-(minY + maxY) / 2) * k }
    requestDrawRef.current()
  }

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const { x: tx, y: ty, k } = transformRef.current
    return {
      x: (clientX - rect.left - rect.width / 2 - tx) / k,
      y: (clientY - rect.top - rect.height / 2 - ty) / k
    }
  }

  const findNodeAt = (wx: number, wy: number): SimNode | undefined => {
    const hitRadius = 4 / transformRef.current.k
    return nodesRef.current.find((n) => {
      if (n.x === undefined || n.y === undefined) return false
      const hole = style === 'ascii' ? holeRadius(clustersRef.current?.hubs.get(n.id) ?? 0) : 0
      const r = Math.max(n.radius, hole) + hitRadius
      const dx = n.x - wx
      const dy = n.y - wy
      return dx * dx + dy * dy <= r * r
    })
  }

  const endDrag = (): void => {
    const { node, moved } = dragStateRef.current
    if (node) {
      node.fx = null
      node.fy = null
      simRef.current?.alphaTarget(0)
      // Enough energy for everything to find its way back to the centre
      if (moved) simRef.current?.alpha(0.5).restart()
    }
    dragStateRef.current = { type: null, startX: 0, startY: 0, moved: false }
  }

  const resetView = (): void => {
    userMovedViewRef.current = false
    fitView()
  }

  return (
    <div className={`h-full w-full relative overflow-hidden ${compact ? '' : 'bg-bg-surface'}`}>
      {/* Canvas */}
      <canvas
        ref={canvasRef}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => {
          wheelZoomsRef.current = true
          cancelAnimationFrame(glideRef.current)
          const w = screenToWorld(e.clientX, e.clientY)
          const hit = findNodeAt(w.x, w.y)
          if (hit) {
            dragStateRef.current = {
              type: 'node',
              node: hit,
              startX: e.clientX,
              startY: e.clientY,
              moved: false
            }
            hit.fx = hit.x
            hit.fy = hit.y
          } else {
            dragStateRef.current = {
              type: 'pan',
              startX: e.clientX,
              startY: e.clientY,
              moved: false
            }
          }
        }}
        onMouseMove={(e) => {
          const drag = dragStateRef.current
          if (drag.type === 'node' && drag.node) {
            if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 3) {
              if (!drag.moved) simRef.current?.alphaTarget(0.12).restart()
              drag.moved = true
            }
            if (!drag.moved) return
            userMovedViewRef.current = true
            const w = screenToWorld(e.clientX, e.clientY)
            drag.node.fx = w.x
            drag.node.fy = w.y
          } else if (drag.type === 'pan') {
            const dx = e.clientX - drag.startX
            const dy = e.clientY - drag.startY
            if (Math.hypot(dx, dy) > 3) drag.moved = true
            drag.startX = e.clientX
            drag.startY = e.clientY
            transformRef.current = {
              ...transformRef.current,
              x: transformRef.current.x + dx,
              y: transformRef.current.y + dy
            }
            userMovedViewRef.current = true
            requestDrawRef.current()
          } else {
            const w = screenToWorld(e.clientX, e.clientY)
            const hit = findNodeAt(w.x, w.y)
            setHovered(hit?.id ?? null)
          }
        }}
        onMouseUp={() => {
          const { type, node, moved } = dragStateRef.current
          if (type && !moved) {
            setSelectedNode(node ?? null)
            if (node?.path) setLocalCenter(node.path)
          }
          endDrag()
        }}
        onMouseLeave={() => {
          wheelZoomsRef.current = !compact
          endDrag()
          setHovered(null)
        }}
        onDoubleClick={(e) => {
          const w = screenToWorld(e.clientX, e.clientY)
          const hit = findNodeAt(w.x, w.y)
          if (hit) openNode(hit)
        }}
      />

      {glitters && style === 'space' && <canvas ref={glitterRef} aria-hidden="true" className="graph-glitter absolute inset-0 w-full h-full pointer-events-none" />}

      {compact && (
        <button
          type="button"
          onClick={() => openModule('graph')}
          title="Open Graph View"
          aria-label="Open Graph View"
          className="absolute bottom-2 right-2 p-1.5 rounded-md bg-bg-elevated border border-border-default text-fg-secondary hover:text-fg-primary"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Top Left Stats & Mode Pill */}
      <div className={compact ? 'hidden' : 'absolute top-3 left-3 flex items-center gap-2'}>
        <div className="flex rounded-md bg-bg-elevated border border-border-default p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setGraphMode('global')}
            className={`px-2.5 py-1 rounded transition-colors ${
              graphMode === 'global'
                ? 'bg-accent text-accent-fg font-medium'
                : 'text-fg-secondary hover:text-fg-primary'
            }`}
          >
            Global
          </button>
          <button
            type="button"
            onClick={() => setGraphMode('local')}
            className={`px-2.5 py-1 rounded transition-colors ${
              graphMode === 'local'
                ? 'bg-accent text-accent-fg font-medium'
                : 'text-fg-secondary hover:text-fg-primary'
            }`}
          >
            Local
          </button>
        </div>

        <div className="px-2.5 py-1 rounded-md bg-bg-elevated border border-border-subtle text-2xs text-fg-muted">
          {filteredGraph.nodes.length} nodes · {filteredGraph.edges.length} links
        </div>

        <button
          type="button"
          onClick={resetView}
          title="Fit Graph to View"
          className="p-1.5 rounded-md bg-bg-elevated border border-border-default text-fg-secondary hover:text-fg-primary"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShowControls((s) => !s)}
          title="Toggle Graph Controls"
          className={`p-1.5 rounded-md border transition-colors ${
            showControls
              ? 'bg-accent-soft border-accent/40 text-accent'
              : 'bg-bg-elevated border-border-default text-fg-secondary hover:text-fg-primary'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
        </button>
      </div>

      {selectedNode && (
        <NodeCard
          key={selectedNode.id}
          ref={cardRef}
          node={selectedNode}
          graph={graphData}
          colour={(cyber || style === 'space' ? clustersRef.current?.color.get(selectedNode.id) : null) ?? accentColor}
          reach={reach}
          small={compact}
          onReach={setReach}
          onOpen={() => openNode(selectedNode)}
          onFocus={() => focusOn(selectedNode.id)}
          onClose={() => setSelectedNode(null)}
        />
      )}

      {/* Right Control Panel */}
      {showControls && (
        <aside className="graph-controls absolute top-3 right-3 w-64 max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-lg bg-bg-elevated border border-border-default shadow-xl p-3.5 space-y-4 text-xs">
          {/* Search */}
          <div>
            <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-fg-subtle mb-1.5">
              <Search className="w-3 h-3" />
              <span>Highlight</span>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search node..."
              className="w-full px-2.5 py-1.5 rounded bg-bg-input border border-border-default focus:border-accent focus:outline-none text-xs text-fg-primary"
            />
          </div>

          {/* Look */}
          <div className="space-y-2 border-t border-border-subtle pt-3">
            <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <Palette className="w-3 h-3" />
              <span>Look</span>
            </div>
            <Choice label="Graph style" options={STYLES} value={style} onChange={(graphStyle) => updateSettings({ graphStyle })} />
            <Choice label="Node size" options={NODE_SIZES} value={nodeSize} onChange={(graphNodeSize) => updateSettings({ graphNodeSize })} />
            {style !== 'simple' && (
              <label className="flex items-center gap-2 text-2xs text-fg-secondary cursor-pointer" title="Random notes shine for a moment">
                <input
                  type="checkbox"
                  checked={glitters}
                  onChange={(e) => updateSettings({ graphGlitter: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                <span>Glitter</span>
              </label>
            )}
          </div>

          {/* Filters */}
          <div className="space-y-2 border-t border-border-subtle pt-3">
            <div className="flex items-center justify-between text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <span className="flex items-center gap-1.5">
                <Filter className="w-3 h-3" />
                <span>Filters</span>
              </span>
              {(selectedTag || selectedFolder || selectedExt !== NOTES_ONLY || !showUnresolved) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTag('')
                    setSelectedFolder('')
                    setSelectedExt(NOTES_ONLY)
                    setShowUnresolved(true)
                  }}
                  className="text-accent hover:underline font-normal normal-case"
                >
                  Clear
                </button>
              )}
            </div>

            {graphMode === 'local' && (
              <label className="block">
                <span className="text-2xs text-fg-muted">Local Depth ({localDepth})</span>
                <input
                  type="range"
                  min={1}
                  max={3}
                  value={localDepth}
                  onChange={(e) => setLocalDepth(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            )}

            <select
              value={selectedFolder}
              onChange={(e) => setSelectedFolder(e.target.value)}
              className="w-full px-2 py-1 rounded bg-bg-input border border-border-default text-xs text-fg-primary"
            >
              <option value="">All Folders</option>
              {graphData.folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>

            <select
              value={selectedTag}
              onChange={(e) => setSelectedTag(e.target.value)}
              className="w-full px-2 py-1 rounded bg-bg-input border border-border-default text-xs text-fg-primary"
            >
              <option value="">All Tags</option>
              <option value={NO_TAGS}>No Tags</option>
              {graphData.tags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>

            <select
              value={selectedExt}
              onChange={(e) => setSelectedExt(e.target.value)}
              className="w-full px-2 py-1 rounded bg-bg-input border border-border-default text-xs text-fg-primary"
            >
              <option value="">All File Types</option>
              {[...new Set([NOTES_ONLY, ...graphData.extensions])].map((ext) => (
                <option key={ext} value={ext}>
                  {ext}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-2 text-2xs text-fg-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={showUnresolved}
                onChange={(e) => setShowUnresolved(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Show unresolved [[links]]</span>
            </label>
          </div>

          {/* Physics */}
          <div className="space-y-2 border-t border-border-subtle pt-3">
            <div className="flex items-center justify-between text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <span>Physics</span>
              <button
                type="button"
                onClick={() => {
                  setRepelForce(DEFAULT_PHYSICS.repel)
                  setLinkDistance(DEFAULT_PHYSICS.distance)
                  setCenterStrength(DEFAULT_PHYSICS.gravity)
                }}
                title="Reset Physics"
                className="text-fg-muted hover:text-fg-primary"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
            <label className="block">
              <div className="flex justify-between text-2xs text-fg-muted">
                <span>Repel Force</span>
                <span>{repelForce}</span>
              </div>
              <input
                type="range"
                min={50}
                max={600}
                step={10}
                value={repelForce}
                onChange={(e) => setRepelForce(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-2xs text-fg-muted">
                <span>Link Distance</span>
                <span>{linkDistance}</span>
              </div>
              <input
                type="range"
                min={10}
                max={240}
                step={5}
                value={linkDistance}
                onChange={(e) => setLinkDistance(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-2xs text-fg-muted">
                <span>Center Gravity</span>
                <span>{centerStrength.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.01}
                max={0.3}
                step={0.01}
                value={centerStrength}
                onChange={(e) => setCenterStrength(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </label>
          </div>

          <p className="text-[10px] text-fg-subtle leading-relaxed">
            Click a node to preview it, double-click to open it. Drag nodes to rearrange; scroll to zoom.
          </p>
        </aside>
      )}
    </div>
  )
}
