import { angle, toVec, type LatLon, type Vec } from '@/modules/radio/globeDrawing'
import cityList from './data/cities.json'
import countryList from './data/countries.json'
// Both maps are made by scripts/make-atlas-maps.mjs, so that borders do not change while zooming
import far from './data/far-map.json'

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

/** Whose borders the map shows: who holds a place now, that with disputed borders dashed, or India's official map */
export type Borders = 'control' | 'marked' | 'india'
const BORDERS: Borders[] = ['control', 'marked', 'india']

export interface Line {
  points: Vec[]
  /** How each setting draws it: not at all, as a line or dashed */
  style: Record<Borders, 'none' | 'line' | 'dashed'>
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
/** A place that more than one country claims */
export interface Area {
  name: string
  /** Who holds it. Null when it governs itself. */
  holder: string | null
  claims: string[]
  /** Whether India's official map shows it as undisputed */
  indian: boolean
  parts: Shape['parts']
}
export interface WorldMap {
  lines: Line[]
  shapes: Shape[]
  /** The countries as on India's official map */
  indian: Shape[]
  areas: Area[]
}

function around(points: Vec[]): { middle: Vec; reach: number } {
  const sum: Vec = [0, 0, 0]
  for (const p of points) for (let i = 0; i < 3; i++) sum[i] += p[i]
  const length = Math.hypot(...sum) || 1
  const middle: Vec = [sum[0] / length, sum[1] / length, sum[2] / length]
  return { middle, reach: Math.max(...points.map((p) => angle(p, middle))) }
}

/** Territories that the map data draws as part of another country, though they have a page of their own */
const OVERSEAS: Array<[of: string, code: string, box: [west: number, south: number, east: number, north: number]]> = [
  ['France', 'GF', [-55, 1, -51, 6]],
  ['France', 'MQ', [-61.3, 14.2, -60.7, 15]],
  ['France', 'GP', [-62, 15.7, -60.9, 16.6]],
  ['France', 'RE', [55, -21.5, 56, -20.8]],
  ['France', 'YT', [44.9, -13.1, 45.4, -12.6]],
  ['Netherlands', 'BQ', [-68.6, 11.9, -62.8, 17.8]],
  ['Norway', 'SJ', [-10, 70, 35, 81]],
  ['New Zealand', 'TK', [-173, -10, -171, -8]],
  ['Indian Ocean Ter.', 'CX', [105, -11, 106, -10]],
  ['Indian Ocean Ter.', 'CC', [96, -13, 97, -11]]
]
/** Norway's own coast reaches as far north as Jan Mayen, so its part must lie well away from it */
const isOverseas = (code: string, [west, south, east, north]: number[], box: number[]): boolean =>
  west >= box[0] && south >= box[1] && east <= box[2] && north <= box[3] && (code !== 'SJ' || south > 73 || east < 0)

function separate(shapes: Shape[]): Shape[] {
  return shapes.flatMap((shape) => {
    const own = OVERSEAS.filter(([of]) => of === shape.name)
    if (own.length === 0) return [shape]
    let rest = shape.parts
    const split = own.flatMap(([, code, box]): Shape[] => {
      const country = byCode.get(code)
      const parts = rest.filter((p) => isOverseas(code, p.box, box))
      if (!country || parts.length === 0) return []
      rest = rest.filter((p) => !parts.includes(p))
      return [{ name: country.name, country, parts }]
    })
    return [...(rest.length > 0 ? [{ ...shape, parts: rest }] : []), ...split]
  })
}

function decode(topology: any): WorldMap {
  const { scale, translate } = topology.transform
  const arcs: number[][][] = topology.arcs.map((arc: number[][]) => {
    let x = 0
    let y = 0
    return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]])
  })
  const vecs = arcs.map((arc) => arc.map(([lon, lat]) => toVec({ lat, lon })))
  const lines = arcs.flatMap((arc, i): Line[] => {
    const style = Object.fromEntries(BORDERS.map((b, n) => [b, (['none', 'line', 'dashed'] as const)[Number(topology.styles[i][n])]])) as Line['style']
    // The edges of the flat map are not borders
    const pieces: Vec[][] = [[]]
    arc.forEach(([lon, lat], n) => {
      const isEdge = (p?: number[]): boolean => p !== undefined && (Math.abs(p[0]) > 179.9 || p[1] < -89)
      if (isEdge([lon, lat]) && isEdge(arc[n - 1])) pieces.push([])
      pieces[pieces.length - 1].push(vecs[i][n])
    })
    return pieces.filter((p) => p.length > 1).map((points) => ({ points, style, ...around(points) }))
  })
  const join = <T>(from: T[][], ring: number[]): T[] => ring.flatMap((i, n) => (i < 0 ? [...from[~i]].reverse() : from[i]).slice(n > 0 ? 1 : 0))
  const partsOf = (polygons: number[][][]): Shape['parts'] => polygons.map((polygon) => {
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
  const { countries, india, areas } = topology.objects
  const shapes = separate(countries.geometries.map((g: any): Shape => ({
    name: g.properties.name,
    country: byId.get(g.id) ?? byId.get(g.properties.name) ?? null,
    parts: partsOf(g.arcs)
  })))
  return {
    lines,
    shapes,
    indian: shapes.filter((s) => s.name !== 'Siachen Glacier').map((s) => (india[s.name] ? { ...s, parts: partsOf(india[s.name]) } : s)),
    areas: areas.map((a: any): Area => ({ ...a, parts: partsOf(a.arcs) }))
  }
}

let coarse: WorldMap | null = null
let fine: WorldMap | null = null
export const coarseMap = (): WorldMap => (coarse ??= decode(far))
export const fineMap = (): WorldMap | null => fine
/** The detailed map is larger, so it comes a moment later */
export async function loadFineMap(): Promise<void> {
  fine ??= decode((await import('./data/near-map.json')).default)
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

const holds = ({ parts }: { parts: Shape['parts'] }, { lat, lon: east }: LatLon): boolean =>
  parts.some(({ box, flat }) => [east, east - 360, east + 360].some((lon) => lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3] && isIn(flat[0], lon, lat) && !flat.slice(1).some((hole) => isIn(hole, lon, lat))))
const shapesFor = (borders: Borders): Shape[] => (fine ?? coarseMap())[borders === 'india' ? 'indian' : 'shapes']

export const shapeAt = (place: LatLon, borders: Borders): Shape | null => shapesFor(borders).find((s) => holds(s, place)) ?? null
const shapeCache = new Map<string, Shape | undefined>()
export function shapeOf(code: string, borders: Borders): Shape | undefined {
  const key = `${code}${fine ? 1 : 0}${borders === 'india'}`
  if (!shapeCache.has(key)) shapeCache.set(key, shapesFor(borders).find((s) => s.country?.code === code))
  return shapeCache.get(key)
}

/** The disputed place there, if the map marks it as one */
export const areaAt = (place: LatLon, borders: Borders): Area | null =>
  borders === 'control' ? null : ((fine ?? coarseMap()).areas.find((a) => !(borders === 'india' && a.indian) && holds(a, place)) ?? null)
const NAMES: Record<string, string> = { 'W. Sahara': 'the Polisario Front', 'S. Sudan': 'South Sudan', Philippines: 'the Philippines' }
export function claimsOn({ name, holder, claims }: Area): string {
  const by = claims.map((c) => NAMES[c] ?? c).join(' and ')
  return `${holder ? `${name === 'Western Sahara' ? 'Mostly controlled' : 'Controlled'} by ${holder}` : 'Governs itself'}, claimed by ${by}`
}

/** The country a city is in. India's official map moves a few. */
export const countryOfCity = (city: City, borders: Borders): string =>
  borders === 'india' && (city.country === 'PK' || city.country === 'CN') ? (shapeAt(city, borders)?.country?.code ?? city.country) : city.country

/** How far to zoom in so that a country fills a good part of the picture */
export function zoomFor(c: Country): number {
  return Math.max(1.5, Math.min(14, 9000 / (Math.sqrt(Math.max(100, c.area)) + 650)))
}

export const CONTINENTS = [
  ['North America', 47, -101], ['South America', -12, -58], ['Europe', 51, 17], ['Africa', 7, 20], ['Asia', 47, 90], ['Oceania', -25, 134], ['Antarctica', -82, 20]
].map(([name, lat, lon]) => ({ name: name as string, at: toVec({ lat: lat as number, lon: lon as number }) }))
export const OCEANS = [
  ['North Atlantic Ocean', 31, -42], ['South Atlantic Ocean', -27, -14], ['North Pacific Ocean', 28, -160], ['South Pacific Ocean', -30, -122], ['Indian Ocean', -20, 78], ['Arctic Ocean', 86, 0], ['Southern Ocean', -61, 100]
].map(([name, lat, lon]) => ({ name: name as string, at: toVec({ lat: lat as number, lon: lon as number }) }))
