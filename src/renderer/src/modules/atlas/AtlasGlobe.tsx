import { useEffect, useMemo, useRef } from 'react'
import type { AtlasEvent, EventKind, Flight, Ship } from '@shared/atlas'
import { createAsciiEarth } from '@/modules/radio/asciiEarth'
import { angle, between, drawEarth, DASH, neonStrokes, strokeNeon, projector, toLatLon, toVec, trace, type GlobeInk, type LatLon, type Vec, type View } from '@/modules/radio/globeDrawing'
import { useAppStore } from '@/store/useAppStore'
import { noise, useAccent, useCyber, wantsStillness } from '@/theme/cyber'
import { ask, openCountry, useAtlas, type FeedId, type Followed, type Sat } from './atlasStore'
import { createBorderLines } from './borderLines'
import { earthColours, mix } from './earthColours'
import { areaAt, CITIES, coarseMap, CONTINENTS, COUNTRIES, countryOf, fineMap, loadFineMap, OCEANS, shapeAt, shapeOf, WEATHER_CITIES, zoomFor, type Area, type City, type Country, type Shape } from './geo'
import { createSkin, type Skin } from './skin'
import { flightAt, lifted, orbitOf, satelliteAt } from './tracking'
import { cityVec, drawSky, heatAt, heatColour, heatImage, skyOf } from './weather'

const RAD = Math.PI / 180
const MAX_ZOOM = 45
const HOVER_MS = 3000
const FADE_MS = 700
/** Sharper pictures are fetched from here on, in pixels a degree */
const BASE_DETAIL = 13

export const FEED_COLOURS = {
  default: { flights: '#ffd166', ships: '#5cd6c0', satellites: '#e6e9f2', events: '#ff9b54' },
  cyber: { flights: '#ff8ac6', ships: '#7f9fff', satellites: '#cdb0ff', events: '#ffd99a' }
} satisfies Record<string, Record<FeedId, string>>
const EVENT_SIZE: Record<EventKind, number> = { earthquake: 3.4, wildfire: 3, storm: 4.5, volcano: 4, ice: 2.4, other: 3 }

/** A small satellite: a body with a dish, between two solar panels. Drawn once for each size and color, then stamped. */
const stamps = new Map<string, HTMLCanvasElement>()
function satelliteStamp(size: number, dpr: number, color: string, edge: string): HTMLCanvasElement {
  const key = [size, dpr, color, edge].join()
  const made = stamps.get(key)
  if (made) return made
  const stamp = document.createElement('canvas')
  stamp.width = stamp.height = Math.ceil((size + 4) * dpr)
  const ctx = stamp.getContext('2d')!
  ctx.translate(stamp.width / 2, stamp.height / 2)
  ctx.rotate(-Math.PI / 4)
  // Drawn 16 wide
  const unit = (size * dpr) / 16
  ctx.scale(unit, unit)
  const shape = new Path2D()
  shape.rect(-1.7, -3.4, 3.4, 5.6)
  shape.rect(-8, -2.9, 4.6, 5.8)
  shape.rect(3.4, -2.9, 4.6, 5.8)
  shape.rect(-3.6, -0.6, 7.2, 1.2)
  shape.moveTo(-3, 5.6)
  shape.arc(0, 5.6, 3, Math.PI, 0)
  shape.closePath()
  ctx.lineJoin = 'round'
  ctx.strokeStyle = edge
  ctx.lineWidth = (2 * dpr) / unit
  ctx.globalAlpha = 0.75
  ctx.stroke(shape)
  ctx.globalAlpha = 1
  ctx.fillStyle = color
  ctx.fill(shape)
  // The cells of the panels
  if (size >= 18) {
    ctx.fillStyle = edge
    for (const x of [-6.1, 5.3]) ctx.fillRect(x, -2.9, 0.8, 5.8)
    for (const x of [-8, 3.4]) ctx.fillRect(x, -0.4, 4.6, 0.8)
  }
  if (stamps.size > 40) stamps.clear()
  stamps.set(key, stamp)
  return stamp
}

export interface GlobeControls {
  zoomBy: (factor: number) => void
  reset: () => void
  show: (place: LatLon, zoom?: number) => void
  /** Turns to what is followed, once */
  recentre: () => void
}

export function AtlasGlobe({ noted, controls }: { noted: Set<string>; controls: React.MutableRefObject<GlobeControls | null> }): JSX.Element {
  const back = useRef<HTMLCanvasElement>(null)
  const picture = useRef<HTMLCanvasElement>(null)
  const middle = useRef<HTMLCanvasElement>(null)
  const ref = useRef<HTMLCanvasElement>(null)
  const state = useAtlas()
  const accent = useAccent()
  const cyber = useCyber()
  const theme = useAppStore((s) => s.config.settings.theme)
  const scene = useRef({ ...state, accent, cyber, noted })
  scene.current = { ...state, accent, cyber, noted }
  const globe = useRef<{ wake: () => void; heat: () => void; aim: (place: LatLon, zoom?: number) => void; follow: () => void } | null>(null)

  useEffect(() => globe.current?.wake(), [state, accent, cyber, noted, theme])
  useEffect(() => globe.current?.heat(), [state.heat, cyber, state.look])
  useEffect(() => {
    if (state.country) globe.current?.aim(state.country, zoomFor(state.country))
  }, [state.country])
  // Something new to follow is brought into view once. After that the globe is the user's to turn.
  const before = useRef(state.follow)
  useEffect(() => {
    if (state.follow && state.follow !== before.current) globe.current?.follow()
    before.current = state.follow
  }, [state.follow])

  // The way a plane has come
  const followed = state.follow?.feed === 'flights' ? state.follow.id : null
  useEffect(() => {
    useAtlas.setState({ track: null })
    if (!followed) return
    let cancelled = false
    ask({ kind: 'track', id: followed }).then(
      ({ data }) => {
        if (!cancelled) useAtlas.setState({ track: data })
      },
      // Not every plane has one
      () => !cancelled && useAtlas.setState({ track: { points: [], departed: false } })
    )
    return () => {
      cancelled = true
    }
  }, [followed])

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const surface = back.current!
    const skin: Skin | null = createSkin(surface)
    // Below the borders, for the globe made of characters
    const asciiCanvas = picture.current!
    const asciiCtx = asciiCanvas.getContext('2d')!
    const lineCanvas = middle.current!
    const borderLines = createBorderLines(lineCanvas)
    const asciiEarth = createAsciiEarth()
    const m = {
      center: { lat: 18, lon: -20 } as LatLon,
      zoom: 1,
      goal: null as LatLon | null,
      zoomGoal: null as number | null,
      shift: 0,
      /** Set once the user has turned the globe */
      free: false,
      /** Turn to what is followed, as soon as it is known where that is */
      seek: false,
      /** How strongly things are drawn that are not followed */
      others: 1,
      inside: false
    }
    let frame = 0
    let pause: ReturnType<typeof setTimeout> | undefined
    let last = 0
    let gone = false
    let drag: { x: number; y: number; moved: boolean } | null = null
    let hover: { shape: Shape; since: number } | null = null
    const glows = new Map<string, { shape: Shape; alpha: number }>()
    let orbit: { id: string; at: number; line: Vec[] } | null = null
    let spots: Array<{ sat: Sat; at: Vec; ground: Vec }> = []
    /** Things on the picture that can be clicked, besides countries */
    let marks: Array<{ x: number; y: number; code: string }> = []

    /* ---- Where things are on the picture ---- */

    const view = (): View => {
      const { clientWidth: w, clientHeight: h } = canvas
      return { center: m.center, x: w / 2 - m.shift, y: h / 2, r: (Math.min(w, h) / 2) * 0.86 * m.zoom }
    }
    /** Where the middle must be for a place to stand in front of the viewer */
    const centreFor = ({ lat, lon }: LatLon): LatLon => ({ lat: Math.max(-85, Math.min(85, lat)), lon })
    const placeAt = (px: number, py: number): LatLon | null => {
      const v = view()
      const right = (px - v.x) / v.r
      const up = (v.y - py) / v.r
      const far = right * right + up * up
      if (far >= 1) return null
      const depth = Math.sqrt(1 - far)
      const [cp, sp, cl, sl] = [Math.cos(v.center.lat * RAD), Math.sin(v.center.lat * RAD), Math.cos(v.center.lon * RAD), Math.sin(v.center.lon * RAD)]
      const front = depth * cp - up * sp
      return toLatLon([front * cl - right * sl, front * sl + right * cl, depth * sp + up * cp])
    }

    /* ---- Pictures of the surface ---- */

    let asked = false
    let patch: { area: [number, number, number, number]; detail: number } | null = null
    let patchTimer: ReturnType<typeof setTimeout> | undefined
    let isPatching = false
    let patchAsked = 0
    let patchRetryAt = 0
    const bitmap = (data: ArrayBuffer): Promise<ImageBitmap> => createImageBitmap(new Blob([data]))
    const loadEarth = (): void => {
      if (asked || !skin) return
      asked = true
      ask({ kind: 'picture' })
        .then(({ data }) => bitmap(data))
        .then((image) => {
          if (gone) return
          skin.setEarth(image)
          image.close()
          canvas.dataset.earth = 'ready'
          start()
        })
        .catch(() => {
          // The lines below stand in for the picture. Tried again later.
          setTimeout(() => (asked = false), 30_000)
        })
    }
    /** The detailed map takes a while to read, so only once it is about to be needed */
    let isFineAsked = false
    const wantFineMap = (): void => {
      if (isFineAsked) return
      isFineAsked = true
      loadFineMap().then(start, () => (isFineAsked = false))
    }
    const loadPatch = async (): Promise<void> => {
      const v = view()
      const detail = v.r * RAD
      if (!skin || scene.current.look !== 'satellite' || detail < BASE_DETAIL || isPatching || drag || Date.now() < patchRetryAt) return
      const places: LatLon[] = []
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
        const place = placeAt((canvas.clientWidth * i) / 8, (canvas.clientHeight * j) / 8)
        if (place) places.push(place)
      }
      if (places.length === 0) return
      const lons = places.map((p) => m.center.lon + ((((p.lon - m.center.lon + 540) % 360) + 360) % 360) - 180)
      const lats = places.map((p) => p.lat)
      const need = [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)]
      if (patch && need[0] >= patch.area[0] && need[1] >= patch.area[1] && need[2] <= patch.area[2] && need[3] <= patch.area[3] && patch.detail > detail * 0.6) return
      const [padY, padX] = [(need[2] - need[0]) * 0.15 + 0.1, (need[3] - need[1]) * 0.15 + 0.1]
      const area = [Math.max(-90, need[0] - padY), Math.max(-180, need[1] - padX), Math.min(90, need[2] + padY), Math.min(180, need[3] + padX)].map((n) => +n.toFixed(2)) as [number, number, number, number]
      if (area[3] - area[1] < 0.2 || area[2] - area[0] < 0.2) return
      const id = ++patchAsked
      isPatching = true
      try {
        const { data } = await ask({ kind: 'picture', area })
        const image = await bitmap(data)
        if (!gone) {
          skin.setPatch(image, area)
          patch = { area, detail }
          canvas.dataset.patches = String(id)
          start()
        }
        image.close()
      } catch {
        // The picture of the whole Earth stays
        patchRetryAt = Date.now() + 15_000
      } finally {
        isPatching = false
      }
    }

    /* ---- Drawing ---- */

    const outline = (shape: Shape, project: ReturnType<typeof projector>, v: View): Path2D => {
      const path = new Path2D()
      for (const part of shape.parts) {
        for (const ring of part.rings) {
          const points = ring.map(project)
          if (points.every((p) => p[2] < 0)) continue
          points.forEach(([x, y, depth], i) => {
            if (depth < 0) {
              // Behind the globe: kept at its edge
              const out = Math.hypot(x - v.x, y - v.y) || 1
              x = v.x + ((x - v.x) / out) * v.r
              y = v.y + ((y - v.y) / out) * v.r
            }
            if (i === 0) path.moveTo(x, y)
            else path.lineTo(x, y)
          })
          path.closePath()
        }
      }
      return path
    }

    const draw = (now: number): void => {
      frame = 0
      const seconds = Math.min(0.1, (now - last) / 1000)
      last = now
      const { clientWidth: width, clientHeight: height } = canvas
      if (width === 0 || height === 0) return
      const s = scene.current
      const still = wantsStillness()
      const time = Date.now()
      const share = still ? 1 : 1 - Math.exp(-seconds / 0.32)

      // Moving towards what was asked for
      const shift = s.country ? Math.min(180, width * 0.16) : 0
      m.shift += (shift - m.shift) * share
      if (Math.abs(shift - m.shift) < 0.5) m.shift = shift
      if (m.zoomGoal !== null) {
        m.zoom *= (m.zoomGoal / m.zoom) ** share
        if (Math.abs(Math.log(m.zoomGoal / m.zoom)) < 0.004) {
          m.zoom = m.zoomGoal
          m.zoomGoal = null
        }
      }
      const isLive = s.mode === 'live'
      spots = []
      if (isLive && s.layers.satellites) {
        const date = new Date(time)
        for (const sat of s.satellites) {
          const spot = satelliteAt(sat, date)
          if (spot) spots.push({ sat, at: lifted(spot), ground: spot.at })
        }
      }
      const target = isLive ? followedAt(s.follow, time) : null
      if (target && m.seek) {
        m.goal = centreFor(toLatLon(target))
        m.seek = false
      }
      if (m.goal) {
        const to = toVec(m.goal)
        const next = between(toVec(m.center), to, share)
        m.center = angle(next, to) < Math.max(0.00012, 0.0005 / m.zoom) ? m.goal : toLatLon(next)
        if (m.center === m.goal) m.goal = null
      } else if (s.mode === 'map' && !m.free && !m.inside && !s.country && !still && m.zoom === 1) {
        m.center = { lat: m.center.lat, lon: ((m.center.lon + seconds * 3 + 540) % 360) - 180 }
      }

      const ratio = window.devicePixelRatio || 1
      for (const c of [canvas, surface, lineCanvas]) {
        if (c.width !== Math.round(width * ratio) || c.height !== Math.round(height * ratio)) {
          c.width = Math.round(width * ratio)
          c.height = Math.round(height * ratio)
        }
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      // It takes up next to no memory in the other looks. Setting the size also clears it.
      const isText = s.look === 'ascii'
      const [asciiWidth, asciiHeight] = isText ? [canvas.width, canvas.height] : [1, 1]
      if (asciiCanvas.width !== asciiWidth || asciiCanvas.height !== asciiHeight) {
        asciiCanvas.width = asciiWidth
        asciiCanvas.height = asciiHeight
      }
      const style = getComputedStyle(canvas)
      const isPhoto = s.look === 'satellite'
      const text = isPhoto ? '#ffffff' : style.getPropertyValue('--fg-primary').trim()
      const edge = isPhoto ? '#05070d' : style.getPropertyValue('--bg-input').trim()
      const heat = s.mode === 'weather' ? s.heat : null
      const neon = s.cyber && !isPhoto
      const colours = FEED_COLOURS[s.cyber ? 'cyber' : 'default']
      const isLight = !isPhoto && document.documentElement.dataset.theme === 'light'
      const ink: GlobeInk = { accent: s.accent, coast: mix(s.accent, text, 0.45), signal: text, label: edge, edged: true }
      const v = view()
      const project = projector(v)
      const facing = toVec(v.center)
      const reach = v.r > Math.hypot(width, height) ? Math.asin(Math.min(1, Math.hypot(Math.max(v.x, width - v.x), Math.max(v.y, height - v.y)) / v.r)) + 0.02 : Math.PI
      const isNear = (middle: Vec, wide: number): boolean => reach === Math.PI || angle(middle, facing) < reach + wide

      if (isPhoto) loadEarth()
      const showsPhoto = isPhoto && skin?.hasEarth() === true
      if (skin) {
        if (s.look !== 'ascii' && (showsPhoto || heat)) skin.draw({ view: v, dpr: ratio, earth: showsPhoto, heat: heat !== null, ground: isPhoto ? '#0b1a33' : edge, air: '#7db8ff' })
        else skin.clear()
      }

      // Stars, around the globe only
      if (isPhoto) {
        ctx.fillStyle = '#ffffff'
        for (let i = 0; i < 260; i++) {
          const [x, y] = [noise(i, 1, 5) * width, noise(i, 2, 5) * height]
          if (Math.hypot(x - v.x, y - v.y) < v.r * 1.02) continue
          ctx.globalAlpha = 0.2 + 0.7 * noise(i, 3, 5) ** 3
          const size = noise(i, 4, 5) > 0.93 ? 2 : 1
          ctx.fillRect(x, y, size, size)
        }
        ctx.globalAlpha = 1
      }

      // Borders and coasts, except islands too small to see
      if (v.r * RAD > 7) wantFineMap()
      const map = (v.r * RAD > 9 ? fineMap() : null) ?? coarseMap()
      const isDrawn = s.look === 'lines' || (isPhoto && !showsPhoto && !heat)
      const lineInk = isPhoto ? { ...ink, accent: '#6aa9ff', coast: '#b9d6ff' } : ink
      const thin = Math.min(1.5, 0.75 + m.zoom * 0.08)
      if (borderLines) {
        borderLines.draw({
          map, borders: s.borders, view: v, dpr: ratio,
          strokes: isDrawn
            ? [{ color: lineInk.accent, alpha: 0.3, width: 5 }, { color: lineInk.coast, alpha: 1, width: 1.5 }]
            : isText
              ? neonStrokes(ink, thin)
              : [{ color: '#000000', alpha: 0.25, width: 2.4 }, { color: '#ffffff', alpha: 0.78, width: thin }],
          behind: isDrawn && m.zoom <= 1.6 ? { color: lineInk.accent, alpha: 0.2, width: 1 } : undefined
        })
      }
      const lines = borderLines ? [] : map.lines.filter((l) => l.reach * v.r > 1.5 && isNear(l.middle, l.reach) && l.style[s.borders] !== 'none')
      const dashed = lines.filter((l) => l.style[s.borders] === 'dashed').map((l) => l.points)
      const solid = lines.filter((l) => l.style[s.borders] === 'line').map((l) => l.points)
      if (isDrawn) drawEarth(ctx, v, lineInk, false, solid, m.zoom > 1.6, dashed)
      else {
        if (isText) {
          asciiCtx.setTransform(ratio, 0, 0, ratio, 0, 0)
          asciiCtx.clearRect(0, 0, width, height)
          asciiEarth(asciiCtx, { view: v, width, height, dpr: ratio, colours: earthColours(s.accent, text, s.cyber), evenGlow: true, small: false, time: still ? 0 : now / 1000, colourAt: heat ? (lat, lon) => heatColour(heatAt(heat, { lat, lon }), neon) : undefined })
        }
        ctx.lineJoin = 'round'
        for (const [paths, dash] of [[solid, []], [dashed, DASH]] as const) {
          if (paths.length === 0) continue
          const { front } = trace(paths, project)
          ctx.setLineDash(dash as number[])
          if (isText) {
            strokeNeon(ctx, front, ink, thin)
            continue
          }
          ctx.strokeStyle = '#000000'
          ctx.globalAlpha = 0.25
          ctx.lineWidth = 2.4
          ctx.stroke(front)
          ctx.strokeStyle = '#ffffff'
          ctx.globalAlpha = 0.78
          ctx.lineWidth = thin
          ctx.stroke(front)
        }
        ctx.setLineDash([])
        ctx.globalAlpha = 1
      }

      // The open country, and one that the pointer has rested on
      const lit = isPhoto ? (s.cyber ? '#ff9ad0' : '#bcd8ff') : ink.accent
      const glow = (shape: Shape, alpha: number): void => {
        const path = outline(shape, project, v)
        ctx.save()
        ctx.fillStyle = ctx.strokeStyle = ctx.shadowColor = lit
        ctx.globalAlpha = 0.26 * alpha
        ctx.fill(path)
        ctx.globalAlpha = alpha
        ctx.shadowBlur = 22 * ratio
        ctx.lineWidth = 1.8
        ctx.stroke(path)
        ctx.stroke(path)
        ctx.restore()
      }
      const open = s.country && shapeOf(s.country.code, s.borders)
      if (open) glow(open, 0.75)
      if (hover && now - hover.since >= HOVER_MS && !glows.has(hover.shape.name)) glows.set(hover.shape.name, { shape: hover.shape, alpha: 0 })
      for (const [name, g] of glows) {
        const isOn = hover?.shape.name === name && now - hover.since >= HOVER_MS
        g.alpha = still ? Number(isOn) : Math.max(0, Math.min(1, g.alpha + (isOn ? seconds : -seconds * 2) * (1000 / FADE_MS)))
        if (g.alpha === 0 && !isOn) glows.delete(name)
        else glow(g.shape, g.alpha)
      }

      /* Words. Whatever comes first keeps its place, and later words must not cover it. */
      const taken: Array<[number, number, number, number]> = []
      const isFree = (x: number, y: number, w: number, h: number): boolean => {
        if (taken.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + h > b)) return false
        taken.push([x, y, x + w, y + h])
        return true
      }
      const font = style.getPropertyValue('--font-ui')
      const say = (words: string, x: number, y: number, size: number, alpha: number, look: { bold?: boolean; soft?: boolean; left?: boolean } = {}): void => {
        ctx.font = `${look.soft ? 'italic ' : ''}${look.bold ? 700 : 500} ${size}px ${font}`
        ctx.textAlign = look.left ? 'left' : 'center'
        ctx.textBaseline = 'middle'
        ctx.lineJoin = 'round'
        ctx.globalAlpha = alpha * 0.8
        ctx.strokeStyle = edge
        ctx.lineWidth = 3.5
        ctx.strokeText(words, x, y)
        ctx.globalAlpha = alpha
        ctx.fillStyle = text
        ctx.fillText(words, x, y)
        ctx.globalAlpha = 1
      }

      for (const g of glows.values()) {
        const place = g.shape.country ? toVec(g.shape.country) : g.shape.parts[0].middle
        const [x, y, depth] = project(place)
        if (depth < 0) continue
        const size = 17 + 3 * g.alpha
        ctx.font = `700 ${size}px ${font}`
        const w = ctx.measureText(g.shape.name).width
        isFree(x - w / 2 - 6, y - 14, w + 12, 28)
        say(g.shape.country?.name ?? g.shape.name, x, y + (1 - g.alpha) * 8, size, g.alpha, { bold: true })
      }

      const wide = (still ? Number(m.zoom < 1.5) : Math.max(0, Math.min(1, (1.75 - m.zoom) / 0.4))) * (heat ? 0 : 1)
      if (wide > 0) {
        for (const c of CONTINENTS) {
          const [x, y, depth] = project(c.at)
          if (depth > 0.12) say(c.name.toUpperCase(), x, y, Math.max(11, Math.min(19, v.r / 24)), wide * Math.min(1, depth * 1.6) * 0.95, { bold: true })
        }
        if (!isLive) for (const o of OCEANS) {
          const [x, y, depth] = project(o.at)
          if (depth > 0.3) say(o.name, x, y, Math.max(10, v.r / 34), wide * Math.min(1, depth * 1.3) * 0.62, { soft: true })
        }
      }

      if (heat) {
        const [sun, paleSun] = s.cyber ? ['#ff9ad5', '#b8327f'] : ['#ffc93c', '#c77700']
        WEATHER_CITIES.forEach((c, i) => {
          const [x, y, depth] = project(cityVec[i])
          const reading = heat.cities[i]
          if (depth < 0.2 || !reading || x < 0 || y < 0 || x > width || y > height || !isFree(x - 25, y - 11, 56, m.zoom > 1.8 ? 38 : 25)) return
          ctx.globalAlpha = Math.min(1, depth * 2)
          ctx.shadowColor = edge
          ctx.shadowBlur = 4 * ratio
          drawSky(ctx, skyOf(reading), x - 13, y, isLight ? '#3b4354' : '#ffffff', isLight ? paleSun : sun)
          ctx.shadowBlur = 0
          say(`${Math.round(s.unit === 'F' ? reading[0] * 1.8 + 32 : reading[0])}°`, x + 1, y, 13, Math.min(1, depth * 2), { bold: true, left: true })
          if (m.zoom > 1.8) say(c.name, x, y + 17, 10.5, 0.95)
        })
      }

      const feet = (at: Vec, size: number, color: string): void => {
        const [x, y] = project(at)
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(x, y, size, 0, 7)
        ctx.fill()
      }

      // Cities, the larger ones first and more of them up close
      if (m.zoom >= 1.8 && !heat) {
        const least = 6500 / m.zoom ** 1.75
        const alpha = Math.min(1, (m.zoom - 1.8) / 0.4 + 0.25)
        let shown = 0
        for (const c of CITIES) {
          if (shown >= 90) break
          const isOpen = c.capital && c.country === s.country?.code
          if (c.people < least && !(c.capital && m.zoom > 3.5) && !isOpen) continue
          const [x, y, depth] = project(c.at)
          if (depth < 0.15 || x < 4 || y < 4 || x > width - 4 || y > height - 4) continue
          const size = c.capital ? 12.5 : 11.5
          ctx.font = `500 ${size}px ${font}`
          if (!isFree(x - 4, y - 8, ctx.measureText(c.name).width + 16, 16)) continue
          shown++
          cityMark(c, x, y, alpha, text, edge)
          say(c.name, x + 8, y, size, alpha, { left: true, bold: c.capital })
        }
      }

      // Countries with notes
      marks = []
      for (const code of s.noted) {
        const country = countryOf(code)
        if (!country) continue
        const [x, y0, depth] = project(toVec(country))
        const y = y0 - 16
        if (depth < 0.1 || x < 0 || y < 0 || x > width || y > height) continue
        marks.push({ x, y, code })
        ctx.fillStyle = s.accent
        ctx.strokeStyle = edge
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.roundRect(x - 6, y - 8, 12, 15, 2)
        ctx.moveTo(x - 3, y + 7)
        ctx.lineTo(x, y + 12)
        ctx.lineTo(x + 3, y + 7)
        ctx.fill()
        ctx.stroke()
        ctx.beginPath()
        for (const dy of [-4, -1, 2]) (ctx.moveTo(x - 3.5, y + dy), ctx.lineTo(x + (dy === 2 ? 1 : 3.5), y + dy))
        ctx.stroke()
      }

      if (isLive) drawFeeds()

      function drawFeeds(): void {
        // What is followed stands out from the rest
        m.others += ((target ? 0.42 : 1) - m.others) * share
        const others = m.others
        const followedId = target ? s.follow!.id : null
        const seen = (x: number, y: number): boolean => x > -20 && y > -20 && x < width + 20 && y < height + 20
        // Dark colours on a light page
        const tone = (c: string): string => (isLight ? mix(c, '#1a1c21', 0.5) : c)
        const isHigh = (x: number, y: number, depth: number): boolean => depth > 0 || Math.hypot(x - v.x, y - v.y) > v.r
        const line = (points: Vec[], color: string, width_: number, alpha: number, outlined = false): void => {
          const path = new Path2D()
          let drawing = false
          for (const p of points) {
            const [x, y, depth] = project(p)
            if (!isHigh(x, y, depth)) drawing = false
            else if (drawing) path.lineTo(x, y)
            else {
              path.moveTo(x, y)
              drawing = true
            }
          }
          if (outlined) {
            ctx.globalAlpha = 0.85
            ctx.strokeStyle = edge
            ctx.lineWidth = width_ + 4
            ctx.stroke(path)
          }
          ctx.globalAlpha = alpha
          ctx.strokeStyle = color
          ctx.lineWidth = width_
          ctx.stroke(path)
          ctx.globalAlpha = 1
        }

        // These are only filled, so they need no closing, which is very slow for thousands of them
        if (s.layers.ships) {
          const path = new Path2D()
          for (const ship of s.ships) {
            if (ship.id === followedId) continue
            const [x, y, depth] = project(shipVec(ship))
            if (depth < 0.03 || !seen(x, y)) continue
            const a = m.zoom > 3 ? 4 : 2.6
            path.moveTo(x, y - a)
            path.lineTo(x + a * 0.8, y)
            path.lineTo(x, y + a)
            path.lineTo(x - a * 0.8, y)
          }
          ctx.fillStyle = tone(colours.ships)
          ctx.globalAlpha = 0.9 * others
          ctx.fill(path)
          ctx.globalAlpha = 1
        }

        if (s.layers.flights) {
          const planes = new Path2D()
          const tails = new Path2D()
          const long = Math.min(0.03, (m.zoom > 3 ? 26 : 11) / v.r)
          for (const f of s.flights) {
            if (f.id === followedId) continue
            const at = flightAt(f, time)
            const [x, y, depth] = project(at)
            if (depth < 0.02 || !seen(x, y)) continue
            const [bx, by] = project(flightAt(f, time, long))
            tails.moveTo(bx, by)
            tails.lineTo(x, y)
            const turn = Math.atan2(y - by, x - bx)
            const a = m.zoom > 3 ? 5.5 : 3
            const [cx, sy] = [Math.cos(turn), Math.sin(turn)]
            planes.moveTo(x + cx * a, y + sy * a)
            planes.lineTo(x - cx * a * 0.7 - sy * a * 0.6, y - sy * a * 0.7 + cx * a * 0.6)
            planes.lineTo(x - cx * a * 0.7 + sy * a * 0.6, y - sy * a * 0.7 - cx * a * 0.6)
          }
          ctx.strokeStyle = ctx.fillStyle = tone(colours.flights)
          ctx.lineWidth = 1
          ctx.globalAlpha = 0.32 * others
          ctx.stroke(tails)
          ctx.globalAlpha = 0.9 * others
          ctx.fill(planes)
          ctx.globalAlpha = 1
        }

        if (s.layers.events) {
          for (const e of s.events) {
            const [x, y, depth] = project(eventVec(e))
            if (depth < 0.03 || !seen(x, y)) continue
            const size = EVENT_SIZE[e.kind]
            const strength = e.id === followedId ? 1 : others
            ctx.globalAlpha = strength
            feet(eventVec(e), size, tone(colours.events))
            const isRecent = time - e.time < 86_400_000
            const ring = isRecent && !still ? (now / 2200 + noise(e.lat, e.lon)) % 1 : 0.35
            ctx.strokeStyle = tone(colours.events)
            ctx.globalAlpha = (1 - ring) * (isRecent ? 0.9 : 0.35) * strength
            ctx.lineWidth = 1.4
            ctx.beginPath()
            ctx.arc(x, y, size + 2 + ring * 13, 0, 7)
            ctx.stroke()
          }
          ctx.globalAlpha = 1
        }

        if (s.layers.satellites) {
          const color = tone(colours.satellites)
          const stamp = satelliteStamp(m.zoom > 3 ? 21 : m.zoom > 1.6 ? 18 : 14, ratio, color, edge)
          const wide = stamp.width / ratio
          ctx.globalAlpha = others
          for (const { sat, at } of spots) {
            if (sat.id === followedId) continue
            const [x, y, depth] = project(at)
            if (isHigh(x, y, depth) && seen(x, y)) ctx.drawImage(stamp, x - wide / 2, y - wide / 2, wide, wide)
          }
          ctx.globalAlpha = 1
          const sat = s.follow?.feed === 'satellites' && s.satellites.find((n) => n.id === s.follow!.id)
          if (sat) {
            if (orbit?.id !== sat.id || time - orbit.at > 20_000) orbit = { id: sat.id, at: time, line: orbitOf(sat, new Date(time)) }
            line(orbit.line, tone(colours.satellites), 1.2, 0.6)
          }
        }
        if (!target) return
        const points = s.follow!.feed === 'flights' ? (s.track?.points ?? []) : []
        if (points.length > 0) {
          const way = points.map(([lat, lon]) => toVec({ lat, lon }))
          line([...way, target], tone(colours.flights), 2.4, 1, true)
          // Where it took off, or where its log begins
          const [x, y, depth] = project(way[0])
          if (depth > 0) {
            feet(way[0], 7, edge)
            feet(way[0], 5, tone(colours.flights))
            say(s.track!.departed ? 'Departure' : 'First seen', x + 12, y, 12, 1, { left: true, bold: true })
          }
        }
        const [x, y, depth] = project(target)
        if (!isHigh(x, y, depth)) return
        const color = tone(colours[s.follow!.feed])
        ctx.strokeStyle = color
        ctx.lineWidth = 1.6
        if (s.follow!.feed === 'satellites') {
          const stamp = satelliteStamp(26, ratio, color, edge)
          const wide = stamp.width / ratio
          ctx.drawImage(stamp, x - wide / 2, y - wide / 2, wide, wide)
          ctx.strokeRect(x - 18, y - 18, 36, 36)
          return
        }
        ctx.strokeStyle = edge
        ctx.lineWidth = 5
        ctx.strokeRect(x - 13, y - 13, 26, 26)
        ctx.strokeStyle = color
        ctx.lineWidth = 1.8
        ctx.strokeRect(x - 13, y - 13, 26, 26)
        ctx.fillStyle = color
        const plane = s.follow!.feed === 'flights' && s.flights.find((f) => f.id === followedId)
        if (plane) {
          const [bx, by] = project(flightAt(plane, time, Math.min(0.03, 20 / v.r)))
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(Math.atan2(y - by, x - bx))
          ctx.beginPath()
          for (const [px, py] of [[9, 0], [-6, -6], [-3, 0], [-6, 6]]) ctx.lineTo(px, py)
          ctx.closePath()
          ctx.strokeStyle = edge
          ctx.lineWidth = 3
          ctx.stroke()
          ctx.fill()
          ctx.restore()
        } else ctx.fillRect(x - 4, y - 4, 8, 8)
      }

      // Live things never rest, so this does not wait for that
      if (!isLive) clearTimeout(patchTimer)
      if (!isLive || !patchTimer) {
        patchTimer = setTimeout(() => {
          patchTimer = undefined
          void loadPatch()
        }, 450)
      }
      canvas.dataset.others = m.others.toFixed(2)
      canvas.dataset.zoom = m.zoom.toFixed(2)
      canvas.dataset.lat = m.center.lat.toFixed(1)
      canvas.dataset.lon = m.center.lon.toFixed(1)
      canvas.dataset.glow = [...glows.values()].filter((g) => g.alpha > 0.5).map((g) => g.shape.name).join()

      const isBusy = m.goal !== null || m.zoomGoal !== null || m.shift !== shift || [...glows.values()].some((g) => (hover?.shape === g.shape ? g.alpha < 1 : true))
      const turns = s.mode === 'map' && !m.free && !m.inside && !s.country && !still && m.zoom === 1
      if (isBusy) frame = requestAnimationFrame(draw)
      // It turns by less than a pixel at a time, so half the frames look the same
      else if (turns) pause = setTimeout(start, s.look === 'ascii' ? 60 : 25)
      else if (isLive || (s.look === 'ascii' && !still)) pause = setTimeout(start, still ? 1000 : isLive ? 33 : 90)
      else if (hover && now - hover.since < HOVER_MS) pause = setTimeout(start, HOVER_MS - (now - hover.since) + 10)
    }

    const cityMark = (c: City, x: number, y: number, alpha: number, text: string, edge: string): void => {
      ctx.globalAlpha = alpha
      ctx.fillStyle = text
      ctx.strokeStyle = edge
      ctx.lineWidth = 1.5
      ctx.beginPath()
      if (c.capital) ctx.rect(x - 3, y - 3, 6, 6)
      else ctx.arc(x, y, 2.6, 0, 7)
      ctx.stroke()
      ctx.fill()
      ctx.globalAlpha = 1
    }
    const vecs = new WeakMap<object, Vec>()
    const vecOf = (o: LatLon): Vec => {
      let at = vecs.get(o)
      if (!at) vecs.set(o, (at = toVec(o)))
      return at
    }
    const shipVec = (s: Ship): Vec => vecOf(s)
    const eventVec = (e: AtlasEvent): Vec => vecOf(e)
    const followedAt = (f: Followed | null, time: number): Vec | null => {
      const s = scene.current
      if (!f || !s.layers[f.feed]) return null
      if (f.feed === 'satellites') return spots.find((p) => p.sat.id === f.id)?.at ?? null
      if (f.feed === 'flights') {
        const plane = s.flights.find((p) => p.id === f.id)
        return plane ? flightAt(plane, time) : null
      }
      const found = (f.feed === 'ships' ? s.ships : s.events).find((p) => p.id === f.id)
      return found ? vecOf(found) : null
    }

    const start = (): void => {
      if (frame || gone) return
      clearTimeout(pause)
      if (performance.now() - last > 200) last = performance.now()
      frame = requestAnimationFrame(draw)
    }

    /* ---- Pointer, wheel and keys ---- */

    const pick = (px: number, py: number): Followed | null => {
      const s = scene.current
      if (s.mode !== 'live') return null
      const v = view()
      const project = projector(v)
      let best: Followed | null = null
      let near = 11
      const look = (feed: FeedId, id: string, at: Vec, bonus = 0): void => {
        const [x, y, depth] = project(at)
        if (depth < 0 && Math.hypot(x - v.x, y - v.y) < v.r) return
        const far = Math.hypot(x - px, y - py) - bonus
        if (far < near) {
          near = far
          best = { feed, id }
        }
      }
      if (s.layers.satellites) for (const p of spots) look('satellites', p.sat.id, p.at, p.sat.id === '25544' ? 5 : 0)
      if (s.layers.events) for (const e of s.events) look('events', e.id, eventVec(e), 2)
      if (s.layers.flights) for (const f of s.flights as Flight[]) look('flights', f.id, flightAt(f, Date.now()))
      if (s.layers.ships) for (const p of s.ships) look('ships', p.id, shipVec(p))
      return best
    }
    /** The country there, or a small one close by that is hard to hit */
    const countryAt = (px: number, py: number): Country | null => {
      const place = placeAt(px, py)
      const hit = (place && shapeAt(place, scene.current.borders)?.country) ?? null
      if (hit || !place) return hit
      const project = projector(view())
      let near = 20
      let best: Country | null = null
      for (const c of COUNTRIES) {
        if (c.area > 30_000) continue
        const [x, y, depth] = project(vecOf(c))
        const far = depth > 0 ? Math.hypot(x - px, y - py) : Infinity
        if (far < near) {
          near = far
          best = c
        }
      }
      return best
    }
    const local = (e: MouseEvent): [number, number] => {
      const box = canvas.getBoundingClientRect()
      return [e.clientX - box.left, e.clientY - box.top]
    }
    const setHover = (shape: Shape | null): void => {
      if (hover?.shape === shape || (!hover && !shape)) return
      hover = shape && { shape, since: performance.now() }
      start()
    }
    const setArea = (area: Area | null): void => {
      if (useAtlas.getState().area?.name !== area?.name) useAtlas.setState({ area })
    }
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      drag = { x: e.clientX, y: e.clientY, moved: false }
    }
    const move = (e: PointerEvent): void => {
      m.inside = true
      if (!drag) {
        const place = placeAt(...local(e))
        setHover(place && shapeAt(place, scene.current.borders))
        setArea(place && areaAt(place, scene.current.borders))
        canvas.style.cursor = countryAt(...local(e)) || pick(...local(e)) ? 'pointer' : ''
        return
      }
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y]
      if (!drag.moved && Math.hypot(dx, dy) < 4) return
      setHover(null)
      setArea(null)
      const turn = 1 / (view().r * RAD)
      m.center = { lat: Math.max(-88, Math.min(88, m.center.lat + dy * turn)), lon: ((m.center.lon - (dx * turn) / Math.max(0.25, Math.cos(m.center.lat * RAD)) + 540) % 360) - 180 }
      m.goal = null
      m.seek = false
      m.free = true
      drag = { x: e.clientX, y: e.clientY, moved: true }
      start()
    }
    const up = (e: PointerEvent): void => {
      const wasClick = drag !== null && !drag.moved
      drag = null
      if (!wasClick || e.type === 'pointercancel') return
      const [x, y] = local(e)
      const mark = marks.find((k) => Math.hypot(k.x - x, k.y - y) < 12)
      if (mark) return openCountry(countryOf(mark.code)!, 'notes')
      const live = pick(x, y)
      if (live) return useAtlas.setState({ follow: live, country: null })
      const country = countryAt(x, y)
      if (country) openCountry(country)
    }
    const leave = (): void => {
      m.inside = false
      setHover(null)
      setArea(null)
      start()
    }
    const setZoom = (zoom: number): number => (m.zoom = Math.max(1, Math.min(MAX_ZOOM, zoom)))
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const at = local(e)
      const before = placeAt(...at)
      m.zoomGoal = null
      m.goal = null
      m.seek = false
      m.free = true
      setZoom(m.zoom * Math.exp(-Math.max(-160, Math.min(160, e.deltaY)) / 420))
      // What is under the pointer stays there
      const after = placeAt(...at)
      if (before && after && m.zoom > 1) {
        m.center = {
          lat: Math.max(-88, Math.min(88, m.center.lat + before.lat - after.lat)),
          lon: m.center.lon + ((before.lon - after.lon + 540) % 360) - 180
        }
      }
      start()
    }
    const aim = (place: LatLon, zoom = m.zoom): void => {
      m.zoomGoal = Math.max(1, Math.min(MAX_ZOOM, zoom))
      m.goal = centreFor(place)
      m.seek = false
      m.free = true
      start()
    }
    const recentre = (): void => {
      m.seek = true
      m.free = true
      start()
    }
    const key = (e: KeyboardEvent): void => {
      const step = 60 / (view().r * RAD)
      const by: Record<string, [number, number]> = { ArrowLeft: [0, -step], ArrowRight: [0, step], ArrowUp: [step, 0], ArrowDown: [-step, 0] }
      if (by[e.key]) {
        m.seek = false
        m.free = true
        m.goal = { lat: Math.max(-85, Math.min(85, (m.goal ?? m.center).lat + by[e.key][0])), lon: (m.goal ?? m.center).lon + by[e.key][1] }
      } else if (e.key === '+' || e.key === '=') m.zoomGoal = Math.min(MAX_ZOOM, (m.zoomGoal ?? m.zoom) * 1.5)
      else if (e.key === '-') m.zoomGoal = Math.max(1, (m.zoomGoal ?? m.zoom) / 1.5)
      else return
      e.preventDefault()
      start()
    }
    globe.current = {
      wake: start,
      aim,
      follow: recentre,
      heat: () => {
        const { heat, cyber: isCyber, look } = scene.current
        if (heat) skin?.setHeat(heatImage(heat, isCyber && look !== 'satellite'))
        start()
      }
    }
    controls.current = {
      zoomBy: (factor) => {
        m.zoomGoal = Math.max(1, Math.min(MAX_ZOOM, (m.zoomGoal ?? m.zoom) * factor))
        start()
      },
      reset: () => {
        m.zoomGoal = 1
        m.free = false
        m.seek = false
        m.goal = { lat: 18, lon: m.center.lon }
        start()
      },
      show: aim,
      recentre
    }
    globe.current.heat()
    const open = scene.current.country
    if (open) aim(open, zoomFor(open))

    const observer = new ResizeObserver(start)
    observer.observe(canvas)
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('wheel', wheel, { passive: false })
    canvas.addEventListener('keydown', key)
    return () => {
      gone = true
      observer.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(pause)
      clearTimeout(patchTimer)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('keydown', key)
      globe.current = null
      controls.current = null
      // Only once the canvases are out of the page, as React can start a page twice on the same ones
      setTimeout(() => {
        if (canvas.isConnected) return
        skin?.free()
        borderLines?.free()
      })
    }
  }, [])

  const label = useMemo(() => (state.country ? `Globe, showing ${state.country.name}` : 'Globe. Turn it with the arrow keys and zoom with plus and minus.'), [state.country])
  return (
    <>
      <canvas ref={back} aria-hidden="true" className="at-canvas" />
      <canvas ref={picture} aria-hidden="true" className="at-canvas" />
      <canvas ref={middle} aria-hidden="true" className="at-canvas" />
      <canvas ref={ref} role="application" tabIndex={0} aria-label={label} className="at-canvas at-globe" />
    </>
  )
}
