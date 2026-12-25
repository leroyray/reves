import { useEffect, useMemo, useRef, useState } from 'react'
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum
} from 'd3-force'
import {
  Compass,
  Filter,
  Maximize2,
  RotateCcw,
  Search,
  Sliders,
  X
} from 'lucide-react'
import type { GraphData, GraphNode } from '@shared/types'
import { useAppStore } from '@/store/useAppStore'
import { findLeafPane } from '@/utils/layoutTree'

interface SimNode extends SimulationNodeDatum, GraphNode {}
interface SimLink extends SimulationLinkDatum<SimNode> {
  source: string | SimNode
  target: string | SimNode
}

const FOLDER_PALETTE = [
  '#7c8cf5',
  '#3ea89e',
  '#d49a47',
  '#d66f80',
  '#9b7cf5',
  '#5ea878',
  '#5b8def',
  '#c97ba5'
]

function hashColor(key: string): string {
  let h = 0
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) | 0
  }
  return FOLDER_PALETTE[Math.abs(h) % FOLDER_PALETTE.length]
}

export function GraphView(): JSX.Element {
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)
  const indexRevision = useAppStore((s) => s.indexRevision)
  const layout = useAppStore((s) => s.metadata.layout)
  const activePaneId = useAppStore((s) => s.metadata.activePaneId)
  const accentColor = useAppStore((s) => s.config.settings.accentColor)
  const theme = useAppStore((s) => s.config.settings.theme)
  const openFileTab = useAppStore((s) => s.openFileTab)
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
  const [selectedExt, setSelectedExt] = useState('')
  const [showUnresolved, setShowUnresolved] = useState(true)
  const [colorBy, setColorBy] = useState<'folder' | 'tag' | 'uniform'>('folder')
  const [showControls, setShowControls] = useState(true)

  // Physics sliders
  const [repelForce, setRepelForce] = useState(220)
  const [linkDistance, setLinkDistance] = useState(95)
  const [centerStrength, setCenterStrength] = useState(0.08)

  // Interactive selection
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null)
  const nodesRef = useRef<SimNode[]>([])
  const linksRef = useRef<SimLink[]>([])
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
    return selectedNode?.path ?? graphData.nodes.find((n) => n.resolved)?.path ?? null
  }, [layout, activePaneId, selectedNode, graphData.nodes])

  useEffect(() => {
    if (!activeWorkspace) return
    window.reves.index.getGraph().then((res) => {
      if (res.ok && res.data) setGraphData(res.data)
    })
  }, [activeWorkspace, indexRevision])

  // Filtered nodes & edges
  const filteredGraph = useMemo(() => {
    let nodes = graphData.nodes.filter((n) => {
      if (!showUnresolved && !n.resolved) return false
      if (selectedTag && !n.tags.includes(selectedTag)) return false
      if (selectedFolder && n.folder !== selectedFolder) return false
      if (selectedExt && n.extension !== selectedExt) return false
      return true
    })

    const allowedIds = new Set(nodes.map((n) => n.id.toLowerCase()))
    let edges = graphData.edges.filter(
      (e) => allowedIds.has(e.source.toLowerCase()) && allowedIds.has(e.target.toLowerCase())
    )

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
  }, [graphData, showUnresolved, selectedTag, selectedFolder, selectedExt, graphMode, activeNotePath, localDepth])

  // Build & run d3-force simulation + render loop
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Preserve previous positions for smoother updates
    const prevPos = new Map(nodesRef.current.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]))
    const simNodes: SimNode[] = filteredGraph.nodes.map((n, i) => {
      const old = prevPos.get(n.id)
      const angle = (i / Math.max(1, filteredGraph.nodes.length)) * Math.PI * 2
      return {
        ...n,
        x: old ? old.x : Math.cos(angle) * 80,
        y: old ? old.y : Math.sin(angle) * 80
      }
    })

    const nodeById = new Map(simNodes.map((n) => [n.id.toLowerCase(), n]))
    const simLinks: SimLink[] = filteredGraph.edges
      .map((e): SimLink | null => {
        const s = nodeById.get(e.source.toLowerCase())
        const t = nodeById.get(e.target.toLowerCase())
        if (!s || !t) return null
        return { source: s, target: t }
      })
      .filter((x): x is SimLink => x !== null)

    nodesRef.current = simNodes
    linksRef.current = simLinks

    const sim = forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance(linkDistance)
          .strength(0.6)
      )
      .force('charge', forceManyBody<SimNode>().strength(-repelForce))
      .force('center', forceCenter(0, 0).strength(centerStrength))
      .force('collide', forceCollide<SimNode>((d) => 12 + Math.min(d.degree, 8) * 1.5))

    simRef.current = sim

    let rafId = 0
    const draw = (): void => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
        canvas.width = Math.floor(rect.width * dpr)
        canvas.height = Math.floor(rect.height * dpr)
      }

      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, rect.width, rect.height)

      const { x: tx, y: ty, k } = transformRef.current
      ctx.translate(rect.width / 2 + tx, rect.height / 2 + ty)
      ctx.scale(k, k)

      const isLight = theme === 'light'
      const needle = searchQuery.trim().toLowerCase()
      const hovered = hoveredNodeId?.toLowerCase() ?? null

      // Connected neighbors of hovered node
      const neighborIds = new Set<string>()
      if (hovered) {
        neighborIds.add(hovered)
        for (const l of simLinks) {
          const s = (l.source as SimNode).id.toLowerCase()
          const t = (l.target as SimNode).id.toLowerCase()
          if (s === hovered) neighborIds.add(t)
          if (t === hovered) neighborIds.add(s)
        }
      }

      // Draw links
      for (const l of simLinks) {
        const s = l.source as SimNode
        const t = l.target as SimNode
        if (s.x === undefined || s.y === undefined || t.x === undefined || t.y === undefined) continue
        const isHighlighted =
          hovered !== null &&
          (s.id.toLowerCase() === hovered || t.id.toLowerCase() === hovered)

        ctx.beginPath()
        ctx.moveTo(s.x, s.y)
        ctx.lineTo(t.x, t.y)
        ctx.strokeStyle = isHighlighted
          ? accentColor
          : isLight
            ? 'rgba(0,0,0,0.14)'
            : 'rgba(255,255,255,0.13)'
        ctx.lineWidth = (isHighlighted ? 1.8 : 1) / Math.max(0.5, k)
        ctx.stroke()
      }

      // Draw nodes
      for (const n of simNodes) {
        if (n.x === undefined || n.y === undefined) continue
        const radius = 4.5 + Math.min(n.degree, 12) * 0.65
        const isMatch = !needle || n.label.toLowerCase().includes(needle)
        const isNeighbor = !hovered || neighborIds.has(n.id.toLowerCase())
        const dimmed = (!isMatch && Boolean(needle)) || !isNeighbor

        let fill = accentColor
        if (!n.resolved) {
          fill = isLight ? '#9ba1ad' : '#555b68'
        } else if (colorBy === 'folder') {
          fill = hashColor(n.folder)
        } else if (colorBy === 'tag' && n.tags.length > 0) {
          fill = hashColor(n.tags[0])
        }

        ctx.globalAlpha = dimmed ? 0.2 : 1
        ctx.beginPath()
        ctx.arc(n.x, n.y, radius, 0, Math.PI * 2)
        ctx.fillStyle = fill
        ctx.fill()

        if (hovered === n.id.toLowerCase() || (needle && isMatch)) {
          ctx.lineWidth = 2 / k
          ctx.strokeStyle = isLight ? '#1a1c21' : '#ffffff'
          ctx.stroke()
        }

        // Labels when zoomed in enough or highlighted
        if (k > 0.68 || hovered === n.id.toLowerCase() || (needle && isMatch)) {
          ctx.font = `${Math.max(10, 11 / Math.sqrt(k))}px Inter, Segoe UI, sans-serif`
          ctx.fillStyle = isLight ? '#1a1c21' : '#eceef2'
          ctx.textAlign = 'center'
          ctx.fillText(n.label, n.x, n.y + radius + 12 / Math.sqrt(k))
        }
        ctx.globalAlpha = 1
      }

      ctx.restore()
      rafId = requestAnimationFrame(draw)
    }

    rafId = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(rafId)
      sim.stop()
    }
  }, [
    filteredGraph,
    repelForce,
    linkDistance,
    centerStrength,
    accentColor,
    theme,
    searchQuery,
    hoveredNodeId,
    colorBy
  ])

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
    const hitRadius = 10 / transformRef.current.k
    return nodesRef.current.find((n) => {
      if (n.x === undefined || n.y === undefined) return false
      const r = 4.5 + Math.min(n.degree, 12) * 0.65 + hitRadius
      const dx = n.x - wx
      const dy = n.y - wy
      return dx * dx + dy * dy <= r * r
    })
  }

  const resetView = (): void => {
    transformRef.current = { x: 0, y: 0, k: 1 }
  }

  return (
    <div className="h-full w-full relative overflow-hidden bg-bg-surface">
      {/* Canvas */}
      <canvas
        ref={canvasRef}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
        onWheel={(e) => {
          e.preventDefault()
          const factor = e.deltaY < 0 ? 1.1 : 0.9
          const nextK = Math.max(0.2, Math.min(4, transformRef.current.k * factor))
          transformRef.current = { ...transformRef.current, k: nextK }
        }}
        onMouseDown={(e) => {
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
            simRef.current?.alphaTarget(0.25).restart()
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
              drag.moved = true
            }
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
          } else {
            const w = screenToWorld(e.clientX, e.clientY)
            const hit = findNodeAt(w.x, w.y)
            setHoveredNodeId(hit?.id ?? null)
          }
        }}
        onMouseUp={() => {
          const drag = dragStateRef.current
          if (drag.type === 'node' && drag.node) {
            drag.node.fx = null
            drag.node.fy = null
            simRef.current?.alphaTarget(0)
            if (!drag.moved) {
              setSelectedNode(drag.node)
            }
          }
          dragStateRef.current = { type: null, startX: 0, startY: 0, moved: false }
        }}
        onDoubleClick={(e) => {
          const w = screenToWorld(e.clientX, e.clientY)
          const hit = findNodeAt(w.x, w.y)
          if (!hit) return
          if (hit.path) {
            openFileTab(hit.path)
          } else {
            openOrCreateNoteByLink(hit.label)
          }
        }}
      />

      {/* Top Left Stats & Mode Pill */}
      <div className="absolute top-3 left-3 flex items-center gap-2">
        <div className="flex rounded-md bg-bg-elevated/90 backdrop-blur border border-border-default p-0.5 text-xs">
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

        <div className="px-2.5 py-1 rounded-md bg-bg-elevated/90 backdrop-blur border border-border-subtle text-2xs text-fg-muted">
          {filteredGraph.nodes.length} nodes · {filteredGraph.edges.length} links
        </div>

        <button
          type="button"
          onClick={resetView}
          title="Center Graph"
          className="p-1.5 rounded-md bg-bg-elevated/90 backdrop-blur border border-border-default text-fg-secondary hover:text-fg-primary"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShowControls((s) => !s)}
          title="Toggle Graph Controls"
          className={`p-1.5 rounded-md backdrop-blur border transition-colors ${
            showControls
              ? 'bg-accent-soft border-accent/40 text-accent'
              : 'bg-bg-elevated/90 border-border-default text-fg-secondary hover:text-fg-primary'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Selected Node Quick Card */}
      {selectedNode && (
        <div className="absolute bottom-3 left-3 max-w-xs p-3 rounded-lg bg-bg-elevated/95 backdrop-blur border border-border-default shadow-lg animate-fade-in">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-fg-primary truncate">
              {selectedNode.label}
            </span>
            <button
              type="button"
              onClick={() => setSelectedNode(null)}
              className="text-fg-muted hover:text-fg-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="mt-1 text-2xs text-fg-muted">
            {selectedNode.resolved ? selectedNode.folder : 'Unresolved note'} ·{' '}
            {selectedNode.degree} connection{selectedNode.degree === 1 ? '' : 's'}
          </div>
          <button
            type="button"
            onClick={() => {
              if (selectedNode.path) {
                openFileTab(selectedNode.path)
              } else {
                openOrCreateNoteByLink(selectedNode.label)
              }
            }}
            className="mt-2.5 w-full py-1 rounded bg-accent text-accent-fg hover:bg-accent-hover text-2xs font-medium"
          >
            {selectedNode.resolved ? 'Open Note' : 'Create & Open Note'}
          </button>
        </div>
      )}

      {/* Right Control Panel */}
      {showControls && (
        <aside className="absolute top-3 right-3 w-64 max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-lg bg-bg-elevated/95 backdrop-blur border border-border-default shadow-xl p-3.5 space-y-4 text-xs">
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

          {/* Filters */}
          <div className="space-y-2 border-t border-border-subtle pt-3">
            <div className="flex items-center justify-between text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <span className="flex items-center gap-1.5">
                <Filter className="w-3 h-3" />
                <span>Filters</span>
              </span>
              {(selectedTag || selectedFolder || selectedExt || !showUnresolved) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTag('')
                    setSelectedFolder('')
                    setSelectedExt('')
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
              {graphData.extensions.map((ext) => (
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

          {/* Node Colors */}
          <div className="space-y-1.5 border-t border-border-subtle pt-3">
            <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <Compass className="w-3 h-3" />
              <span>Color Nodes By</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['folder', 'tag', 'uniform'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setColorBy(mode)}
                  className={`py-1 rounded text-2xs capitalize border transition-colors ${
                    colorBy === mode
                      ? 'bg-accent-soft border-accent/40 text-accent font-medium'
                      : 'border-border-subtle text-fg-muted hover:text-fg-primary'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Physics */}
          <div className="space-y-2 border-t border-border-subtle pt-3">
            <div className="flex items-center justify-between text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <span>Physics</span>
              <button
                type="button"
                onClick={() => {
                  setRepelForce(220)
                  setLinkDistance(95)
                  setCenterStrength(0.08)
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
                min={40}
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
            Double-click any node to open it. Drag nodes to rearrange; scroll to zoom.
          </p>
        </aside>
      )}
    </div>
  )
}
