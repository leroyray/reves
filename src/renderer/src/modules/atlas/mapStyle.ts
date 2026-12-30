import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { toLatLon } from '@/modules/radio/globeDrawing'
import { mix } from './earthColours'
import { coarseMap, fineMap, type Borders } from './geo'

/** How the 2D map looks. Streets and place names are OpenStreetMap's, served by OpenFreeMap. */

export interface MapColours {
  ground: string
  panel: string
  text: string
  muted: string
  accent: string
}

export type Imagery = 'map' | 'sentinel' | 'esri'

/** Seas, lakes and rivers are nearly black whatever the theme. The land is lifted to stand out from them. */
const SEA = '#030406'
const SEA_NAME = '#a9afbb'
/** Roads, railways and borders are light greys whatever the theme, the larger the lighter */
const LINE = { border: '#d6d8dd', motorway: '#d6d8dd', main: '#c4c7cd', medium: '#adb1b9', small: '#969aa3', faint: '#8d919a' }

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']]
const REGULAR = ['Noto Sans Regular']
const BOLD = ['Noto Sans Bold']
const credit = (url: string, text: string): string => `<a href="${url}">${text}</a>`

/** The layers that open a city when clicked */
export const PLACE_LAYERS = ['dot-city', 'dot-town', 'place-city', 'place-town', 'place-village']

/** Country borders as the globe draws them, so that the border setting holds on both */
function borderLines(borders: Borders): GeoJSON.FeatureCollection {
  const features = (fineMap() ?? coarseMap()).lines.flatMap((line): GeoJSON.Feature[] => {
    const style = line.style[borders]
    if (style === 'none') return []
    let turn = 0
    let before: number | null = null
    const coordinates = line.points.map((p) => {
      const { lat, lon } = toLatLon(p)
      // A line across the date line goes on past the edge of the map
      if (before !== null && Math.abs(lon - before) > 180) turn += lon > before ? -360 : 360
      before = lon
      return [lon + turn, lat]
    })
    return [{ type: 'Feature', properties: { dashed: style === 'dashed' }, geometry: { type: 'LineString', coordinates } }]
  })
  return { type: 'FeatureCollection', features }
}

/** Below this zoom the globe's borders are drawn. Closer in they are too rough, and the street map's take over. */
const CLOSE = 7

export function mapStyle(c: MapColours, imagery: Imagery, borders: Borders): StyleSpecification {
  const photo = imagery !== 'map'
  const shade = (share: number): string => mix(c.ground, c.text, share)
  const land = shade(0.09)
  const green = (share: number): string => mix(land, '#3fa66a', share)
  const label = photo ? '#ffffff' : c.text
  const halo = photo ? 'rgba(0, 0, 0, 0.75)' : c.ground
  const faint = photo ? '#e8e8e8' : c.muted
  const border = LINE.border

  const road = (id: string, classes: string[], colour: string, widths: [number, number, number, number], minzoom: number): LayerSpecification => ({
    id,
    type: 'line',
    source: 'streets',
    'source-layer': 'transportation',
    minzoom,
    filter: ['match', ['get', 'class'], classes, true, false],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': colour,
      'line-opacity': photo ? 0.65 : 1,
      'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], widths[0], widths[1], widths[2], widths[3]]
    }
  })
  const place = (id: string, kind: string, minzoom: number, maxzoom: number, size: [number, number], colour: string, font: string[], dot: boolean): LayerSpecification => ({
    id,
    type: 'symbol',
    source: 'streets',
    'source-layer': 'place',
    minzoom,
    maxzoom,
    filter: ['==', ['get', 'class'], kind],
    layout: {
      'text-field': NAME,
      'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], 3, size[0], 12, size[1]],
      'text-max-width': 8,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      ...(dot && { 'text-anchor': 'bottom' as const, 'text-offset': [0, -0.4] as [number, number] })
    },
    paint: { 'text-color': colour, 'text-halo-color': halo, 'text-halo-width': 1.4 }
  })
  const dot = (id: string, kind: string, minzoom: number, radius: number): LayerSpecification => ({
    id,
    type: 'circle',
    source: 'streets',
    'source-layer': 'place',
    minzoom,
    maxzoom: 14,
    filter: ['==', ['get', 'class'], kind],
    paint: { 'circle-radius': radius, 'circle-color': c.accent, 'circle-stroke-color': halo, 'circle-stroke-width': 1.5 }
  })

  const ground: LayerSpecification[] = photo
    ? [{ id: 'photo', type: 'raster', source: 'photo' }]
    : [
        { id: 'green', type: 'fill', source: 'streets', 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'grass', 'farmland'], true, false], paint: { 'fill-color': green(0.1) } },
        { id: 'ice', type: 'fill', source: 'streets', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'ice'], paint: { 'fill-color': shade(0.18) } },
        { id: 'park', type: 'fill', source: 'streets', 'source-layer': 'park', paint: { 'fill-color': green(0.14), 'fill-opacity': 0.7 } },
        { id: 'water', type: 'fill', source: 'streets', 'source-layer': 'water', paint: { 'fill-color': SEA } },
        { id: 'river', type: 'line', source: 'streets', 'source-layer': 'waterway', paint: { 'line-color': SEA, 'line-width': 1.2 } },
        { id: 'building', type: 'fill', source: 'streets', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': shade(0.14), 'fill-outline-color': shade(0.22) } }
      ]

  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      streets: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
        attribution: `${credit('https://openfreemap.org', 'OpenFreeMap')} © ${credit('https://openmaptiles.org', 'OpenMapTiles')} Data from ${credit('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}`
      },
      borders: { type: 'geojson', data: borderLines(borders) },
      ...(imagery === 'sentinel' && {
        photo: {
          type: 'raster' as const,
          tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'],
          tileSize: 256,
          maxzoom: 14,
          attribution: `${credit('https://s2maps.eu', 'Sentinel-2 cloudless')} by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024)`
        }
      }),
      ...(imagery === 'esri' && {
        photo: {
          type: 'raster' as const,
          tiles: ['reves-esri://{z}/{x}/{y}'],
          tileSize: 256,
          maxzoom: 19,
          attribution: `Powered by ${credit('https://www.esri.com', 'Esri')}. Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community`
        }
      })
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': photo ? '#05070d' : land } },
      ...ground,
      road('road-small', ['minor', 'service'], LINE.small, [12, 0.5, 18, 9], 12),
      road('road-medium', ['secondary', 'tertiary'], LINE.medium, [8, 0.5, 18, 14], 8),
      road('road-main', ['primary', 'trunk'], LINE.main, [6, 0.6, 18, 18], 6),
      road('road-motorway', ['motorway'], LINE.motorway, [5, 0.7, 18, 22], 4),
      { id: 'rail', type: 'line', source: 'streets', 'source-layer': 'transportation', minzoom: 11, filter: ['==', ['get', 'class'], 'rail'], paint: { 'line-color': LINE.faint, 'line-width': 1, 'line-dasharray': [4, 3] } },
      { id: 'border-far', type: 'line', source: 'borders', maxzoom: CLOSE, filter: ['!', ['get', 'dashed']], paint: { 'line-color': border, 'line-width': 1 } },
      { id: 'border-far-disputed', type: 'line', source: 'borders', maxzoom: CLOSE, filter: ['get', 'dashed'], paint: { 'line-color': border, 'line-width': 1, 'line-dasharray': [3, 3] } },
      { id: 'border-near', type: 'line', source: 'streets', 'source-layer': 'boundary', minzoom: CLOSE, filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1]], paint: { 'line-color': border, 'line-width': 1.4 } },
      { id: 'border-near-disputed', type: 'line', source: 'streets', 'source-layer': 'boundary', minzoom: CLOSE, filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['==', ['get', 'disputed'], 1]], paint: { 'line-color': border, 'line-width': 1.4, ...(borders !== 'control' && { 'line-dasharray': [3, 3] }) } },
      { id: 'border-region', type: 'line', source: 'streets', 'source-layer': 'boundary', minzoom: 5, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': border, 'line-width': 0.8, 'line-dasharray': [2, 2], 'line-opacity': 0.7 } },
      { id: 'road-name', type: 'symbol', source: 'streets', 'source-layer': 'transportation_name', minzoom: 12, layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': REGULAR, 'text-size': 11 }, paint: { 'text-color': faint, 'text-halo-color': halo, 'text-halo-width': 1.4 } },
      { id: 'water-name', type: 'symbol', source: 'streets', 'source-layer': 'water_name', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': 12, 'text-letter-spacing': 0.08 }, paint: { 'text-color': photo ? faint : SEA_NAME, 'text-halo-color': photo ? halo : SEA, 'text-halo-width': 1 } },
      dot('dot-town', 'town', 8, 3),
      dot('dot-city', 'city', 4, 4),
      place('place-suburb', 'suburb', 12, 16, [11, 12], faint, REGULAR, false),
      place('place-village', 'village', 10, 16, [10, 13], label, REGULAR, false),
      place('place-town', 'town', 8, 15, [11, 14], label, REGULAR, true),
      place('place-city', 'city', 3, 14, [12, 18], label, BOLD, true),
      place('place-state', 'state', 4, 8, [10, 13], faint, REGULAR, false),
      place('place-country', 'country', 0, 6, [12, 18], label, BOLD, false)
    ]
  }
}
