import { toVec, type LatLon } from '@/modules/radio/globeDrawing'
import { WEATHER_CITIES } from './geo'

/** The weather map: temperatures measured on a grid and in cities, blended into one picture */

const LAT_STEP = 10
const LON_STEP = 15
const ROWS = 17
const COLUMNS = 24
const GRID: Array<[number, number]> = []
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLUMNS; c++) GRID.push([80 - r * LAT_STEP, -180 + c * LON_STEP])
export const WEATHER_POINTS: Array<[number, number]> = [...GRID, ...WEATHER_CITIES.map((c): [number, number] => [c.lat, c.lon])]

export type Reading = [temperature: number, code: number, isDay: number]
export interface HeatMap {
  /** For each degree of the globe, from the top left */
  degrees: Float32Array
  cities: Reading[]
}
const W = 360
const H = 180

export function blend(readings: Reading[]): HeatMap {
  const grid = readings.slice(0, GRID.length).map((r) => r[0])
  const cities = readings.slice(GRID.length)
  const ease = (t: number): number => t * t * (3 - 2 * t)
  const fromGrid = (lat: number, lon: number): number => {
    const y = Math.max(0, Math.min(ROWS - 1.0001, (80 - lat) / LAT_STEP))
    const x = (lon + 180) / LON_STEP
    const [r, c] = [Math.floor(y), Math.floor(x)]
    const [v, u] = [ease(y - r), ease(x - c)]
    const get = (row: number, column: number): number => grid[row * COLUMNS + ((column + COLUMNS) % COLUMNS)]
    return (get(r, c) * (1 - u) + get(r, c + 1) * u) * (1 - v) + (get(r + 1, c) * (1 - u) + get(r + 1, c + 1) * u) * v
  }
  const sum = new Float32Array(W * H)
  const weight = new Float32Array(W * H)
  // Cities are more exact than the grid, so the picture leans to them nearby
  cities.forEach(([temperature], i) => {
    const { lat, lon } = WEATHER_CITIES[i]
    const off = temperature - fromGrid(lat, lon)
    const wide = 1 / Math.max(0.2, Math.cos((lat * Math.PI) / 180))
    for (let dy = -12; dy <= 12; dy++) {
      const row = Math.round(89.5 - lat) + dy
      if (row < 0 || row >= H) continue
      for (let dx = -Math.ceil(12 * wide); dx <= 12 * wide; dx++) {
        const near = Math.exp(-(dy * dy + (dx / wide) ** 2) / 32)
        const at = row * W + ((Math.floor(lon + 180) + dx + W * 2) % W)
        sum[at] += off * near
        weight[at] += near
      }
    }
  })
  const degrees = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x
    degrees[i] = fromGrid(89.5 - y, x - 179.5) + sum[i] / Math.max(1, weight[i])
  }
  return { degrees, cities }
}

export const heatAt = (map: HeatMap, { lat, lon }: LatLon): number => map.degrees[Math.min(H - 1, Math.max(0, Math.floor(90 - lat))) * W + (Math.floor(lon + 540) % W)]

type Stop = [number, [number, number, number]]
const REAL: Stop[] = [[-40, [205, 190, 220]], [-25, [150, 110, 185]], [-12, [86, 62, 150]], [-2, [52, 66, 150]], [5, [62, 104, 178]], [11, [98, 148, 190]], [16, [190, 196, 130]], [21, [238, 200, 70]], [27, [240, 150, 45]], [33, [220, 78, 32]], [40, [150, 25, 25]], [48, [80, 10, 25]]]
const NEON: Stop[] = [[-40, [225, 215, 255]], [-20, [127, 147, 255]], [-5, [96, 84, 230]], [6, [146, 80, 235]], [16, [214, 92, 220]], [25, [255, 120, 180]], [33, [255, 180, 140]], [42, [255, 224, 150]]]

export function heatColour(t: number, neon: boolean): [number, number, number] {
  const stops = neon ? NEON : REAL
  const n = stops.findIndex(([at]) => at >= t)
  if (n === 0) return stops[0][1]
  if (n < 0) return stops[stops.length - 1][1]
  const [[a, from], [b, to]] = [stops[n - 1], stops[n]]
  return from.map((v, i) => Math.round(v + ((to[i] - v) * (t - a)) / (b - a))) as [number, number, number]
}
export function heatImage(map: HeatMap, neon: boolean): ImageData {
  const image = new ImageData(W, H)
  map.degrees.forEach((t, i) => image.data.set([...heatColour(t, neon), 255], i * 4))
  return image
}
export const legend = (neon: boolean): string =>
  `linear-gradient(90deg, ${Array.from({ length: 19 }, (_, i) => `rgb(${heatColour(-40 + i * 5, neon).join()})`).join()})`

export type Sky = 'sun' | 'moon' | 'part' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm'
export function skyOf([, code, isDay]: Reading): Sky {
  if (code <= 1) return isDay ? 'sun' : 'moon'
  if (code === 2) return isDay ? 'part' : 'cloud'
  if (code === 3) return 'cloud'
  if (code < 50) return 'fog'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  return code >= 95 ? 'storm' : 'rain'
}

const CLOUD = new Path2D('M17.5 17H8a6 6 0 1 1 5.75-7.7A4 4 0 1 1 17.5 17Z')
/** A small weather sign, 20 by 20 */
export function drawSky(ctx: CanvasRenderingContext2D, sky: Sky, x: number, y: number, ink: string, sun: string): void {
  ctx.save()
  ctx.translate(x - 10, y - 10)
  ctx.lineWidth = 1.8
  ctx.lineCap = 'round'
  if (sky === 'sun' || sky === 'part') {
    const [cx, cy, r] = sky === 'sun' ? [10, 10, 4] : [14, 6, 3]
    ctx.fillStyle = ctx.strokeStyle = sun
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, 7)
    ctx.fill()
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const [a, b] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]
      ctx.moveTo(cx + a * (r + 2), cy + b * (r + 2))
      ctx.lineTo(cx + a * (r + 3.6), cy + b * (r + 3.6))
    }
    ctx.stroke()
  }
  ctx.fillStyle = ctx.strokeStyle = ink
  if (sky === 'moon') {
    ctx.beginPath()
    ctx.arc(10, 10, 5.5, 0.4, 4.3)
    ctx.arc(13, 7.6, 4.6, 3.6, 1.2, true)
    ctx.fill()
  } else if (sky !== 'sun') {
    ctx.save()
    ctx.translate(-0.5, sky === 'part' || sky === 'cloud' ? 0.5 : -3)
    ctx.scale(0.92, 0.92)
    ctx.fill(CLOUD)
    ctx.restore()
    ctx.beginPath()
    if (sky === 'rain') for (const dx of [6, 10, 14]) (ctx.moveTo(dx, 14.5), ctx.lineTo(dx - 1.5, 18))
    if (sky === 'snow') for (const dx of [5, 10, 15]) (ctx.moveTo(dx, 15.5), ctx.lineTo(dx, 15.6), ctx.moveTo(dx - 1, 18.5), ctx.lineTo(dx - 1, 18.6))
    if (sky === 'fog') for (const dy of [15.5, 18.5]) (ctx.moveTo(4, dy), ctx.lineTo(16, dy))
    if (sky === 'storm') (ctx.moveTo(11, 13), ctx.lineTo(8.5, 16), ctx.lineTo(11.5, 16), ctx.lineTo(9, 19.5))
    ctx.strokeStyle = sky === 'storm' ? sun : ink
    ctx.stroke()
  }
  ctx.restore()
}
export const cityVec = WEATHER_CITIES.map((c) => toVec(c))
