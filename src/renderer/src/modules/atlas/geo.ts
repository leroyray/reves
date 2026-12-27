import far from 'world-atlas/countries-110m.json'
import { angle, toVec, type LatLon, type Vec } from '@/modules/radio/globeDrawing'
import cityList from './data/cities.json'
import countryList from './data/countries.json'

/** Countries, borders and cities. Shapes are from Natural Earth, city data from GeoNames. */

export interface Country {
  id: string
  code: string
  iso3: string
  name: string
  official: string
  capital: string[]
  region: string
  subregion: string
  languages: string[]
  currencies: string[]
  lat: number
  lon: number
  /** Square kilometres */
  area: number
  independent: boolean
  factbook: string | null
  /** Its article on Wikipedia */
  article: string
}
export const COUNTRIES = countryList as Country[]
const byId = new Map(COUNTRIES.map((c) => [c.id, c]))
const byCode = new Map(COUNTRIES.map((c) => [c.code, c]))
export const countryOf = (code: string | null): Country | undefined => byCode.get(code ?? '')

const flags = import.meta.glob<string>('../../../../../node_modules/flag-icons/flags/4x3/[a-z][a-z].svg', { query: '?url', import: 'default', eager: true })
export const flagOf = (code: string): string | undefined => flags[`../../../../../node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`]

export interface City {
  name: string
  country: string
  /** In thousands */
  people: number
  capital: boolean
  lat: number
  lon: number
  at: Vec
}
export const CITIES: City[] = (cityList as unknown as Array<[string, string, number, number, number, number]>).map(([name, country, lat, lon, people, capital]) => ({
  name, country, lat, lon, people, capital: capital === 1, at: toVec({ lat, lon })
}))

/** The cities with a temperature on the weather map: large ones, and no two close together */
export const WEATHER_CITIES: City[] = []
for (const city of [...CITIES.filter((c) => c.capital && c.people > 300), ...CITIES]) {
  if (WEATHER_CITIES.length === 170) break
  if (WEATHER_CITIES.every((c) => angle(c.at, city.at) > 0.075)) WEATHER_CITIES.push(city)
}

export interface Line {
  points: Vec[]
  /** The middle, and how far the line reaches from it */
  middle: Vec
  reach: number
}
export interface Shape {
  name: string
  country: Country | null
  /** Outlines of each part: the edge, then the holes */
  parts: Array<{ rings: Vec[][]; flat: number[][][]; box: [number, number, number, number]; middle: Vec; reach: number }>
}
export interface WorldMap {
  lines: Line[]
  shapes: Shape[]
}

function around(points: Vec[]): { middle: Vec; reach: number } {
  const sum: Vec = [0, 0, 0]
  for (const p of points) for (let i = 0; i < 3; i++) sum[i] += p[i]
  const length = Math.hypot(...sum) || 1
  const middle: Vec = [sum[0] / length, sum[1] / length, sum[2] / length]
  return { middle, reach: Math.max(...points.map((p) => angle(p, middle))) }
}

function decode(topology: any): WorldMap {
  const { scale, translate } = topology.transform
  const arcs: number[][][] = topology.arcs.map((arc: number[][]) => {
    let x = 0
    let y = 0
    return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]])
  })
  const vecs = arcs.map((arc) => arc.map(([lon, lat]) => toVec({ lat, lon })))
  const lines = arcs.flatMap((arc, i) => {
    // The edges of the flat map are not borders
    const pieces: Vec[][] = [[]]
    arc.forEach(([lon, lat], n) => {
      const isEdge = (p?: number[]): boolean => p !== undefined && (Math.abs(p[0]) > 179.9 || p[1] < -89)
      if (isEdge([lon, lat]) && isEdge(arc[n - 1])) pieces.push([])
      pieces[pieces.length - 1].push(vecs[i][n])
    })
    return pieces.filter((p) => p.length > 1).map((points) => ({ points, ...around(points) }))
  })
  const join = <T>(from: T[][], ring: number[]): T[] => ring.flatMap((i, n) => (i < 0 ? [...from[~i]].reverse() : from[i]).slice(n > 0 ? 1 : 0))
  const shapes = topology.objects.countries.geometries.map((g: any): Shape => {
    const polygons: number[][][] = g.type === 'Polygon' ? [g.arcs] : (g.arcs ?? [])
    return {
      name: g.properties.name,
      country: byId.get(g.id) ?? byId.get(g.properties.name) ?? null,
      parts: polygons.map((polygon) => {
        const flat = polygon.map((ring) => {
          // Land across the date line goes on past the edge of the map
          let turn = 0
          const points = join(arcs, ring)
          return points.map(([lon, lat], i) => {
            const from = points[i - 1]
            if (from && Math.abs(lon - from[0]) > 180 && lat > -89) turn += lon > from[0] ? -360 : 360
            return [lon + turn, lat]
          })
        })
        const rings = polygon.map((ring) => join(vecs, ring))
        const [xs, ys] = [flat[0].map((p) => p[0]), flat[0].map((p) => p[1])]
        return { rings, flat, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], ...around(rings[0]) }
      })
    }
  })
  return { lines, shapes }
}

let coarse: WorldMap | null = null
let fine: WorldMap | null = null
export const coarseMap = (): WorldMap => (coarse ??= decode(far))
export const fineMap = (): WorldMap | null => fine
/** The detailed map is larger, so it comes a moment later */
export async function loadFineMap(): Promise<void> {
  fine ??= decode((await import('world-atlas/countries-50m.json')).default)
}

const isIn = (ring: number[][], x: number, y: number): boolean => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i]
    const [c, d] = ring[j]
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside
  }
  return inside
}

export function shapeAt({ lat, lon: east }: LatLon): Shape | null {
  return (
    (fine ?? coarseMap()).shapes.find((s) =>
      s.parts.some(({ box, flat }) => [east, east - 360, east + 360].some((lon) => lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3] && isIn(flat[0], lon, lat) && !flat.slice(1).some((hole) => isIn(hole, lon, lat))))
    ) ?? null
  )
}
const shapeCache = new Map<string, Shape | undefined>()
export function shapeOf(code: string): Shape | undefined {
  const key = `${code}${fine ? 1 : 0}`
  if (!shapeCache.has(key)) shapeCache.set(key, (fine ?? coarseMap()).shapes.find((s) => s.country?.code === code))
  return shapeCache.get(key)
}

/** How far to zoom in so that a country fills a good part of the picture */
export function zoomFor(c: Country): number {
  return Math.max(1.5, Math.min(14, 9000 / (Math.sqrt(c.area || 100) + 650)))
}

export const CONTINENTS = [
  ['North America', 47, -101], ['South America', -12, -58], ['Europe', 51, 17], ['Africa', 7, 20], ['Asia', 47, 90], ['Oceania', -25, 134], ['Antarctica', -82, 20]
].map(([name, lat, lon]) => ({ name: name as string, at: toVec({ lat: lat as number, lon: lon as number }) }))
export const OCEANS = [
  ['North Atlantic Ocean', 31, -42], ['South Atlantic Ocean', -27, -14], ['North Pacific Ocean', 28, -160], ['South Pacific Ocean', -30, -122], ['Indian Ocean', -20, 78], ['Arctic Ocean', 86, 0], ['Southern Ocean', -61, 100]
].map(([name, lat, lon]) => ({ name: name as string, at: toVec({ lat: lat as number, lon: lon as number }) }))
