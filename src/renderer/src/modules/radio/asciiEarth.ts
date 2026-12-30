/** The ASCII style of the globe: the Earth, lit from one side, made of characters. */
import land from 'world-atlas/land-110m.json'
import { glyphMasks, RAMP } from '@/modules/graph/ascii'
import { noise } from '@/theme/cyber'
import type { View } from './globeDrawing'

/** Everything as #rrggbb */
export interface EarthColours {
  sea: string
  land: string
  desert: string
  ice: string
  /** Cities on the night side */
  city: string
  air: string
  /** The strongest parts lean towards this: light on a dark page, dark on a light one */
  text: string
}

const RAD = Math.PI / 180
const W = 1080
const H = 540
const [SEA, LAND, DESERT, ICE, CITY, AIR, MOON] = [0, 1, 2, 3, 4, 5, 6]

// Middle and half size, in degrees: lat, lon, height, width
const DESERTS = [
  [23, 8, 9, 24], [22, 46, 10, 11], [31, 60, 6, 9], [42, 62, 5, 9], [40, 84, 4, 10], [43, 105, 4, 10], [-25, 131, 8, 13],
  [-23, 19, 7, 5], [35, -112, 6, 6], [27, -105, 5, 4], [-22, -69, 7, 2], [-45, -69, 6, 3], [6, 46, 5, 4]
]
const CITIES = [
  [51.5, 0], [48.9, 2.3], [50.9, 5], [52.5, 13.4], [40.4, -3.7], [41.4, 2.2], [45.5, 9.2], [41.9, 12.5], [48.2, 16.4], [52.2, 21],
  [55.8, 37.6], [59.9, 30.3], [59.3, 18], [50.4, 30.5], [44.4, 26.1], [41, 29], [38, 23.7], [30, 31.2], [32, 35], [24.7, 46.7],
  [25.2, 55.3], [35.7, 51.4], [33.3, 44.4], [24.9, 67], [31.5, 74.3], [28.6, 77.2], [26.8, 81], [19, 72.9], [13, 77.6], [17.4, 78.5],
  [13, 80.3], [22.6, 88.4], [23.8, 90.4], [13.7, 100.5], [21, 105.8], [10.8, 106.7], [3.1, 101.7], [1.3, 103.8], [-6.2, 106.8], [-7.3, 112.7],
  [14.6, 121], [22.5, 114], [25, 121.5], [31.2, 121.5], [30.6, 114.3], [29.6, 106.5], [34.3, 109], [39.9, 116.4], [41.8, 123.4], [37.5, 127],
  [35.7, 139.7], [34.7, 135.5], [43, 141.3], [-33.9, 151.2], [-37.8, 145], [-27.5, 153], [-32, 115.9], [-36.8, 174.8], [6.5, 3.4], [5.6, -0.2],
  [14.7, -17.4], [33.6, -7.6], [36.8, 3], [36.8, 10.2], [9, 38.7], [-1.3, 36.8], [-6.8, 39.3], [-4.3, 15.3], [-8.8, 13.2], [-26.2, 28],
  [-33.9, 18.4], [-29.9, 31], [40.7, -74], [42.4, -71], [39, -77], [43.7, -79.4], [45.5, -73.6], [41.9, -87.6], [42.3, -83], [33.7, -84.4],
  [25.8, -80.2], [29.8, -95.4], [32.8, -96.8], [39.7, -105], [33.4, -112], [34, -118.2], [37.8, -122.4], [47.6, -122.3], [19.4, -99.1], [20.7, -103.3],
  [23.1, -82.4], [14.6, -90.5], [4.7, -74.1], [10.5, -66.9], [-0.2, -78.5], [-12, -77], [-23.5, -46.6], [-22.9, -43.2], [-19.9, -43.9], [-12.9, -38.5],
  [-8, -34.9], [-3.7, -38.5], [-15.8, -47.9], [-34.6, -58.4], [-33.4, -70.6], [55, 82.9], [56.8, 60.6], [43.2, 76.9]
]

interface Earth {
  kind: Uint8Array
  /** Soft patches of cloud and depth, 0 to 255 */
  patch: Uint8Array
  city: Uint8Array
}
let earth: Earth | null = null

/** A flat map of what is where. Made the first time an ASCII globe is shown. */
function getEarth(): Earth {
  if (earth) return earth
  const { scale, translate } = land.transform
  const arcs = land.arcs.map((arc) => {
    let x = 0
    let y = 0
    return arc.map(([dx, dy]) => {
      x += dx
      y += dy
      return [((x * scale[0] + translate[0] + 180) / 360) * W, ((90 - y * scale[1] - translate[1]) / 180) * H]
    })
  })
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const path = new Path2D()
  for (const shape of land.objects.land.geometries) {
    for (const ring of (shape.arcs as number[][][]).flat()) {
      const points = ring.flatMap((i) => (i < 0 ? [...arcs[~i]].reverse() : arcs[i]))
      // Land across the date line goes on past the edge of the map. The bottom edge is Antarctica's.
      let turn = 0
      const whole = points.map(([x, y], i) => {
        const from = points[i - 1]
        if (from && Math.abs(x - from[0]) > W / 2 && y < H * 0.99) turn += x > from[0] ? -W : W
        return [x + turn, y]
      })
      for (const shift of [-W, 0, W]) {
        whole.forEach(([x, y], i) => (i === 0 ? path.moveTo(x + shift, y) : path.lineTo(x + shift, y)))
        path.closePath()
      }
    }
  }
  ctx.fill(path, 'evenodd')
  const { data } = ctx.getImageData(0, 0, W, H)

  const made: Earth = { kind: new Uint8Array(W * H), patch: new Uint8Array(W * H), city: new Uint8Array(W * H) }
  for (let y = 0; y < H; y++) {
    const lat = 90 - ((y + 0.5) / H) * 180
    const p = lat * RAD
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const lon = ((x + 0.5) / W) * 360 - 180
      const l = lon * RAD
      // Whole turns around the globe, so that the patches meet at the date line
      const wide = Math.sin(5 * l + 2.2 * Math.sin(6 * p)) * Math.cos(8 * p + 1.6 * Math.sin(3 * l))
      const fine = Math.sin(17 * l + 3 * Math.sin(11 * p)) * Math.cos(21 * p + 2 * Math.sin(9 * l))
      made.patch[i] = 127 + 85 * wide + 42 * fine
      if (data[i * 4 + 3] < 128) {
        made.kind[i] = lat > 80 + 4 * wide ? ICE : SEA
        continue
      }
      const greenland = lat > 60 && lon > -56 && lon < -20
      const ragged = 1 + 0.25 * wide + 0.2 * fine
      if (lat < -60 || greenland || lat > 74 + 4 * fine) made.kind[i] = ICE
      else if (DESERTS.some(([a, b, h, w]) => ((lat - a) / h) ** 2 + ((lon - b) / w) ** 2 < ragged)) made.kind[i] = DESERT
      else made.kind[i] = LAND
    }
  }
  // Each city, with smaller towns scattered around it
  CITIES.forEach(([lat, lon], n) => {
    for (let t = 0; t < 16; t++) {
      const away = t === 0 ? 0 : 1 + 5 * noise(n, t, 31)
      const turn = 6.28 * noise(n, t, 32)
      const cx = ((lon + away * Math.cos(turn) + 180) / 360) * W
      const cy = ((90 - lat - away * 0.7 * Math.sin(turn)) / 180) * H
      const power = t === 0 ? 255 : 60 + 150 * noise(n, t, 33)
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const y = Math.round(cy) + dy
          const i = y * W + ((Math.round(cx) + dx + W) % W)
          if (y < 0 || y >= H || made.kind[i] === SEA) continue
          made.city[i] = Math.max(made.city[i], power * Math.exp(-(dx * dx + dy * dy) / 4))
        }
      }
    }
  })
  return (earth = made)
}

/** Where the sunlight comes from, as seen by the viewer: right, up, towards */
const SUN = [-0.6, 0.34, 0.724]

export interface EarthScene {
  view: View
  width: number
  height: number
  dpr: number
  colours: EarthColours
  small: boolean
  /** The air glows the same all the way around, not only on the sunlit side */
  evenGlow?: boolean
  /** In seconds, for twinkling */
  time: number
  /** Another colour for a place on the globe, in degrees, as red, green and blue */
  colourAt?: (lat: number, lon: number) => number[]
}

/** Draws the globe with its surroundings, on whatever is already there */
export function createAsciiEarth(): (ctx: CanvasRenderingContext2D, scene: EarthScene) => void {
  const sheet = document.createElement('canvas')
  const sheetCtx = sheet.getContext('2d')!
  let size = ''
  let cw = 0
  let ch = 0
  let masks = new Uint8Array()
  let image = new ImageData(1, 1)
  let pixels = new Uint32Array()

  return (ctx, { view, width, height, dpr, colours, small, evenGlow, time, colourAt }) => {
    const map = getEarth()
    const wanted = `${width}x${height}@${dpr}${small}`
    if (size !== wanted) {
      size = wanted
      cw = Math.max(3, Math.round((small ? 3 : 4) * dpr))
      ch = Math.max(5, Math.round((small ? 5 : 7) * dpr))
      masks = glyphMasks(cw, ch)
      sheet.width = Math.max(1, Math.round(width * dpr))
      sheet.height = Math.max(1, Math.round(height * dpr))
      image = new ImageData(sheet.width, sheet.height)
      pixels = new Uint32Array(image.data.buffer)
    }
    pixels.fill(0)
    const w = image.width
    const h = image.height
    const rgb = (c: string): number[] => [1, 3, 5].map((at) => parseInt(c.trim().slice(at, at + 2), 16))
    const text = rgb(colours.text)
    // In the order of the kinds above
    const inks = [colours.sea, colours.land, colours.desert, colours.ice, colours.city, colours.air, colours.text].map(rgb)

    const put = (c: number, r: number, strength: number, kind: number, ink = inks[kind]): void => {
      const s = Math.min(1, strength)
      const g = Math.max(0, Math.min(RAMP.length - 1, Math.round(s ** 0.8 * (RAMP.length - 1) + (noise(c, r, 9) - 0.5) * 1.6)))
      const white = 0.8 * Math.max(0, (s - 0.62) / 0.38) ** 1.3
      const [red, green, blue] = ink.map((v, i) => v + (text[i] - v) * white)
      const color = (blue << 16) | (green << 8) | red
      const solid = 0.35 + 0.65 * Math.min(1, s / 0.55)
      const x0 = c * cw
      const xEnd = Math.min(cw, w - x0)
      const yEnd = Math.min(ch, h - r * ch)
      for (let y = 0; y < yEnd; y++) {
        let m = (g * ch + y) * cw
        let p = (r * ch + y) * w + x0
        for (let x = 0; x < xEnd; x++, m++, p++) if (masks[m] > 0) pixels[p] = ((masks[m] * solid) << 24) | color
      }
    }

    const { center, r: R } = view
    const [cl, sl] = [Math.cos(center.lon * RAD), Math.sin(center.lon * RAD)]
    const [cp, sp] = [Math.cos(center.lat * RAD), Math.sin(center.lat * RAD)]
    // Beside the globe where there is room, or else in the corner above it
    const moon = [
      { x: view.x + R * 1.5, y: view.y - R * 0.12, r: R * 0.16 },
      { x: view.x + R * 0.86, y: view.y - R * 0.86, r: R * 0.1 }
    ].find((m) => !small && m.x + m.r < width - 6 && m.y - m.r > 30)

    for (let r = 0; r * ch < h; r++) {
      const py = ((r + 0.5) * ch) / dpr
      const up = (view.y - py) / R
      for (let c = 0; c * cw < w; c++) {
        const px = ((c + 0.5) * cw) / dpr
        const right = (px - view.x) / R
        const far = right * right + up * up
        if (far >= 1) {
          const out = Math.sqrt(far) - 1
          const lit = evenGlow ? 0.85 : 0.55 + 0.45 * ((right * SUN[0] + up * SUN[1]) / (1 + out) / 0.69)
          const air = 0.5 * lit * (1 - out / (evenGlow ? 0.14 : 0.1))
          if (air > 0.07) {
            put(c, r, air, AIR)
            continue
          }
          if (small) continue
          if (moon) {
            const mx = (px - moon.x) / moon.r
            const my = (moon.y - py) / moon.r
            const mz = 1 - mx * mx - my * my
            if (mz > 0) {
              const light = Math.max(0, mx * SUN[0] + my * SUN[1] + Math.sqrt(mz) * SUN[2])
              const crater = Math.sin(mx * 7 + 2 * Math.sin(my * 5)) * Math.cos(my * 8 + mx * 3)
              put(c, r, 0.08 + 0.62 * light + 0.1 * crater * light, MOON)
              continue
            }
          }
          const chance = noise(c, r, 41)
          if (chance > 0.9935) {
            const twinkle = 0.75 + 0.25 * Math.sin(time * 1.4 + 6.28 * noise(r, c, 42))
            put(c, r, (0.12 + 0.6 * noise(r, c, 43) ** 3) * twinkle, noise(c, r, 44) > 0.6 ? AIR : MOON)
          }
          continue
        }
        const depth = Math.sqrt(1 - far)
        const front = depth * cp - up * sp
        const z = depth * sp + up * cp
        const lon = Math.atan2(front * sl + right * cl, front * cl - right * sl)
        const lat = Math.asin(Math.max(-1, Math.min(1, z)))
        const i = Math.min(H - 1, Math.floor((0.5 - lat / Math.PI) * H)) * W + (Math.floor((lon / (2 * Math.PI) + 0.5) * W) % W)
        const kind = map.kind[i]
        const patch = map.patch[i] / 255
        const day = Math.max(0, Math.min(1, (right * SUN[0] + up * SUN[1] + depth * SUN[2] + 0.12) / 0.8))
        const base = [0.27 + 0.23 * patch, 0.6 + 0.24 * patch, 0.72 + 0.18 * patch, 0.82 + 0.16 * patch][kind]
        const night = kind === SEA ? 0.05 : 0.17
        let strength = night + (base - night) * day
        // The air glows along the sunlit edge
        const rim = (1 - depth) ** 3 * 0.45 * (evenGlow ? 0.85 : 0.25 + 0.75 * day)
        if (!colourAt && kind === SEA && rim > strength * 0.6) {
          put(c, r, strength + rim, AIR)
          continue
        }
        strength += rim * 0.5
        if (colourAt) {
          put(c, r, Math.max(0.42, strength) + 0.12, kind, colourAt(lat / RAD, lon / RAD))
          continue
        }
        const city = (map.city[i] / 255) * (1 - Math.min(1, day * 2.4))
        if (city > 0.12) put(c, r, 0.3 + 0.6 * city * (0.9 + 0.1 * Math.sin(time * 2 + 6.28 * noise(c, r, 45))), CITY)
        else put(c, r, strength, kind)
      }
    }
    sheetCtx.putImageData(image, 0, 0)
    ctx.drawImage(sheet, 0, 0, w / dpr, h / dpr)
  }
}
